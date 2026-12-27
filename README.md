<p align="center">
  <img src="logo.svg" width="120" height="120" alt="DrowsyGuard AI Logo" />
</p>

<h1 align="center">DrowsyGuard AI — Driver Drowsiness AR Telemetry Studio</h1>

<p align="center">
  <b>Edge-AI driver fatigue monitoring on Raspberry Pi 5 with 478-point AR facial HUD, continuous fatigue-debt scoring, 3D head-pose digital twin, GPIO buzzer alerts, and zero-touch mobile Wi-Fi captive portal</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Raspberry%20Pi%205-C51A4A?logo=raspberrypi&logoColor=white" alt="Raspberry Pi 5" />
  <img src="https://img.shields.io/badge/AI%20Vision-MediaPipe%20478--pt-0097A7?logo=google&logoColor=white" alt="MediaPipe 478-pt" />
  <img src="https://img.shields.io/badge/Backend-Python%20%2B%20Flask-3776AB?logo=python&logoColor=white" alt="Python Flask" />
  <img src="https://img.shields.io/badge/Streaming-MJPEG%20%2B%20SSE-10B981" alt="MJPEG + SSE" />
  <img src="https://img.shields.io/badge/Provisioning-Captive%20AP%20192.168.4.1-2563EB" alt="Captive Portal" />
  <img src="https://img.shields.io/badge/License-Educational-64748B" alt="Educational License" />
</p>

> **Executive Summary:** DrowsyGuard AI is a standalone edge computer-vision driver monitoring system running directly on a **Raspberry Pi 5** with an **IMX219 CSI camera**, **GPIO 26 audible piezo buzzer**, and **kernel-managed PWM cooling**. It streams clean `1280×720` video alongside real-time 60 FPS HiDPI Augmented Reality (AR) facial overlays, evaluates a physiological **Continuous Fatigue-Debt & Droopy-Eye Focus Score (`100 → 0`)** across configurable `15s / 30s / 60s` intervals, and includes an **ESP32-style automatic Wi-Fi Captive Portal (`DrowsyGuard-Setup` @ `192.168.4.1`)** so the device can be provisioned from any smartphone without touching a terminal.

---

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](README_MY.md)**

---

## 🏗️ High-Level System Architecture

```text
+---------------------------------------------------------------------------------------+
|                          RASPBERRY PI 5 EDGE CONTROLLER                               |
|                                                                                       |
|  [IMX219 8MP CSI Cam] ──(MIPI CSI-2 / PiSP ISP)──► Picamera2 (1280x720 RGB888)        |
|                                                         │                             |
|                                  ┌──────────────────────┴──────────────────────┐      |
|                                  ▼                                             ▼      |
|                        Clean MJPEG Encoder                         MediaPipe 478-pt   |
|                        (/video_feed @ 720p)                        Face Landmarker    |
|                                  │                                 (640x360 @ 15-20Hz)|
|                                  │                                             │      |
|                                  │                     EAR · MAR · 3D PnP Pose │      |
|                                  │                     Droopy Eye + Fatigue    │      |
|                                  │                     Debt Focus Score (0-100)│      |
|                                  │                                             │      |
|  [GPIO 26 Piezo Buzzer] ◄──(lgpio / gpiozero)──────────────────┬───────────────┤      |
|  [JST-SH PWM Fan]       ◄──(Kernel Thermal Curve 35°C→68°C)    │               ▼      |
|                                                                │      SSE Telemetry   |
|  [drowsyguard-app.service :5000] ◄─────────────────────────────┴───► (/api/stream)    |
|                                                                                       |
|  [drowsyguard-wifi.service :80] ──► NetworkManager Watchdog (25s timeout)             |
|         ├── Known Wi-Fi Available ─► STA Mode ("/" redirects to :5000, "/wifi" UI)    |
|         └── No Wi-Fi (≥25s) ───────► Captive AP "DrowsyGuard-Setup" @ 192.168.4.1     |
+---------------------------------------------------------------------------------------+
                                        │
                          (LAN Wi-Fi / Captive Hotspot)
                                        ▼
+---------------------------------------------------------------------------------------+
|                        WEB & MOBILE CLIENT INTERFACES                                 |
|  • Fullscreen AR Telemetry Studio (http://pi.local:5000) — Canvas AR + 3D Head Twin   |
|  • Mobile-First Wi-Fi Provisioning Portal (http://192.168.4.1 / http://pi.local/wifi) |
+---------------------------------------------------------------------------------------+
```

---

## 🔌 Hardware Circuit & Wiring Schematic

<p align="center">
  <img src="Schematic_drowsyguard_2026-12-27.png" width="860" alt="DrowsyGuard Node EasyEDA Hardware Circuit Schematic" />
</p>

* 📄 **Download Printable Schematic PDF:** [`Schematic_drowsyguard_2026-12-27.pdf`](Schematic_drowsyguard_2026-12-27.pdf)
* 📄 **Hardware Overview & BOM:** [`hardware/README.md`](hardware/README.md) | [`hardware/README_MY.md`](hardware/README_MY.md)
* 📄 **Detailed Wiring & Pinout Guide:** [`hardware/PINOUT_AND_WIRING.md`](hardware/PINOUT_AND_WIRING.md) | [`hardware/PINOUT_AND_WIRING_MY.md`](hardware/PINOUT_AND_WIRING_MY.md)

---

## 📌 Hardware Pinout Table

| Raspberry Pi 5 (`RPI1`) Pin / Header | Schematic Net / Ref | Connected Component | Signal Description | Electrical / Driver Specs |
| :--- | :--- | :--- | :--- | :--- |
| **Pin 37 (`GPIO 26`)** | `D26` → `BZ1` Pin 1 (`+`) | Active Piezo Buzzer (`BZ1`) | Digital active-high 3-tier ADAS alarm output | `3.3V` logic · Max `16 mA` direct (`gpiozero` + `lgpio`) |
| **Pin 39 (`GND`)** | `GND` → `BZ1` Pin 2 (`-`) | Active Piezo Buzzer (`BZ1`) | Common ground return | `0V` Ground reference |
| **`CAM/DISP0` / `CAM/DISP1`** (22-pin FPC) | `CAM` (Pin 43) | IMX219 8MP Camera Module | MIPI CSI-2 differential video & I²C control | `dtoverlay=imx219,cam0` or `cam1` · `1280×720 RGB888` via PiSP ISP |
| **USB-C Power (`Pin 41`)** | `5V` | 27W Power Supply / Buck Converter | Regulated DC main power input | `5.0V–5.1V DC`, `5.0A` PD recommended (prevents under-voltage) |
| **JST-SH `FAN` Pin 1–4** | `FAN` | Pi 5 Active Cooler (Heatsink + Fan) | Pin 1 GND, Pin 2 `+5V`, Pin 3 Tacho, Pin 4 PWM | Kernel PWM thermal curve (`35°C→68°C`) · RPM via `hwmon` |
| **Onboard `wlan0`** | Wireless | CYW43455 Dual-Band Radio | Wi-Fi STA client & 2.4 GHz Captive AP | Managed by NetworkManager + `dnsmasq-base` (`192.168.4.1`) |

---

## ✨ Key Features & Algorithmic Highlights

### 1. Multi-Modal Facial Biometrics (`drowsiness_app/`)
* **Eye Aspect Ratio (EAR) & PERCLOS:** Computes 6-point bilateral eye openness, blink counts, sluggish-blink detection (`>0.45s`), and rolling 60-second PERCLOS percentage.
* **Sub-Threshold Droopy Eye ("Mata Kuyu") Detection:** Continuously tracks an adaptive upright open-eye baseline and flags heavy eyelids (`ear_threshold < EAR < droopy_threshold`) even before full eye closure occurs.
* **Mouth Aspect Ratio (MAR) Yawn Detection:** Measures 8-point inner/outer lip opening with progressive fatigue compounding across a rolling 3-minute memory window.
* **3D Head Pose Estimation (`cv2.solvePnP`):** Computes Pitch, Yaw, and Roll relative to a calibrated upright neutral baseline (`Pitch > 10°` for `1.1s` triggers downward head-nod alert) and projects a live 3D gaze axis onto the AR canvas.
* **3-Tier ADAS Smart Buzzer Escalation:** Eliminates alarm fatigue — isolated yawns trigger visual cues only (Tier 1), combined fatigue (`Focus < 55`) sounds polite 2-beep pulses every 4s (Tier 2), and acute microsleep (eyes closed `≥1.5s` or head nod `≥1.1s`) fires an immediate continuous alarm (Tier 3).

### 2. Continuous Fatigue-Debt Focus Quality Scoring (`100 → 0`)
* Replaces binary alarm states with a realistic physiological **Focus Quality (`100` Optimal → `0` Critical Fatigue)** model featuring progressive fatigue accumulation and gradual recovery (`0.28–1.15 pts/s` after `3.0s` of verified alertness).
* Evaluates periodic windows selectable directly on the HUD (**`15s` / `30s` / `60s`**) and logs **Focus Score, Grade, Avg Eye Open %, Avg EAR, Droopy %, PERCLOS %, Yawns, Nods, and Eye Closures** with one-click **CSV Export**.

### 3. Fullscreen AR HUD & 3D Head-Pose Digital Twin
* Decoupled clean `1280×720` MJPEG video + Server-Sent Events (`/api/stream`) rendering a silky **60 FPS HiDPI Canvas AR HUD**: target-lock face brackets, glowing eye/iris contours (Green → Amber Droopy → Red Closed), mouth contours, 3D nose gaze vector, floating biometric callouts, and an **AR Focus Score Bubble**.
* Includes a live **Three.js 3D Driver Head-Pose Digital Twin** (with automatic 2D fallback), **3-second Auto-Calibration**, live threshold sliders, Obsidian Dark / Alpine Light themes, and Web Audio + GPIO 26 dual alarms.

### 4. Zero-Touch Mobile Wi-Fi Captive Portal (`wifi_portal/`)
* Automatic **25-second watchdog** falls back to an open **`DrowsyGuard-Setup`** hotspot at **`192.168.4.1`** with DNS hijacking (`address=/#/192.168.4.1`) and **RFC 8910 Option 114** captive popup for Android and iOS.
* Clean offline-first mobile interface with nearby SSID scanning, persistent NetworkManager storage, saved network forgetting, and automatic AP re-entry if credentials fail.

---

## 📁 Clean Repository Structure

```text
Wafiy/
├── logo.svg
├── favicon.svg
├── favicon.ico
├── Schematic_drowsyguard_2026-12-27.png
├── Schematic_drowsyguard_2026-12-27.pdf
├── README.md
├── README_MY.md
├── .env.example
├── requirements.txt
├── drowsiness_app/
│   ├── drowsiness_app.py
│   ├── README.md
│   ├── README_MY.md
│   ├── API_DOCUMENTATION.md
│   ├── API_DOCUMENTATION_MY.md
│   ├── ALGORITHM_AND_ARCHITECTURE.md
│   ├── ALGORITHM_AND_ARCHITECTURE_MY.md
│   ├── SECURITY_AND_ARCHITECTURE.md
│   ├── SECURITY_AND_ARCHITECTURE_MY.md
│   └── static/
│       ├── logo.svg
│       ├── favicon.svg
│       ├── favicon.ico
│       ├── index.html
│       ├── 404.html
│       ├── robots.txt
│       ├── llms.txt
│       ├── style.css
│       ├── studio.js
│       └── driver-3d.js
├── wifi_portal/
│   ├── wifi_manager.py
│   ├── README.md
│   ├── README_MY.md
│   ├── CAPTIVE_PORTAL_GUIDE.md
│   ├── CAPTIVE_PORTAL_GUIDE_MY.md
│   └── static/
│       ├── favicon.svg
│       ├── favicon.ico
│       ├── portal.html
│       ├── portal.css
│       └── portal.js
├── hardware/
│   ├── README.md
│   ├── README_MY.md
│   ├── PINOUT_AND_WIRING.md
│   └── PINOUT_AND_WIRING_MY.md
└── deploy/
    ├── README.md
    ├── README_MY.md
    ├── install.sh
    ├── drowsyguard-app.service
    ├── drowsyguard-wifi.service
    ├── drowsyguard-captive.conf
    └── pi5-fan-curve.txt
```

---

## 🚀 Quick Start Guide (Raspberry Pi 5)

### 1. System Packages & Camera / Cooling Boot Config
Install Raspberry Pi OS (Debian Bookworm / Trixie, 64-bit) with `picamera2` and `dnsmasq-base`:
```bash
sudo apt update && sudo apt install -y python3-picamera2 python3-venv dnsmasq-base curl
```

Append the IMX219 camera overlay and active cooling fan curve from [`deploy/pi5-fan-curve.txt`](deploy/pi5-fan-curve.txt) into `/boot/firmware/config.txt`, then reboot:
```bash
echo "dtoverlay=imx219,cam1" | sudo tee -a /boot/firmware/config.txt
cat deploy/pi5-fan-curve.txt | sudo tee -a /boot/firmware/config.txt
sudo reboot
```

### 2. Python Virtual Environment & Dependencies
Create a virtual environment inheriting system `picamera2` bindings:
```bash
python3 -m venv --system-site-packages venv
source venv/bin/activate
pip install -r requirements.txt
```

### 3. Automated Systemd & Captive Portal Installation
Run the deployment installer to download `face_landmarker.task`, configure NetworkManager captive DNS, and enable both auto-start services:
```bash
sudo bash deploy/install.sh
```

### 4. Access the System
* **Fullscreen AR Drowsiness Studio:** `http://pi.local:5000` (or `http://<PI_IP>`)
* **Mobile Wi-Fi Manager (when online):** `http://pi.local/wifi`
* **Auto-Fallback Captive Portal (when offline ≥25s):** Join Wi-Fi **`DrowsyGuard-Setup`** → `http://192.168.4.1`

---

## 📚 Subsystem Documentation Index

| Module | English Guide | Panduan Bahasa Melayu |
| :--- | :--- | :--- |
| **AR Telemetry Studio** | [`drowsiness_app/README.md`](drowsiness_app/README.md) | [`drowsiness_app/README_MY.md`](drowsiness_app/README_MY.md) |
| **REST, SSE & Health API** | [`drowsiness_app/API_DOCUMENTATION.md`](drowsiness_app/API_DOCUMENTATION.md) | [`drowsiness_app/API_DOCUMENTATION_MY.md`](drowsiness_app/API_DOCUMENTATION_MY.md) |
| **CV Algorithm & Fatigue Model** | [`drowsiness_app/ALGORITHM_AND_ARCHITECTURE.md`](drowsiness_app/ALGORITHM_AND_ARCHITECTURE.md) | [`drowsiness_app/ALGORITHM_AND_ARCHITECTURE_MY.md`](drowsiness_app/ALGORITHM_AND_ARCHITECTURE_MY.md) |
| **Security & Edge Architecture** | [`drowsiness_app/SECURITY_AND_ARCHITECTURE.md`](drowsiness_app/SECURITY_AND_ARCHITECTURE.md) | [`drowsiness_app/SECURITY_AND_ARCHITECTURE_MY.md`](drowsiness_app/SECURITY_AND_ARCHITECTURE_MY.md) |
| **Wi-Fi Manager & Captive Portal** | [`wifi_portal/README.md`](wifi_portal/README.md) · [`CAPTIVE_PORTAL_GUIDE.md`](wifi_portal/CAPTIVE_PORTAL_GUIDE.md) | [`wifi_portal/README_MY.md`](wifi_portal/README_MY.md) · [`CAPTIVE_PORTAL_GUIDE_MY.md`](wifi_portal/CAPTIVE_PORTAL_GUIDE_MY.md) |
| **Hardware Overview & Wiring** | [`hardware/README.md`](hardware/README.md) · [`PINOUT_AND_WIRING.md`](hardware/PINOUT_AND_WIRING.md) | [`hardware/README_MY.md`](hardware/README_MY.md) · [`PINOUT_AND_WIRING_MY.md`](hardware/PINOUT_AND_WIRING_MY.md) |
| **Systemd & Thermal Deployment** | [`deploy/README.md`](deploy/README.md) | [`deploy/README_MY.md`](deploy/README_MY.md) |

---

## 📜 License
* Developed for **Educational Purposes Only**.
