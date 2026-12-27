#!/usr/bin/env bash
set -euo pipefail

# DrowsyGuard AI — Raspberry Pi 5 Automated Systemd & Captive Portal Installer
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER="${SUDO_USER:-pi}"

echo "[1/5] Installing NetworkManager captive portal DNS configuration..."
sudo install -d /etc/NetworkManager/dnsmasq-shared.d
sudo install -m 644 "$REPO_DIR/deploy/drowsyguard-captive.conf" \
  /etc/NetworkManager/dnsmasq-shared.d/drowsyguard-captive.conf

echo "[2/5] Installing systemd service units..."
sed \
  -e "s|/home/pi/drowsiness_project|$REPO_DIR|g" \
  -e "s|User=pi|User=$APP_USER|g" \
  -e "s|Group=pi|Group=$APP_USER|g" \
  "$REPO_DIR/deploy/drowsyguard-app.service" | sudo tee /etc/systemd/system/drowsyguard-app.service >/dev/null

sed \
  -e "s|/home/pi/drowsiness_project|$REPO_DIR|g" \
  "$REPO_DIR/deploy/drowsyguard-wifi.service" | sudo tee /etc/systemd/system/drowsyguard-wifi.service >/dev/null

echo "[3/5] Checking MediaPipe Face Landmarker model..."
MODEL_FILE="$REPO_DIR/drowsiness_app/face_landmarker.task"
if [ ! -f "$MODEL_FILE" ]; then
  echo "Downloading MediaPipe face_landmarker.task..."
  curl -L -o "$MODEL_FILE" \
    "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
fi

echo "[4/5] Reloading and enabling systemd services..."
sudo systemctl daemon-reload
sudo systemctl enable --now drowsyguard-wifi.service drowsyguard-app.service

echo "[5/5] Done! Checking service status:"
sudo systemctl is-active drowsyguard-wifi.service drowsyguard-app.service || true
echo "AR Studio Dashboard: http://$(hostname).local:5000"
echo "Wi-Fi Setup Portal:  http://$(hostname).local/wifi  (Auto AP: DrowsyGuard-Setup @ 192.168.4.1)"
