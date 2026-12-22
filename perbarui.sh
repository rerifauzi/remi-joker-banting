#!/usr/bin/env bash
# Memperbarui game ke versi terbaru dari GitHub lalu menyalakan ulang.
set -e
cd /opt/remi-joker-banting
git pull
npm install --omit=dev --no-audit --no-fund
systemctl restart remi-joker
echo "Game sudah diperbarui."
