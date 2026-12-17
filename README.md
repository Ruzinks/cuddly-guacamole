# Farol OS

Sistema operativo para TV. La interfaz es HTML, CSS y JS; debajo hay un Linux real (Debian 12) que arranca directo en ella, sin escritorio ni navegador visible.

```
Encendido → kernel Linux → systemd → autologin (usuario tv, consola 1)
         → sway (compositor Wayland, pantalla completa)
              ├─ daemon/server.js   servicio del sistema en 127.0.0.1:7070 (Node, sin dependencias)
              └─ Chromium --kiosk   dibuja shell/  (la interfaz de TV)
```

| Carpeta | Qué hay |
|---|---|
| `shell/` | La interfaz: inicio, Ajustes (Red, Sonido, Sistema, Energía), Archivos con reproductor, teclado en pantalla, protector de pantalla |
| `daemon/` | API del sistema: volumen (PipeWire), Wi-Fi (NetworkManager), apps, archivos USB, apagar/reiniciar/suspender. `apps.json` define las apps del inicio |
| `system/` | Todo lo que convierte esto en un OS: paquetes, autologin, config de sway, usuario `tv`, script de build |

## Probar la interfaz en tu PC (modo desarrollo)

```
node daemon/server.js          # abre http://127.0.0.1:7070
```
Flechas = control remoto, Enter = aceptar, Escape/Retroceso = atrás, Inicio = volver al inicio, `+` `-` `m` = volumen.
En este modo el volumen es simulado y apagar/Wi-Fi no hacen nada (el daemon solo los habilita con `FAROL_REAL=1`, que lo pone el OS).

## Construir la imagen del OS

El ISO se construye con live-build de Debian, que necesita Linux. Hay dos caminos:

- **Sin instalar nada pesado (Windows, sin WSL):** sube este proyecto a un repositorio **público** de GitHub. El workflow `.github/workflows/build.yml` construye el ISO en la nube (20–40 min) y lo descargas desde la pestaña *Actions* → artefacto `farol-os-iso`.
- **Con Docker** (Linux, macOS, o Windows con Docker Desktop, que usa WSL2 por dentro): `./build.sh` deja el ISO en `out/`.

El ISO arranca en BIOS y UEFI, x86_64. Zona horaria por defecto: `America/Montevideo` (`FAROL_TZ=...` para cambiarla).

## Probar en QEMU desde Windows 11

1. Instala QEMU: https://qemu.weilnetz.de/w64/ (instalador `qemu-w64-setup-*.exe`, ruta por defecto `C:\Program Files\qemu`).
2. Acelerador de hardware (recomendado; sin esto es muy lento). PowerShell **como administrador**, y reinicia:
   `DISM /online /Enable-Feature /FeatureName:HypervisorPlatform /All`
3. Arranca el ISO (PowerShell normal, en la carpeta del ISO):
```
& "C:\Program Files\qemu\qemu-system-x86_64.exe" -accel whpx -M pc -smp 2 -m 2G -cdrom .\farol-os-amd64.hybrid.iso -boot d -vga virtio -usb -device usb-tablet
```
   Sin aceleración: cambia `-accel whpx` por `-accel tcg`. Soltar el mouse: `Ctrl+Alt+G`.

## Imagen de pruebas vs. final

Por defecto el build genera una imagen de **pruebas** (`FAROL_DEBUG=1`): el usuario `tv` tiene contraseña `farol` (`Ctrl+Alt+F2` abre una consola para leer `~/sway.log` y `journalctl`). Para una imagen final: `FAROL_DEBUG=0 ./build.sh` (el usuario queda sin contraseña, solo autologin local).

## Agregar apps

Edita `daemon/apps.json`. Una app web se abre en su propia ventana a pantalla completa; la tecla **Inicio** la cierra y vuelve a Farol.
```json
{"id":"radio","name":"Radio","desc":"Emisoras en vivo","color":"#c2410c","type":"web","url":"https://..."}
```

## Estado actual y límites

Probado: el servicio (API, rangos de archivos, protecciones), la interfaz con un DOM simulado (navegación, pantallas, volumen) y la sintaxis de la config de sway y de los scripts.
**No probado: el arranque real de la imagen.** No pude construir ni bootear el ISO en mi entorno, así que es probable que el primer build pida ajustes (nombres de paquetes, permisos de sway en tu hardware).

- **Es una imagen "live"**: no guarda nada al apagar. Para conservar Wi-Fi y ajustes, crea una partición ext4 con etiqueta `persistence` en el USB con un archivo `persistence.conf` que diga `/home union`. Un instalador a disco es el siguiente paso.
- **DRM (Netflix, Disney+, Prime)** no funciona: Chromium de Debian no trae Widevine. YouTube, Twitch y la web sí.
- **Control remoto**: funciona cualquier teclado, mando USB o control con receptor USB. HDMI-CEC y control desde el celular no están hechos.
- **Seguridad**: el servicio escucha solo en 127.0.0.1, valida el `Host` y exige una cabecera propia en los POST. En la imagen final el usuario `tv` no tiene contraseña (solo autologin local); en la de pruebas es `farol`.
