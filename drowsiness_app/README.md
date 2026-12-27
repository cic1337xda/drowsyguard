# DrowsyGuard AI — AR Telemetry Studio (`drowsiness_app/`)

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](README_MY.md)**

---

## Overview

The `drowsiness_app/` subsystem houses the real-time computer vision backend (`drowsiness_app.py`) and the full-screen Augmented Reality (AR) Telemetry Studio frontend (`static/`). It captures `1280×720` video from the Raspberry Pi 5 IMX219 camera, runs MediaPipe 478-point Face Landmarker inference on a `640×360` working copy for 15–20 FPS edge responsiveness, drives the GPIO 26 physical alarm buzzer, and streams decoupled MJPEG video + SSE telemetry to any web browser.

---

## Tech Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Capture** | `Picamera2` + PiSP ISP | `1280×720` RGB888 hardware-accelerated capture |
| **AI Inference** | MediaPipe `FaceLandmarker` (478 pts) + OpenCV | Eye/Mouth ratios & 3D `solvePnP` head pose |
| **Web Server** | Python 3 + Flask (threaded) | MJPEG `/video_feed`, SSE `/api/stream`, REST API (`:5000`) |
| **Hardware I/O** | `gpiozero` + `lgpio`, `/sys/class/thermal` | GPIO 26 piezo buzzer & Pi 5 CPU temperature / RPM |
| **Frontend AR** | HTML5 Canvas (60 FPS HiDPI) + Three.js r149 | AR facial overlay, oscilloscopes, analytics & 3D head twin |

---

## Running Manually (Development Mode)

```bash
cd drowsiness_app
source ../venv/bin/activate
python drowsiness_app.py
```

Open `http://pi.local:5000` (or `http://<PI_IP>:5000`) in a browser. Press **`F`** for fullscreen mode.

---

## Detailed Subsystem Guides
* 📡 **REST, SSE & Health API Reference:** [`API_DOCUMENTATION.md`](API_DOCUMENTATION.md)
* 🧠 **Computer Vision & Fatigue-Debt Algorithm:** [`ALGORITHM_AND_ARCHITECTURE.md`](ALGORITHM_AND_ARCHITECTURE.md)
* 🛡️ **Security, Privacy & Edge Architecture:** [`SECURITY_AND_ARCHITECTURE.md`](SECURITY_AND_ARCHITECTURE.md)
