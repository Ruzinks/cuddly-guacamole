#!/usr/bin/env node
'use strict';
// Farol — servicio del sistema. Sirve la interfaz y expone la API local (solo 127.0.0.1).
// Sin dependencias: solo módulos nativos de Node.
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { execFile, spawn } = require('child_process');

const PORT = +process.env.FAROL_PORT || 7070;
const REAL = process.env.FAROL_REAL === '1'; // true solo dentro del OS: habilita energía y cambios de red
const SHELL = path.resolve(process.env.FAROL_SHELL || path.join(__dirname, '..', 'shell'));
const APPS = process.env.FAROL_APPS || path.join(__dirname, 'apps.json');
const MEDIA = (process.env.FAROL_MEDIA || [os.homedir() + '/Videos', os.homedir() + '/Music', '/media'].join(':')).split(':');
const CHROMIUM = process.env.FAROL_CHROMIUM || 'chromium';
const VERSION = '0.1.0';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.opus': 'audio/ogg' };
const AUDIO = new Set(['.mp3', '.flac', '.ogg', '.wav', '.m4a', '.opus']);

const run = (cmd, args, ms = 8000) => new Promise((ok, no) => execFile(cmd, args, { timeout: ms }, (e, out) => e ? no(e) : ok(out)));
const clamp = n => Math.max(0, Math.min(100, Math.round(+n || 0)));

// ---- eventos en vivo (SSE) ----
const clients = new Set();
const emit = (ev, data = {}) => clients.forEach(r => r.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`));
setInterval(() => clients.forEach(r => r.write(': ping\n\n')), 25000).unref();

// ---- volumen (PipeWire/WirePlumber; simulado si no existe wpctl) ----
const SINK = '@DEFAULT_AUDIO_SINK@', mock = { v: 50, m: false };
async function getVol() {
  try { const o = await run('wpctl', ['get-volume', SINK]); return { v: clamp(parseFloat(o.split(' ')[1]) * 100), m: /MUTED/.test(o) }; }
  catch { return { ...mock }; }
}
async function setVol({ delta, set, mute }) {
  try {
    if (mute) await run('wpctl', ['set-mute', SINK, 'toggle']);
    else if (set != null) await run('wpctl', ['set-volume', '-l', '1.0', SINK, clamp(set) / 100 + '']);
    else if (delta) await run('wpctl', ['set-volume', '-l', '1.0', SINK, Math.min(50, Math.abs(+delta) || 0) + '%' + (delta > 0 ? '+' : '-')]);
  } catch {
    if (mute) mock.m = !mock.m; else if (set != null) mock.v = clamp(set); else mock.v = clamp(mock.v + (+delta || 0));
  }
  const v = await getVol(); emit('vol', v); return v;
}

// ---- red (NetworkManager) ----
const split = l => l.split(/(?<!\\):/).map(s => s.replace(/\\:/g, ':'));
async function getNet() {
  try {
    const rows = (await run('nmcli', ['-t', '-f', 'TYPE,STATE,CONNECTION', 'dev'])).trim().split('\n').map(split);
    const on = rows.find(r => r[1] === 'connected' && (r[0] === 'wifi' || r[0] === 'ethernet'));
    return on ? { state: 'on', type: on[0], name: on[0] === 'ethernet' ? 'Cable' : on[2] } : { state: 'off' };
  } catch { return ip() ? { state: 'on', type: 'dev', name: 'Red del equipo' } : { state: 'off' }; }
}
async function wifiList() {
  try {
    const rows = (await run('nmcli', ['-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', 'dev', 'wifi', 'list', '--rescan', 'auto'])).trim().split('\n').filter(Boolean).map(split);
    const seen = new Map();
    for (const [use, ssid, sig, sec] of rows) {
      if (!ssid) continue;
      const w = { ssid, signal: +sig || 0, secure: !!sec && sec !== '--', active: use === '*' };
      const p = seen.get(ssid); if (!p || w.active || (!p.active && w.signal > p.signal)) seen.set(ssid, w);
    }
    return [...seen.values()].sort((a, b) => b.active - a.active || b.signal - a.signal);
  } catch { return []; }
}
const ip = () => Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal)?.address || '';

// ---- apps ----
const loadApps = () => { try { return JSON.parse(fs.readFileSync(APPS, 'utf8')); } catch { return []; } };
let child = null;
function stopApp() { if (child) { try { process.kill(-child.pid, 'SIGTERM'); } catch {} child = null; } }
function launch(id) {
  const a = loadApps().find(x => x.id === id && x.type === 'web');
  if (!a || !/^https?:\/\//.test(a.url)) return false;
  stopApp();
  const args = ['--kiosk', '--class=farol-app', '--lang=es-419', '--user-data-dir=' + path.join(os.homedir(), '.cache/farol-app'),
    '--no-first-run', '--noerrdialogs', '--disable-infobars', '--autoplay-policy=no-user-gesture-required'];
  if (process.env.WAYLAND_DISPLAY) args.push('--ozone-platform=wayland');
  const c = spawn(CHROMIUM, [...args, a.url], { detached: true, stdio: 'ignore' });
  c.on('error', () => { if (child === c) child = null; emit('home'); });
  c.on('exit', () => { if (child === c) { child = null; emit('home'); } });
  child = c; return true;
}

// ---- archivos multimedia ----
function scan(dir, depth, out) {
  if (depth < 0 || out.length >= 500) return;
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) scan(p, depth - 1, out);
    else if (MIME[path.extname(e.name).toLowerCase()] && !/\.(html|js|css|json|svg)$/i.test(e.name))
      out.push({ name: e.name.replace(/\.[^.]+$/, ''), path: p, kind: AUDIO.has(path.extname(e.name).toLowerCase()) ? 'audio' : 'video' });
  }
}
const mediaList = () => { const out = []; MEDIA.forEach(d => scan(d, 3, out)); return out.sort((a, b) => a.name.localeCompare(b.name)); };
const insideMedia = f => { try { const r = fs.realpathSync(f); return MEDIA.some(d => { try { const b = fs.realpathSync(d); return r === b || r.startsWith(b + path.sep); } catch { return false; } }); } catch { return false; } };

function sendFile(req, res, file) {
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404); return res.end(); }
    const h = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
    let s = 0, en = st.size - 1, code = 200;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      if (m[1] === '') s = Math.max(0, st.size - +m[2]); else { s = +m[1]; if (m[2] !== '') en = Math.min(+m[2], en); }
      if (s > en) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      code = 206; h['Content-Range'] = `bytes ${s}-${en}/${st.size}`;
    }
    h['Content-Length'] = en - s + 1; res.writeHead(code, h);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file, { start: s, end: en }).on('error', () => res.destroy()).pipe(res);
  });
}

// ---- servidor ----
const json = (res, data, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
const body = req => new Promise(ok => { let b = ''; req.on('data', c => { b += c; if (b.length > 4096) req.destroy(); }); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } }); });
const POWER = { poweroff: ['systemctl', 'poweroff'], reboot: ['systemctl', 'reboot'], suspend: ['systemctl', 'suspend'] };

http.createServer(async (req, res) => {
  // Anti DNS-rebinding y anti CSRF: solo localhost, y los POST exigen una cabecera propia (fuerza preflight, que nunca aprobamos).
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) { res.writeHead(403); return res.end(); }
  if (req.method === 'POST' && req.headers['x-farol'] !== '1') { res.writeHead(403); return res.end(); }
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 2000\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
    }
    if (p === '/api/state') {
      const [vol, net] = await Promise.all([getVol(), getNet()]);
      return json(res, { vol, net, host: os.hostname(), ip: ip(), uptime: Math.round(os.uptime()), mem: [os.totalmem(), os.freemem()], version: VERSION, real: REAL });
    }
    if (p === '/api/apps') return json(res, loadApps());
    if (p === '/api/wifi') return json(res, await wifiList());
    if (p === '/api/media') return json(res, mediaList());
    if (p === '/file') { const f = url.searchParams.get('p') || ''; return insideMedia(f) ? sendFile(req, res, f) : (res.writeHead(403), res.end()); }

    if (req.method === 'POST') {
      const b = await body(req);
      if (p === '/api/volume') return json(res, await setVol(b));
      if (p === '/api/launch') return json(res, { ok: launch(b.id) });
      if (p === '/api/home') { stopApp(); emit('home'); return json(res, { ok: true }); }
      if (p === '/api/wifi/connect') {
        if (!REAL) return json(res, { ok: false, dev: true });
        const ssid = String(b.ssid || ''), pw = String(b.password || '');
        if (!ssid || ssid.startsWith('-')) return json(res, { ok: false });
        try { await run('nmcli', ['dev', 'wifi', 'connect', ssid, ...(pw ? ['password', pw] : [])], 40000); return json(res, { ok: true }); }
        catch { return json(res, { ok: false }); }
      }
      if (p === '/api/power') {
        const cmd = POWER[b.action];
        if (!cmd) return json(res, { ok: false }, 400);
        if (!REAL) return json(res, { ok: true, dev: true });
        run(cmd[0], cmd.slice(1)).catch(() => {}); return json(res, { ok: true });
      }
      return json(res, { error: 'not found' }, 404);
    }

    // interfaz estática
    const rel = p === '/' ? 'index.html' : decodeURIComponent(p).replace(/^\/+/, '');
    const file = path.resolve(SHELL, rel);
    if (file !== SHELL && !file.startsWith(SHELL + path.sep)) { res.writeHead(403); return res.end(); }
    return sendFile(req, res, file);
  } catch { json(res, { error: 'internal' }, 500); }
}).listen(PORT, '127.0.0.1', () => console.log(`Farol ${VERSION} escuchando en http://127.0.0.1:${PORT}${REAL ? '' : ' (modo desarrollo: sin acciones de energía ni red)'}`));
