#!/usr/bin/env bash
# Pemasang Remi Joker Banting di server Ubuntu (DigitalOcean).
# Jalankan sebagai root:  bash /opt/remi-joker-banting/pasang.sh
set -e
APP_DIR=/opt/remi-joker-banting
PORT=${PORT:-8080}

echo "== 1. Memasang Node.js (kalau belum ada) =="
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
node -v

echo "== 2. Memasang paket game =="
cd "$APP_DIR"
npm install --omit=dev --no-audit --no-fund

echo "== 3. Menjalankan game sebagai layanan (otomatis hidup lagi kalau server restart) =="
cat > /etc/systemd/system/remi-joker.service <<UNIT
[Unit]
Description=Remi Joker Banting (online)
After=network.target

[Service]
WorkingDirectory=$APP_DIR
ExecStart=$(command -v node) server.js
Environment=PORT=$PORT
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable remi-joker >/dev/null 2>&1 || true
systemctl restart remi-joker

echo "== 4. Membuka port $PORT di firewall (kalau firewall aktif) =="
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then ufw allow "$PORT"/tcp; fi

sleep 2
if curl -fsS "http://localhost:$PORT/health" >/dev/null; then
  IP=$(curl -fsS https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
  echo ""
  echo "Selesai! Buka di HP atau komputer:  http://$IP:$PORT"
else
  echo "Game belum menyala. Cek dengan:  journalctl -u remi-joker -n 50"
fi
