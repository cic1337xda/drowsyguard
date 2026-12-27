# DrowsyGuard Node — Hardware Subsystem (`hardware/`)

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](README.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](README_MY.md)**

---

## Hardware Architecture Block Diagram

```text
+------------------------------------------------------------------------------+
|                        DROWSYGUARD NODE (REV 1.0)                            |
|                                                                              |
|  [USB-C 5V / 5A PD] ──► Pin 41 (5V) ──► [RPI1: Raspberry Pi 5]               |
|                                            ├── CAM/DISP (22-pin FPC)         |
|                                            │     └──► [CAM: IMX219 8MP CSI]  |
|                                            ├── Pin 37 (GPIO26 / Net D26)     |
|                                            │     └──► [BZ1: Active Buzzer +] |
|                                            ├── Pin 39 (GND)                  |
|                                            │     └──► [BZ1: Active Buzzer -] |
|                                            └── JST-SH FAN (4-pin PWM)        |
|                                                  └──► [Active Cooler Fan]    |
+------------------------------------------------------------------------------+
```

---

## Overview

The `hardware/` directory documents the physical electronics, EasyEDA circuit schematic (`DROWSYGUARD NODE`, Rev 1.0), bill of materials, GPIO current-safety guidelines, camera FPC orientation, and power-integrity requirements for the standalone Raspberry Pi 5 edge node.

* 📄 **EasyEDA Schematic Preview (PNG):** [`../Schematic_drowsyguard_2026-12-27.png`](../Schematic_drowsyguard_2026-12-27.png)
* 📄 **Printable Vector Schematic (PDF):** [`../Schematic_drowsyguard_2026-12-27.pdf`](../Schematic_drowsyguard_2026-12-27.pdf)
* 🔌 **Detailed Pinout, Wiring & BOM:** [`PINOUT_AND_WIRING.md`](PINOUT_AND_WIRING.md)

---

## Quick Hardware Summary

| Subsystem | Designator | Interface | Key Requirement |
| :--- | :---: | :--- | :--- |
| **Compute Node** | `RPI1` | Raspberry Pi 5 (4GB / 8GB) | Debian Bookworm / Trixie 64-bit with PiSP ISP |
| **Vision Sensor** | `CAM` | 22-pin MIPI CSI-2 (`CAM/DISP0` or `CAM/DISP1`) | IMX219 8MP module; orientation configurable (`0°/90°/180°/270°`) in Studio |
| **Audible Alarm** | `BZ1` | Pin 37 (`GPIO 26`, net `D26`) & Pin 39 (`GND`) | `3.3V` active piezo buzzer (`≤16 mA` direct, or NPN driver for `5V`) |
| **Thermal Control** | `FAN` | 4-pin JST-SH PWM Header | Pi 5 Active Cooler with kernel thermal curve (`35°C → 68°C`) |
| **Power Supply** | `USB-C` | Pin 41 (`5V` Input) | Dedicated `5V / 5A` USB-C PD (`27W`) — verify `throttled=0x0` |
