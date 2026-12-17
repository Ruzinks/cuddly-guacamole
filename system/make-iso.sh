#!/bin/sh
# Construye la imagen. Corre dentro del contenedor de build (ver build.sh) o como root en un Debian con live-build.
set -eu
SRC="${SRC:-/src}"; TZ_NAME="${FAROL_TZ:-America/Montevideo}"; WORK=/tmp/farol-lb
rm -rf "$WORK"; mkdir -p "$WORK"; cd "$WORK"
lb config \
  --distribution bookworm --architectures amd64 \
  --binary-images iso-hybrid --debian-installer none \
  --archive-areas "main contrib non-free-firmware" --apt-recommends false \
  --iso-volume FAROL --iso-application "Farol OS" --image-name farol-os \
  --bootappend-live "boot=live components quiet splash username=tv hostname=farol persistence"
cp -a "$SRC/system/config/." config/
find config -type f -exec sed -i 's/\r$//' {} +                       # por si Git de Windows convirtió los finales de línea
find config/hooks config/includes.chroot/usr/local/bin -type f -exec chmod +x {} +
[ "${FAROL_DEBUG:-1}" = 1 ] && { mkdir -p config/includes.chroot/etc; touch config/includes.chroot/etc/farol-debug; }
mkdir -p config/includes.chroot/opt/farol config/includes.chroot/etc
cp -a "$SRC/shell" "$SRC/daemon" config/includes.chroot/opt/farol/
echo "$TZ_NAME" > config/includes.chroot/etc/timezone
ln -sf "/usr/share/zoneinfo/$TZ_NAME" config/includes.chroot/etc/localtime
lb build 2>&1 | tee build.log
mkdir -p "$SRC/out" && cp -f ./*.iso "$SRC/out/"
echo "Listo: out/$(ls ./*.iso | head -1 | xargs basename)"
