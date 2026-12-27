# DrowsyGuard AI — Studio Telemetri AR (`drowsiness_app/`)

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](README_MY.md)**

---

## Gambaran Keseluruhan

Subsistem `drowsiness_app/` menempatkan enjin penglihatan komputer masa nyata (`drowsiness_app.py`) dan papan pemuka Studio Telemetri *Augmented Reality* (AR) skrin penuh (`static/`). Ia merakam video `1280×720` daripada kamera IMX219 pada Raspberry Pi 5, menjalankan inferens MediaPipe *Face Landmarker* 478-titik pada salinan `640×360` pada kelajuan 15–20 FPS, mengawal buzzer fizikal GPIO 26, serta menstrim video MJPEG bersih bersama data SSE kepada mana-mana pelayar web.

---

## Timbunan Teknologi

| Lapisan | Teknologi | Peranan |
| :--- | :--- | :--- |
| **Tangkap Video** | `Picamera2` + PiSP ISP | Tangkap video `1280×720` RGB888 pecutan perkakasan |
| **Inferens AI** | MediaPipe `FaceLandmarker` (478 titik) + OpenCV | Nisbah EAR/MAR & anggaran pose kepala 3D `solvePnP` |
| **Pelayan Web** | Python 3 + Flask (*threaded*) | MJPEG `/video_feed`, SSE `/api/stream`, REST API (`:5000`) |
| **I/O Perkakasan** | `gpiozero` + `lgpio`, `/sys/class/thermal` | Buzzer piezo GPIO 26 serta bacaan suhu CPU & RPM kipas |
| **Antara Muka AR** | Kanvas HTML5 (HiDPI 60 FPS) + Three.js r149 | Tindihan AR muka, osiloskop, analitik & kembar kepala 3D |

---

## Menjalankan Secara Manual (Mod Pembangunan)

```bash
cd drowsiness_app
source ../venv/bin/activate
python drowsiness_app.py
```

Buka `http://pi.local:5000` (atau `http://<IP_PI>:5000`) dalam pelayar. Tekan **`F`** untuk mod skrin penuh.

---

## Panduan Subsistem Terperinci
* 📡 **Rujukan API REST, SSE & Health:** [`API_DOCUMENTATION_MY.md`](API_DOCUMENTATION_MY.md)
* 🧠 **Algoritma CV & Model Keletihan:** [`ALGORITHM_AND_ARCHITECTURE_MY.md`](ALGORITHM_AND_ARCHITECTURE_MY.md)
* 🛡️ **Keselamatan, Privasi & Seni Bina Edge:** [`SECURITY_AND_ARCHITECTURE_MY.md`](SECURITY_AND_ARCHITECTURE_MY.md)
