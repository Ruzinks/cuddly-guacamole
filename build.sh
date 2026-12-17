#!/usr/bin/env bash
# Genera out/farol-os-amd64.hybrid.iso (arranca en BIOS y UEFI). Necesita Docker; funciona en Linux, macOS y Windows (WSL2).
# Zona horaria: FAROL_TZ=America/Argentina/Buenos_Aires ./build.sh
set -euo pipefail
cd "$(dirname "$0")"
docker build -t farol-builder -f Dockerfile.build .
docker run --rm --privileged -v "$PWD":/src -e FAROL_TZ -e FAROL_DEBUG farol-builder
