# DrowsyGuard AI — Wi-Fi Manager & Captive Portal (`wifi_portal/`)

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](README_MY.md)**

---

## Overview

The `wifi_portal/` subsystem implements an **ESP32 WiFiManager-style captive portal** natively on Raspberry Pi 5 using **NetworkManager (`nmcli`)**, **`dnsmasq-base`**, and a lightweight **Flask** web server on Port `80`.

* **Automatic AP Fallback:** If `wlan0` cannot connect to any saved Wi-Fi network within **`25 seconds`** of boot (or after a disconnect), the Pi scans nearby networks, caches them, and launches an open 2.4 GHz setup hotspot (**`DrowsyGuard-Setup`**) at **`192.168.4.1/24`**.
* **Mobile-First Offline UI:** Built with zero external CDN dependencies so Android and iPhone captive webviews load instantaneously with full Obsidian Dark / Alpine Light parity.
* **Persistent Multi-Network Storage:** Successful connections are stored permanently in `/etc/NetworkManager/system-connections/` with `autoconnect=yes` and priority `20`.
* **Dual-Mode Port 80:** When normally online in STA mode, `http://<PI_IP>/` redirects cleanly to the AR Studio (`:5000`), while `http://<PI_IP>/wifi` remains accessible anytime for switching or forgetting networks.

---

## API Reference (Port `80`)

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/` | `GET` | Serves Captive Portal in `AP_MODE`; redirects to `:5000` in `CONNECTED` mode |
| `/wifi` | `GET` | Always serves the mobile Wi-Fi provisioning UI |
| `/api/health` | `GET` | Service healthcheck returning current mode & `Asia/Kuala_Lumpur` (GMT+8) timestamp |
| `/api/wifi/status` | `GET` | Returns mode, active SSID/IP, hostname, MAC, Pi CPU temp, and AR engine status |
| `/api/wifi/scan` | `GET` | Scans nearby SSIDs (`?rescan=1` forces live sync scan; falls back to pre-AP cache in AP mode) |
| `/api/wifi/saved` | `GET` | Lists persistent NetworkManager Wi-Fi profiles |
| `/api/wifi/connect` | `POST` | Saves `{ ssid, password }`, stops AP, connects `wlan0`, or re-opens AP on failure |
| `/api/wifi/forget` | `POST` | Deletes a saved Wi-Fi profile `{ name }` |
| `/api/wifi/reconnect` | `POST` | Exits AP mode and retries saved Wi-Fi networks |

> All responses include `X-Request-ID`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: strict-origin-when-cross-origin`.

---

## Detailed Guide
* 📱 **Captive Portal State Machine & User Guide:** [`CAPTIVE_PORTAL_GUIDE.md`](CAPTIVE_PORTAL_GUIDE.md)
