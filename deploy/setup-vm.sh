#!/usr/bin/env bash
# Installs or updates ChronoTrace on the VM.
# Usage: sudo bash setup.sh [domain]   (no domain = plain HTTP on the IP)
set -euo pipefail

DOMAIN="${1:-}"
IP="34.28.185.53"
if [ -n "$DOMAIN" ]; then SITE="$DOMAIN"; ORIGIN="https://$DOMAIN"; else SITE=":80"; ORIGIN="http://$IP"; fi
APP=/opt/chronotrace
export DEBIAN_FRONTEND=noninteractive

# 2 GB swap so the Next.js build never runs out of memory on 4 GB
if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
apt-get install -y python3-venv python3-pip caddy

id chronotrace >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin chronotrace
mkdir -p "$APP"
# Fresh code, keep the venv and node_modules caches
find "$APP" -mindepth 1 -maxdepth 1 ! -name .venv -exec rm -rf {} + 2>/dev/null || true
mkdir -p "$APP/src"
tar -xzf /tmp/chronotrace.tar.gz -C "$APP/src"
install -m 600 /tmp/backend.env "$APP/src/backend/.env"
sed -i "s#^ALLOWED_ORIGINS=.*#ALLOWED_ORIGINS=$ORIGIN#" "$APP/src/backend/.env"
chown -R chronotrace:chronotrace "$APP"

# Backend
sudo -u chronotrace bash -c "cd $APP && [ -d .venv ] || python3 -m venv .venv; .venv/bin/pip install -q --upgrade pip; .venv/bin/pip install -q -r src/backend/requirements.txt"

# Frontend (the API URL is baked in at build time)
sudo -u chronotrace bash -c "cd $APP/src/frontend && npm ci --no-audit --no-fund --loglevel=error && NEXT_PUBLIC_API_URL=$ORIGIN npm run build"

cat > /etc/systemd/system/chronotrace-api.service <<EOF
[Unit]
Description=ChronoTrace API
After=network.target

[Service]
User=chronotrace
WorkingDirectory=$APP/src/backend
ExecStart=$APP/.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8010 --workers 2 --proxy-headers --forwarded-allow-ips=127.0.0.1
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/chronotrace-web.service <<EOF
[Unit]
Description=ChronoTrace frontend
After=network.target chronotrace-api.service

[Service]
User=chronotrace
WorkingDirectory=$APP/src/frontend
Environment=NODE_ENV=production
ExecStart=/usr/bin/node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/caddy/Caddyfile <<EOF
$SITE {
	handle /api/* {
		request_body {
			max_size 10MB
		}
		reverse_proxy 127.0.0.1:8010 {
			flush_interval -1
		}
	}
	handle {
		encode zstd gzip
		reverse_proxy 127.0.0.1:3000
	}
}
EOF

systemctl daemon-reload
systemctl enable chronotrace-api chronotrace-web caddy >/dev/null
systemctl restart chronotrace-api chronotrace-web caddy
rm -f /tmp/backend.env
sleep 4
systemctl --no-pager --lines=0 status chronotrace-api chronotrace-web caddy | grep -E '●|Active'
curl -fsS http://127.0.0.1:8010/api/health | head -c 200; echo
echo "Serving at $ORIGIN"
