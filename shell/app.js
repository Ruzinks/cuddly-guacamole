'use strict';
const $ = (s, r = document) => r.querySelector(s);
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const api = (p, b) => fetch('/api/' + p, b === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Farol': '1' }, body: JSON.stringify(b) })
  .then(r => r.ok ? r.json() : Promise.reject(new Error(r.status)));
const S = { apps: [], stack: ['home'], vol: { v: 0, m: false }, net: { state: 'off' }, saver: false, osk: null };
const V = $('#video'), modalEl = $('#modal');

/* ---------- reloj y barra de estado ---------- */
const hm = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
function tick() {
  $('#hm').textContent = hm();
  $('#date').textContent = new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}
function paintBar() {
  $('#net').textContent = S.net.state === 'on' ? S.net.name : 'Sin conexión';
  $('#vol').textContent = S.vol.m ? 'Silencio' : 'Vol ' + S.vol.v;
  document.querySelectorAll('.sl i').forEach(i => i.style.width = (S.vol.m ? 0 : S.vol.v) + '%');
  document.querySelectorAll('.sl b').forEach(b => b.textContent = S.vol.m ? 'Silencio' : S.vol.v);
}
async function refreshState() { try { const s = await api('state'); S.net = s.net; S.vol = s.vol; paintBar(); } catch {} }

let toastT;
function hud(html, ms = 1800) {
  const h = $('#hud'); h.replaceChildren(...html); h.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => h.classList.remove('on'), ms);
}
const toast = msg => hud([el('span', '', msg)], 3200);
function volHud() {
  const t = el('div', 'track'), i = el('i'); i.style.width = (S.vol.m ? 0 : S.vol.v) + '%'; t.append(i);
  hud([el('span', '', S.vol.m ? 'Silencio' : 'Volumen'), t]);
}

/* ---------- pantallas ---------- */
const SCREENS = { home: renderHome, settings: renderSettings, media: renderMedia };
function show(name, push = true) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === name));
  if (push && S.stack[S.stack.length - 1] !== name) S.stack.push(name);
  SCREENS[name]();
}
function goHome() {
  hideSaver(); if (modalEl.res) closeModal(null); closePlayer();
  S.stack = ['home']; show('home', false); idleReset();
}
function back() {
  if (modalEl.classList.contains('on')) return closeModal(null);
  if ($('#player').classList.contains('on')) return closePlayer();
  if (S.stack.length > 1) { S.stack.pop(); show(S.stack[S.stack.length - 1], false); }
}

/* ---------- inicio ---------- */
function tint(a) {
  document.documentElement.style.setProperty('--tint', a.color);
  $('#appname').textContent = a.name; $('#appdesc').textContent = a.desc || '';
}
async function renderHome() {
  const row = $('#apps');
  if (!row.children.length) {
    S.apps = await api('apps').catch(() => []);
    S.apps.forEach(a => {
      const b = el('button', 'tile'); b.dataset.f = ''; b.style.setProperty('--c', a.color);
      b.append(el('span', 'g', a.name[0]), el('span', '', a.name));
      b.onfocus = () => { tint(a); b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); };
      b.onclick = () => openApp(a);
      row.append(b);
    });
  }
  (row.querySelector('.tile:focus') || row.firstChild || document.body).focus?.();
}
function openApp(a) {
  if (a.type === 'internal') return show(a.id);
  toast(`Abriendo ${a.name}… pulsa Inicio para volver`);
  api('launch', { id: a.id }).then(r => { if (!r.ok) toast('No se pudo abrir ' + a.name); }).catch(() => toast('No se pudo abrir ' + a.name));
}

/* ---------- ajustes ---------- */
let panelTok = 0;
const SETTINGS = [['Red', setNet], ['Sonido', setSound], ['Sistema', setSys], ['Energía', setPower]];
function renderSettings() {
  const nav = $('#setnav'); nav.replaceChildren();
  SETTINGS.forEach(([name, fn]) => {
    const b = el('button', 'it', name); b.dataset.f = '';
    b.onfocus = () => {
      if (b.classList.contains('sel')) return;
      nav.querySelectorAll('.it').forEach(x => x.classList.toggle('sel', x === b)); fn($('#setpanel'), ++panelTok);
    };
    b.onkey = k => { const f = k === 'ArrowRight' && $('#setpanel [data-f]'); return !!f && (f.focus(), true); };
    nav.append(b);
  });
  nav.firstChild.focus();
}
const bars = s => s > 66 ? 'Señal fuerte' : s > 33 ? 'Señal media' : 'Señal débil';
function setNet(p, tok) {
  p.replaceChildren(el('p', 'muted', 'Buscando redes…'));
  api('wifi').catch(() => []).then(list => {
    if (tok !== panelTok) return;
    p.replaceChildren();
    if (!list.length) p.append(el('p', 'muted', 'No hay redes Wi-Fi disponibles. Si usas cable de red, la conexión es automática.'));
    list.slice(0, 9).forEach(w => {
      const b = el('button', 'it'); b.dataset.f = '';
      b.append(el('span', '', w.ssid), el('span', 'muted', [w.active ? 'Conectada' : '', bars(w.signal), w.secure ? 'Protegida' : 'Abierta'].filter(Boolean).join(' · ')));
      b.onclick = async () => {
        let pw = '';
        if (w.secure && !w.active) { pw = await osk('Contraseña de ' + w.ssid, true); if (pw == null) return; }
        toast('Conectando a ' + w.ssid + '…');
        const r = await api('wifi/connect', { ssid: w.ssid, password: pw }).catch(() => ({ ok: false }));
        toast(r.ok ? 'Conectado a ' + w.ssid : r.dev ? 'Modo desarrollo: no se cambia la red' : 'No se pudo conectar. Revisa la contraseña.');
        refreshState();
      };
      p.append(b);
    });
  });
}
function setSound(p) {
  p.replaceChildren();
  const sl = el('div', 'sl'); sl.tabIndex = 0; sl.dataset.f = '';
  const t = el('div', 'track'); t.append(el('i')); sl.append(el('span', '', 'Volumen'), t, el('b'));
  sl.onkey = k => { if (k === 'ArrowLeft') api('volume', { delta: -5 }); else if (k === 'ArrowRight') api('volume', { delta: 5 }); else return false; return true; };
  const m = el('button', 'it', 'Silenciar o activar sonido'); m.dataset.f = ''; m.onclick = () => api('volume', { mute: true });
  p.append(sl, m); paintBar();
}
async function setSys(p, tok) {
  const s = await api('state').catch(() => null); if (!s || tok !== panelTok) return;
  const up = Math.floor(s.uptime / 60), gb = n => (n / 2 ** 30).toFixed(1) + ' GB';
  p.replaceChildren(...[['Nombre', s.host], ['Dirección IP', s.ip || 'Sin red'], ['Encendido hace', up >= 60 ? Math.floor(up / 60) + ' h ' + (up % 60) + ' min' : up + ' min'],
    ['Memoria libre', gb(s.mem[1]) + ' de ' + gb(s.mem[0])], ['Versión', 'Farol OS ' + s.version]]
    .map(([k, v]) => { const d = el('div', 'kv'); d.append(el('span', '', k), el('span', '', v)); return d; }));
}
function setPower(p) {
  p.replaceChildren();
  [['Suspender', 'suspend', '¿Suspender el equipo?'], ['Reiniciar', 'reboot', '¿Reiniciar el equipo?'], ['Apagar', 'poweroff', '¿Apagar el equipo?']].forEach(([label, action, q]) => {
    const b = el('button', 'it', label); b.dataset.f = '';
    b.onclick = async () => {
      if (await ask(q, ['Cancelar', label]) !== 1) return;
      const r = await api('power', { action }).catch(() => ({ ok: false }));
      toast(r.dev ? 'Modo desarrollo: no se ejecuta la acción' : r.ok ? label + '…' : 'No se pudo completar');
    };
    p.append(b);
  });
}

/* ---------- ventanas modales: confirmar y teclado en pantalla ---------- */
function modal(build) {
  const prev = document.activeElement, box = el('div', 'box');
  modalEl.replaceChildren(box); modalEl.classList.add('on');
  return new Promise(res => {
    modalEl.res = v => { modalEl.classList.remove('on'); modalEl.res = null; S.osk = null; prev && prev.isConnected && prev.focus(); res(v); };
    build(box, modalEl.res);
  });
}
const closeModal = v => modalEl.res && modalEl.res(v);
const ask = (q, labels) => modal((box, done) => {
  box.append(el('h3', '', q));
  labels.forEach((l, i) => { const b = el('button', 'it', l); b.dataset.f = ''; b.onclick = () => done(i); box.append(b); });
  box.querySelector('.it').focus();
});
const osk = (title, secret) => modal((box, done) => {
  let v = '', up = false, vis = !secret;
  const out = el('div', 'osk-v'), letters = [];
  const paint = () => out.textContent = vis ? v : '•'.repeat(v.length);
  const key = (label, fn, isLetter) => { const b = el('button', 'k', label); b.dataset.f = ''; b.onclick = fn; if (isLetter) letters.push(b); return b; };
  const type = c => { v += up ? c.toUpperCase() : c; paint(); };
  box.append(el('h3', '', title), out);
  ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm._-@'].forEach(row => {
    const r = el('div', 'kr'); [...row].forEach(c => r.append(key(c, () => type(c), /[a-z]/.test(c)))); box.append(r);
  });
  const last = el('div', 'kr');
  last.append(
    key('Mayús', () => { up = !up; letters.forEach(b => b.textContent = up ? b.textContent.toUpperCase() : b.textContent.toLowerCase()); }),
    key('Espacio', () => type(' ')), key('Borrar', () => { v = v.slice(0, -1); paint(); }),
    key('Ver', () => { vis = !vis; paint(); }), key('Cancelar', () => done(null)), key('Listo', () => done(v)));
  box.append(last); paint();
  S.osk = { type, del: () => { v = v.slice(0, -1); paint(); }, done: () => done(v) };
  box.querySelector('.k').focus();
});

/* ---------- archivos y reproductor ---------- */
async function renderMedia() {
  const l = $('#files'); l.replaceChildren(el('p', 'muted', 'Buscando archivos…'));
  const files = await api('media').catch(() => []);
  l.replaceChildren();
  if (!files.length) return l.append(el('p', 'muted', 'No hay videos ni música. Conecta un USB o copia archivos a la carpeta Videos.'));
  files.forEach(f => {
    const b = el('button', 'it'); b.dataset.f = '';
    b.append(el('span', '', f.name), el('span', 'muted', f.kind === 'audio' ? 'Música' : 'Video')); b.onclick = () => play(f); l.append(b);
  });
  l.firstChild.focus();
}
const mmss = s => isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00';
let ctlT, prevFocus;
function ctl() { const c = $('#pctl'); c.classList.add('show'); clearTimeout(ctlT); ctlT = setTimeout(() => c.classList.remove('show'), 3500); }
function play(f) {
  prevFocus = document.activeElement;
  $('#player').classList.add('on'); $('#ptitle').textContent = f.name;
  V.src = '/file?p=' + encodeURIComponent(f.path); V.play().catch(() => toast('No se puede reproducir este formato'));
  $('#pctl').focus(); ctl();
}
function closePlayer() {
  if (!$('#player').classList.contains('on')) return;
  V.pause(); V.removeAttribute('src'); V.load(); $('#player').classList.remove('on');
  prevFocus && prevFocus.isConnected && prevFocus.focus();
}
$('#pctl').onkey = k => {
  ctl();
  if (k === 'Enter' || k === ' ' || k === 'MediaPlayPause') V.paused ? V.play() : V.pause();
  else if (k === 'ArrowLeft') V.currentTime = Math.max(0, V.currentTime - 10);
  else if (k === 'ArrowRight') V.currentTime += 10;
  else if (k === 'ArrowUp') api('volume', { delta: 5 });
  else if (k === 'ArrowDown') api('volume', { delta: -5 });
  else return false;
  return true;
};
V.ontimeupdate = () => {
  $('#pfill').style.width = (V.duration ? V.currentTime / V.duration * 100 : 0) + '%';
  $('#ptime').textContent = mmss(V.currentTime) + ' / ' + mmss(V.duration);
};
V.onended = closePlayer;

/* ---------- navegación espacial con el control remoto ---------- */
function nav(dir) {
  const root = modalEl.classList.contains('on') ? modalEl : $('.screen.on');
  const all = [...root.querySelectorAll('[data-f]')], cur = document.activeElement;
  if (!all.includes(cur)) return all[0] && all[0].focus();
  const a = cur.getBoundingClientRect(), ax = a.x + a.width / 2, ay = a.y + a.height / 2;
  let best = null, bs = Infinity;
  for (const c of all) {
    if (c === cur) continue;
    const r = c.getBoundingClientRect(), dx = r.x + r.width / 2 - ax, dy = r.y + r.height / 2 - ay;
    const main = dir === 'L' ? -dx : dir === 'R' ? dx : dir === 'U' ? -dy : dy;
    const side = dir === 'L' || dir === 'R' ? Math.abs(dy) : Math.abs(dx);
    if (main <= 1) continue;
    const score = main + side * 2.5; if (score < bs) { bs = score; best = c; }
  }
  if (best) best.focus();
}
const DIRS = { ArrowLeft: 'L', ArrowRight: 'R', ArrowUp: 'U', ArrowDown: 'D' };
addEventListener('keydown', e => {
  idleReset();
  if (S.saver) { hideSaver(); return e.preventDefault(); }
  const k = e.key, f = document.activeElement;
  if (f && f.onkey && f.onkey(k)) return e.preventDefault();
  if (k === 'ArrowLeft' && f && f.closest('#setpanel')) return ($('#setnav .sel').focus(), e.preventDefault());
  if (S.osk && !e.ctrlKey && !e.altKey && !e.metaKey) {
    if (k.length === 1) return (S.osk.type(k), e.preventDefault());
    if (k === 'Backspace') return (S.osk.del(), e.preventDefault());
  }
  if (DIRS[k]) { nav(DIRS[k]); e.preventDefault(); }
  else if (k === 'Escape' || k === 'Backspace' || k === 'BrowserBack') { back(); e.preventDefault(); }
  else if (k === 'Home' || k === 'BrowserHome') { goHome(); e.preventDefault(); }
  else if (k === '+' || k === '=') api('volume', { delta: 5 });
  else if (k === '-') api('volume', { delta: -5 });
  else if (k === 'm') api('volume', { mute: true });
});

/* ---------- protector de pantalla: el reloj se mueve para no marcar el panel ---------- */
let idleT;
function idleReset() { clearTimeout(idleT); idleT = setTimeout(startSaver, 5 * 60e3); }
function startSaver() {
  if ($('#player').classList.contains('on') && !V.paused) return idleReset();
  S.saver = true; $('#saver').classList.add('on'); drift();
}
function drift() {
  if (!S.saver) return;
  const c = $('#sclock'); c.textContent = hm();
  c.style.left = 5 + Math.random() * 55 + 'vw'; c.style.top = 8 + Math.random() * 65 + 'vh';
  setTimeout(drift, 30000);
}
function hideSaver() { S.saver = false; $('#saver').classList.remove('on'); }

/* ---------- arranque ---------- */
tick(); setInterval(tick, 5000);
refreshState(); setInterval(refreshState, 20000);
const es = new EventSource('/api/events');
es.addEventListener('vol', e => { S.vol = JSON.parse(e.data); paintBar(); volHud(); });
es.addEventListener('home', goHome);
show('home'); idleReset();
