# Deployment, Systemd Services & Thermal Cooling (`deploy/`)

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](README_MY.md)**

---

## Why Native `systemd` Instead of Docker on Pi 5

On Raspberry Pi 5, `Picamera2` depends directly on host `libcamera` / `libpisp` ISP pipelines, `/dev/media*`, `/dev/dma_heap`, and `lgpio` hardware chips (`/dev/gpiochip4`). Native `systemd` services run with zero container privilege overhead, instant boot recovery, and rock-solid hardware access.

---

## Included Deployment Artifacts

| File | Target Path on Raspberry Pi 5 | Purpose |
| :--- | :--- | :--- |
| [`install.sh`](install.sh) | Run via `sudo bash deploy/install.sh` | Automated installer (captive DNS, model download, systemd setup) |
| [`drowsyguard-app.service`](drowsyguard-app.service) | `/etc/systemd/system/` | Auto-starts DrowsyGuard AR Studio (`:5000`) as user `pi` |
| [`drowsyguard-wifi.service`](drowsyguard-wifi.service) | `/etc/systemd/system/` | Auto-starts Wi-Fi Watchdog & Captive Portal (`:80` / `192.168.4.1`) |
| [`drowsyguard-captive.conf`](drowsyguard-captive.conf) | `/etc/NetworkManager/dnsmasq-shared.d/` | Captive DNS wildcard + RFC 8910 Option 114 (AP mode only) |
| [`pi5-fan-curve.txt`](pi5-fan-curve.txt) | Append to `/boot/firmware/config.txt` | Quiet-cool PWM fan curve (`35°C → 68°C`) |

---

## Service Management & Healthcheck Commands

```bash
# Check status of both project-scoped services (TZ=Asia/Kuala_Lumpur)
sudo systemctl status drowsyguard-app drowsyguard-wifi

# Verify HTTP healthchecks (returns JSON with GMT+8 timestamp)
curl -s http://localhost:5000/api/health
curl -s http://localhost/api/health

# Restart or stop individually
sudo systemctl restart drowsyguard-app
sudo systemctl stop drowsyguard-app

# Follow live logs
journalctl -u drowsyguard-app -f
journalctl -u drowsyguard-wifi -f
```

---

## Raspberry Pi 5 Active Cooling Curve

| Threshold Temp | Hysteresis | PWM Speed (`0–255`) | Airflow Level |
| :--- | :--- | :--- | :--- |
| **35°C** | 5°C | `95` (~37%) | Quiet continuous breeze from boot |
| **48°C** | 5°C | `155` (~60%) | Sustained MediaPipe + 720p streaming load |
| **58°C** | 5°C | `210` (~82%) | Warm cabin / extended demo sessions |
| **68°C** | 5°C | `255` (100%) | Maximum thermal protection (well below 80°C throttle) |
