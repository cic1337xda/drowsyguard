<p align="center">
  <img src="logo.svg" width="120" height="120" alt="Logo DrowsyGuard AI" />
</p>

<h1 align="center">DrowsyGuard AI — Studio Telemetri AR Pengesan Mengantuk Pemandu</h1>

<p align="center">
  <b>Sistem pemantauan keletihan pemandu berasaskan Edge-AI pada Raspberry Pi 5 dengan HUD AR muka 478-titik, pemarkahan fokus berterusan (Fatigue-Debt), kembar digital kepala 3D, penggera buzzer GPIO, dan portal Wi-Fi Captive automatik untuk telefon pintar</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Raspberry%20Pi%205-C51A4A?logo=raspberrypi&logoColor=white" alt="Raspberry Pi 5" />
  <img src="https://img.shields.io/badge/AI%20Vision-MediaPipe%20478--pt-0097A7?logo=google&logoColor=white" alt="MediaPipe 478-pt" />
  <img src="https://img.shields.io/badge/Backend-Python%20%2B%20Flask-3776AB?logo=python&logoColor=white" alt="Python Flask" />
  <img src="https://img.shields.io/badge/Penstriman-MJPEG%20%2B%20SSE-10B981" alt="MJPEG + SSE" />
  <img src="https://img.shields.io/badge/Wi--Fi-Captive%20AP%20192.168.4.1-2563EB" alt="Captive Portal" />
  <img src="https://img.shields.io/badge/Lesen-Pendidikan-64748B" alt="Lesen Pendidikan" />
</p>

> **Ringkasan Eksekutif:** DrowsyGuard AI ialah sistem pengesanan mengantuk pemandu (*edge computer vision*) kendiri yang dijalankan terus pada **Raspberry Pi 5** menggunakan **kamera CSI IMX219**, **buzzer piezo GPIO 26**, dan **kawalan penyejukan kipas PWM**. Sistem ini menstrim video bersih `1280×720` bersama paparan *Augmented Reality* (AR) muka 60 FPS berdefinisi tinggi, menilai **Skor Kualiti Fokus Berterusan (`100 → 0`)** termasuk pengesanan **mata kuyu (*sub-threshold droopy eyes*)** pada setiap selang `15s / 30s / 60s`, serta dilengkapi **Portal Wi-Fi Captive ala ESP32 (`DrowsyGuard-Setup` @ `192.168.4.1`)** bagi menukar sambungan Wi-Fi terus daripada telefon pintar tanpa terminal.

---

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](README_MY.md)**

---

## 🏗️ Seni Bina Sistem Aras Tinggi

```text
+---------------------------------------------------------------------------------------+
|                          PENGAWAL EDGE RASPBERRY PI 5                                 |
|                                                                                       |
|  [Kamera CSI IMX219 8MP] ──(MIPI CSI-2 / PiSP ISP)──► Picamera2 (1280x720 RGB888)     |
|                                                           │                           |
|                                    ┌──────────────────────┴──────────────────────┐    |
|                                    ▼                                             ▼    |
|                          Pengekod MJPEG Bersih                       MediaPipe 478-pt |
|                          (/video_feed @ 720p)                        Face Landmarker  |
|                                    │                                 (640x360 @ 15-20Hz)
|                                    │                                             │    |
|                                    │                     EAR · MAR · 3D PnP Pose │    |
|                                    │                     Mata Kuyu + Fatigue     │    |
|                                    │                     Debt Focus Score (0-100)│    |
|                                    │                                             │    |
|  [Buzzer Piezo GPIO 26] ◄──(lgpio / gpiozero)────────────────────┬───────────────┤    |
|  [Kipas PWM JST-SH]     ◄──(Lengkung Terma Kernel 35°C→68°C)     │               ▼    |
|                                                                  │    Telemetri SSE   |
|  [drowsyguard-app.service :5000] ◄───────────────────────────────┴──► (/api/stream)   |
|                                                                                       |
|  [drowsyguard-wifi.service :80] ──► Watchdog NetworkManager (timeout 25 saat)         |
|         ├── Wi-Fi Tersimpan Dijumpai ─► Mod STA ("/" hala ke :5000, "/wifi" Portal)   |
|         └── Tiada Wi-Fi (≥25s) ───────► AP Captive "DrowsyGuard-Setup" @ 192.168.4.1  |
+---------------------------------------------------------------------------------------+
                                        │
                          (Wi-Fi LAN / Hotspot Captive)
                                        ▼
+---------------------------------------------------------------------------------------+
|                        ANTARA MUKA KLIEN WEB & TELEFON PINTAR                         |
|  • Studio Telemetri AR Skrin Penuh (http://pi.local:5000) — Kanvas AR + Kepala 3D     |
|  • Portal Tetapan Wi-Fi Mudah Alih (http://192.168.4.1 / http://pi.local/wifi)        |
+---------------------------------------------------------------------------------------+
```

---

## 🔌 Litar Perkakasan & Skematik Pendawaian

<p align="center">
  <img src="Schematic_drowsyguard_2026-12-27.png" width="860" alt="Skematik Litar Perkakasan EasyEDA DrowsyGuard Node" />
</p>

* 📄 **Muat Turun PDF Skematik Boleh Cetak:** [`Schematic_drowsyguard_2026-12-27.pdf`](Schematic_drowsyguard_2026-12-27.pdf)
* 📄 **Gambaran Perkakasan & BOM:** [`hardware/README_MY.md`](hardware/README_MY.md) | [`hardware/README.md`](hardware/README.md)
* 📄 **Panduan Pendawaian & Pinout Terperinci:** [`hardware/PINOUT_AND_WIRING_MY.md`](hardware/PINOUT_AND_WIRING_MY.md) | [`hardware/PINOUT_AND_WIRING.md`](hardware/PINOUT_AND_WIRING.md)

---

## 📌 Jadual Pinout Perkakasan

| Pin / Header Raspberry Pi 5 (`RPI1`) | Net / Rujukan Skematik | Komponen Disambung | Penerangan Isyarat | Spesifikasi Elektrik / Pemacu |
| :--- | :--- | :--- | :--- | :--- |
| **Pin 37 (`GPIO 26`)** | `D26` → `BZ1` Pin 1 (`+`) | Buzzer Piezo Aktif (`BZ1`) | Output penggera digital 3-tahap ADAS *active-high* | Logik `3.3V` · Maksimum `16 mA` terus (`gpiozero` + `lgpio`) |
| **Pin 39 (`GND`)** | `GND` → `BZ1` Pin 2 (`-`) | Buzzer Piezo Aktif (`BZ1`) | Laluan bumi (*ground*) sepunya | Rujukan bumi `0V` |
| **`CAM/DISP0` / `CAM/DISP1`** (FPC 22-pin) | `CAM` (Pin 43) | Modul Kamera IMX219 8MP | Video pembezaan MIPI CSI-2 & kawalan I²C | `dtoverlay=imx219,cam0` atau `cam1` · `1280×720 RGB888` melalui PiSP ISP |
| **USB-C Power (`Pin 41`)** | `5V` | Bekalan Kuasa 27W / Penukar Buck | Input kuasa DC terkawal | `5.0V–5.1V DC`, `5.0A` PD disyorkan (elak *under-voltage*) |
| **JST-SH `FAN` Pin 1–4** | `FAN` | Penyejuk Aktif Pi 5 (Heatsink + Kipas) | Pin 1 GND, Pin 2 `+5V`, Pin 3 Tacho, Pin 4 PWM | Lengkung terma PWM kernel (`35°C→68°C`) · RPM melalui `hwmon` |
| **Onboard `wlan0`** | Tanpa Wayar | Radio Wi-Fi Dwi-Jalur CYW43455 | Mod klien STA & Hotspot Captive 2.4 GHz | Diuruskan oleh NetworkManager + `dnsmasq-base` (`192.168.4.1`) |

---

## ✨ Ciri Utama & Kelebihan Algoritma

### 1. Biometrik Wajah Pelbagai Mod (`drowsiness_app/`)
* **Eye Aspect Ratio (EAR) & PERCLOS:** Mengira nisbah bukaan kelopak mata kiri & kanan (6 titik setiap mata), bilangan kelipan, pengesanan kelipan lambat (`>0.45s`), serta peratusan PERCLOS 60 saat.
* **Pengesanan Mata Kuyu (*Sub-Threshold Droopy Eyes*):** Menjejaki garis dasar mata celik pemandu secara adaptif dan mengesan mata kuyu (`ear_threshold < EAR < droopy_threshold`) walaupun mata belum tertutup sepenuhnya.
* **Mouth Aspect Ratio (MAR) — Menguap:** Mengukur bukaan mulut (8 titik bibir) dengan penalti keletihan progresif dalam tetingkap memori 3 minit.
* **Anggaran Pose Kepala 3D (`cv2.solvePnP`):** Mengira sudut Pitch, Yaw, dan Roll relatif kepada garis dasar tegak (`Pitch > 10°` selama `1.1s` mencetuskan amaran kepala terangguk) serta memancarkan vektor arah pandangan 3D pada kanvas AR.
* **Penggera Buzzer Pintar 3-Tahap ADAS:** Mengelak *alarm fatigue* — menguap sekali hanya papar amaran visual (Tahap 1), kombinasi keletihan (`Focus < 55`) membunyikan denyutan sopan 2× setiap 4s (Tahap 2), dan *microsleep* kritikal (mata tutup `≥1.5s` atau kepala tunduk `≥1.1s`) mencetuskan penggera berterusan serta-merta (Tahap 3).

### 2. Model Kualiti Fokus Berterusan (*Continuous Fatigue-Debt `100 → 0`*)
* Menggantikan status amaran binari dengan model fisiologi **Skor Fokus (`100` Fokus Optimum → `0` Keletihan Kritikal)** yang menyusut secara kumulatif apabila menguap berulang, mata kuyu berpanjangan, atau kepala terangguk, serta pulih perlahan-lahan (`0.28–1.15 mata/saat`) selepas `3.0s` pemandu benar-benar celik & fokus.
* Penilaian berkala boleh dipilih terus di HUD (**`15s` / `30s` / `60s`**) berserta graf sejarah bar, jadual terperinci (**Purata Bukaan Mata %, EAR, Kuyu %, PERCLOS %, Menguap, Angguk, Tutup Mata**), dan eksport **CSV**.

### 3. HUD AR Skrin Penuh & Kembar Digital Kepala 3D
* Memisahkan strim video MJPEG `1280×720` yang bersih daripada data telemetri *Server-Sent Events* (`/api/stream`) bagi melukis **HUD AR Kanvas HiDPI 60 FPS**: kurungan *target-lock* muka, kontur mata & iris bercahaya (Hijau → Kuning Kuyu → Merah Tutup), kontur mulut, vektor arah pandangan 3D, label biometrik terapung, dan **Buih Skor Fokus AR**.
* Dilengkapi **Kembar Digital Kepala Pemandu 3D (Three.js)**, **Auto-Kalibrasi 3 saat**, pelaras *threshold* langsung, tema Gelap/Cerah, serta penggera berkembar Audio Pelayar + Buzzer GPIO 26.

### 4. Portal Wi-Fi Captive Tanpa Terminal (`wifi_portal/`)
* **Watchdog automatik 25 saat** membuka hotspot terbuka **`DrowsyGuard-Setup`** pada **`192.168.4.1`** bersama *DNS hijack* (`address=/#/192.168.4.1`) dan **RFC 8910 Option 114** supaya halaman persediaan Wi-Fi muncul automatik di Android & iPhone.
* Reka bentuk *mobile-first* 100% luar talian (*offline*), menyokong imbasan rangkaian berdekatan, penyimpanan kekal (*persistent*) dalam NetworkManager, pemadaman rangkaian lama, dan pembukaan semula AP secara automatik jika kata laluan salah.

---

## 📁 Struktur Repositori Tersusun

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

## 🚀 Panduan Mula Pantas (Raspberry Pi 5)

### 1. Pakej Sistem & Konfigurasi Boot Kamera / Kipas
Pasang pakej teras Raspberry Pi OS (Debian Bookworm / Trixie 64-bit):
```bash
sudo apt update && sudo apt install -y python3-picamera2 python3-venv dnsmasq-base curl
```

Tambahkan overlay kamera IMX219 dan lengkung penyejukan kipas PWM daripada [`deploy/pi5-fan-curve.txt`](deploy/pi5-fan-curve.txt) ke dalam `/boot/firmware/config.txt`, kemudian *reboot*:
```bash
echo "dtoverlay=imx219,cam1" | sudo tee -a /boot/firmware/config.txt
cat deploy/pi5-fan-curve.txt | sudo tee -a /boot/firmware/config.txt
sudo reboot
```

### 2. Persekitaran Maya Python (`venv`) & Kebergantungan
Bina `venv` dengan `--system-site-packages` supaya modul `picamera2` sistem boleh dicapai:
```bash
python3 -m venv --system-site-packages venv
source venv/bin/activate
pip install -r requirements.txt
```

### 3. Pemasangan Automatik Servis `systemd` & Portal Captive
Jalankan skrip pemasang untuk memuat turun `face_landmarker.task`, menetapkan DNS captive NetworkManager, dan mengaktifkan kedua-dua servis *auto-start*:
```bash
sudo bash deploy/install.sh
```

### 4. Akses Sistem
* **Studio AR Pengesan Mengantuk:** `http://pi.local:5000` (atau `http://<IP_PI>`)
* **Pengurus Wi-Fi Mudah Alih (semasa dalam talian):** `http://pi.local/wifi`
* **Portal Captive Automatik (bila tiada Wi-Fi ≥25s):** Sambung ke Wi-Fi **`DrowsyGuard-Setup`** → `http://192.168.4.1`

---

## 📚 Indeks Dokumentasi Subsistem

| Modul | Panduan Bahasa Inggeris | Panduan Bahasa Melayu |
| :--- | :--- | :--- |
| **Studio Telemetri AR** | [`drowsiness_app/README.md`](drowsiness_app/README.md) | [`drowsiness_app/README_MY.md`](drowsiness_app/README_MY.md) |
| **Rujukan API REST, SSE & Health** | [`drowsiness_app/API_DOCUMENTATION.md`](drowsiness_app/API_DOCUMENTATION.md) | [`drowsiness_app/API_DOCUMENTATION_MY.md`](drowsiness_app/API_DOCUMENTATION_MY.md) |
| **Algoritma CV & Model Keletihan** | [`drowsiness_app/ALGORITHM_AND_ARCHITECTURE.md`](drowsiness_app/ALGORITHM_AND_ARCHITECTURE.md) | [`drowsiness_app/ALGORITHM_AND_ARCHITECTURE_MY.md`](drowsiness_app/ALGORITHM_AND_ARCHITECTURE_MY.md) |
| **Keselamatan & Seni Bina Edge** | [`drowsiness_app/SECURITY_AND_ARCHITECTURE.md`](drowsiness_app/SECURITY_AND_ARCHITECTURE.md) | [`drowsiness_app/SECURITY_AND_ARCHITECTURE_MY.md`](drowsiness_app/SECURITY_AND_ARCHITECTURE_MY.md) |
| **Pengurus Wi-Fi & Portal Captive** | [`wifi_portal/README.md`](wifi_portal/README.md) · [`CAPTIVE_PORTAL_GUIDE.md`](wifi_portal/CAPTIVE_PORTAL_GUIDE.md) | [`wifi_portal/README_MY.md`](wifi_portal/README_MY.md) · [`CAPTIVE_PORTAL_GUIDE_MY.md`](wifi_portal/CAPTIVE_PORTAL_GUIDE_MY.md) |
| **Gambaran Perkakasan & Pendawaian** | [`hardware/README.md`](hardware/README.md) · [`PINOUT_AND_WIRING.md`](hardware/PINOUT_AND_WIRING.md) | [`hardware/README_MY.md`](hardware/README_MY.md) · [`PINOUT_AND_WIRING_MY.md`](hardware/PINOUT_AND_WIRING_MY.md) |
| **Pemasangan `systemd` & Terma** | [`deploy/README.md`](deploy/README.md) | [`deploy/README_MY.md`](deploy/README_MY.md) |

---

## 📜 Lesen
* Dibangunkan untuk **Tujuan Pendidikan Sahaja** (*Educational Purposes Only*).
