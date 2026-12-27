# Pinout Perkakasan, Pendawaian & Senarai Bahan (`hardware/`)

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](PINOUT_AND_WIRING.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](PINOUT_AND_WIRING_MY.md)**

---

## Skematik Litar EasyEDA (`DROWSYGUARD NODE` — Rev 1.0)

<p align="center">
  <img src="../Schematic_drowsyguard_2026-12-27.png" width="840" alt="Skematik Pendawaian Perkakasan EasyEDA DrowsyGuard Node" />
</p>

* 📄 **PDF Vektor Boleh Cetak:** [`../Schematic_drowsyguard_2026-12-27.pdf`](../Schematic_drowsyguard_2026-12-27.pdf)
* 📄 **Gambaran Subsistem Perkakasan:** [`README_MY.md`](README_MY.md)

---

## Senarai Bahan (*Bill of Materials — BOM*)

| Kuantiti | Rujukan | Komponen | Spesifikasi / Nota |
| :---: | :---: | :--- | :--- |
| 1 | `RPI1` | **Raspberry Pi 5** | 4GB atau 8GB RAM, Debian 12/13 (64-bit) |
| 1 | `CAM` | **Modul Kamera IMX219 8MP** | Berserta kabel FPC CSI 22-pin (Pi 5) ke 15-pin (kamera) |
| 1 | `BZ1` | **Buzzer Piezo Aktif 3.3V** | Arus rendah (`≤16 mA`) terus ke GPIO (atau buzzer 5V + transistor NPN 2N2222 + perintang 1 kΩ) |
| 1 | `FAN` | **Penyejuk Aktif Pi 5** | Heatsink aluminium + kipas PWM JST-SH 4-pin |
| 1 | `PWR` | **Bekalan Kuasa USB-C PD 5V / 5A** | Adapter rasmi 27W atau penukar buck automotif 12V→5V 5A |
| 1 | — | **Kad microSD** | 32GB+ Kelas 10 / A2 |

---

## Sambungan Pendawaian Terperinci

### 1. Buzzer Piezo Aktif (`BZ1`) → Header GPIO 40-Pin (`RPI1`)
| Pin `BZ1` | Net Skematik | Pin Fizikal Pi 5 | BCM GPIO | Isyarat |
| :---: | :---: | :--- | :--- | :--- |
| Pin 1 (`+`) | `D26` | **Pin 37** | `GPIO 26` | Output Penggera 3-Tahap ADAS `3.3V` *Active-High* (`gpiozero.Buzzer(26)`) |
| Pin 2 (`-`) | `GND` | **Pin 39** | `GND` | Rujukan Bumi `0V` |

> **Nota Keselamatan Elektrik:** Pin GPIO RP1 Raspberry Pi 5 beroperasi pada logik **3.3V** dan **TIDAK tahan 5V** (had maksimum `16 mA` per pin). Jika menggunakan buzzer `5V` atau arus melebihi `16 mA`, gunakan litar pemacu **transistor NPN (`2N2222` / `S8050`)** dengan perintang tapak **`1 kΩ`** daripada GPIO 26 (serta diod *flyback* `1N4148` bagi buzzer elektromagnet).

### 2. Modul Kamera IMX219 (`CAM`) → Port MIPI CSI-2
* Gunakan kabel reben **22-pin (0.5 mm) ke 15-pin (1.0 mm)** khas untuk Raspberry Pi 5.
* **Port Skematik:** `CAM/DISP0` (Pin 43 pada simbol `RPI1`). Kedua-dua soket `CAM/DISP0` (`dtoverlay=imx219,cam0`) dan `CAM/DISP1` (`dtoverlay=imx219,cam1`) disokong dalam `/boot/firmware/config.txt` mengikut laluan reben kotak pemasangan.
* **Sokongan Orientasi:** Jika pemasangan perkakasan memerlukan kamera diterbalikkan atau mengiring (`0°`, `90°`, `180°`, atau `270°`), tukar **Camera Rotation** secara langsung di **Settings → Appearance** (disimpan kekal dalam `settings.json`, lalai `180°`).

### 3. Kipas Penyejuk Aktif → Header `FAN` JST-SH 4-Pin
| Pin JST-SH | Warna Wayar | Fungsi |
| :---: | :--- | :--- |
| Pin 1 | Hitam | `GND` |
| Pin 2 | Merah | Bekalan `+5V` |
| Pin 3 | Kuning | `TACH` (Maklum Balas RPM) |
| Pin 4 | Biru | Kawalan Kelajuan `PWM` |

### 4. Kestabilan Bekalan Kuasa (`USB C Power` → `5V`)
* Beban serentak inferens MediaPipe + penstriman `1280×720` + radio Wi-Fi memerlukan bekalan **5V / 5A (27W)** yang stabil.
* Elakkan pengecas pantas telefon pintar proprietari (contohnya VOOC/SUPERVOOC) yang jatuh kepada `5V / 2A` dan menyebabkan *under-voltage throttling*.
* Semak status voltan bila-bila masa dengan `vcgencmd get_throttled` (sihat: `throttled=0x0`).
