# DrowsyGuard Node — Subsistem Perkakasan (`hardware/`)

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](README_MY.md)**

---

## Gambar Rajah Blok Seni Bina Perkakasan

```text
+------------------------------------------------------------------------------+
|                        DROWSYGUARD NODE (REV 1.0)                            |
|                                                                              |
|  [USB-C 5V / 5A PD] ──► Pin 41 (5V) ──► [RPI1: Raspberry Pi 5]               |
|                                            ├── CAM/DISP (FPC 22-pin)         |
|                                            │     └──► [CAM: IMX219 8MP CSI]  |
|                                            ├── Pin 37 (GPIO26 / Net D26)     |
|                                            │     └──► [BZ1: Buzzer Aktif +]  |
|                                            ├── Pin 39 (GND)                  |
|                                            │     └──► [BZ1: Buzzer Aktif -]  |
|                                            └── JST-SH FAN (PWM 4-pin)        |
|                                                  └──► [Kipas Penyejuk Aktif] |
+------------------------------------------------------------------------------+
```

---

## Gambaran Keseluruhan

Direktori `hardware/` mendokumentasikan elektronik fizikal, skematik litar EasyEDA (`DROWSYGUARD NODE`, Rev 1.0), senarai bahan (BOM), keselamatan arus GPIO, orientasi kabel reben kamera FPC, serta keperluan kestabilan bekalan kuasa bagi nod *edge* Raspberry Pi 5.

* 📄 **Pratonton Skematik EasyEDA (PNG):** [`../Schematic_drowsyguard_2026-12-27.png`](../Schematic_drowsyguard_2026-12-27.png)
* 📄 **Skematik Vektor Boleh Cetak (PDF):** [`../Schematic_drowsyguard_2026-12-27.pdf`](../Schematic_drowsyguard_2026-12-27.pdf)
* 🔌 **Pinout Terperinci, Pendawaian & BOM:** [`PINOUT_AND_WIRING_MY.md`](PINOUT_AND_WIRING_MY.md)

---

## Ringkasan Perkakasan

| Subsistem | Rujukan | Antara Muka | Keperluan Utama |
| :--- | :---: | :--- | :--- |
| **Nod Pengkomputeran** | `RPI1` | Raspberry Pi 5 (4GB / 8GB) | Debian Bookworm / Trixie 64-bit bersama PiSP ISP |
| **Penderia Penglihatan** | `CAM` | MIPI CSI-2 22-pin (`CAM/DISP0` / `CAM/DISP1`) | Modul kamera IMX219 8MP; putaran boleh laras (`0°/90°/180°/270°`) di Studio |
| **Penggera Boleh Dengar** | `BZ1` | Pin 37 (`GPIO 26`, net `D26`) & Pin 39 (`GND`) | Buzzer piezo aktif `3.3V` (`≤16 mA` terus, atau pemacu NPN bagi `5V`) |
| **Kawalan Terma** | `FAN` | Header PWM JST-SH 4-pin | Penyejuk Aktif Pi 5 dengan lengkung terma kernel (`35°C → 68°C`) |
| **Bekalan Kuasa** | `USB-C` | Pin 41 (Input `5V`) | Bekalan `5V / 5A` USB-C PD (`27W`) — sahkan `throttled=0x0` |
