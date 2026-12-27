# Hardware Pinout, Wiring & Bill of Materials (`hardware/`)

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](PINOUT_AND_WIRING.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](PINOUT_AND_WIRING_MY.md)**

---

## EasyEDA Circuit Schematic (`DROWSYGUARD NODE` — Rev 1.0)

<p align="center">
  <img src="../Schematic_drowsyguard_2026-12-27.png" width="840" alt="DrowsyGuard Node EasyEDA Hardware Wiring Schematic" />
</p>

* 📄 **Printable Vector PDF:** [`../Schematic_drowsyguard_2026-12-27.pdf`](../Schematic_drowsyguard_2026-12-27.pdf)
* 📄 **Hardware Subsystem Overview:** [`README.md`](README.md)

---

## Bill of Materials (BOM)

| Qty | Designator | Component | Specification / Notes |
| :---: | :---: | :--- | :--- |
| 1 | `RPI1` | **Raspberry Pi 5** | 4GB or 8GB RAM, Debian 12/13 (64-bit) |
| 1 | `CAM` | **IMX219 8MP Camera Module** | With 22-pin (0.5 mm) to 15-pin (1.0 mm) Raspberry Pi 5 CSI FPC cable |
| 1 | `BZ1` | **3.3V Active Piezo Buzzer** | Low-current (`≤16 mA`) active buzzer (or 5V buzzer + NPN 2N2222 + 1 kΩ resistor) |
| 1 | `FAN` | **Pi 5 Active Cooler** | Aluminum heatsink + 4-pin JST-SH PWM blower fan |
| 1 | `PWR` | **5V / 5A USB-C PD Power Supply** | Official 27W PSU or regulated 12V→5V 5A automotive buck converter |
| 1 | — | **microSD Card** | 32GB+ Class 10 / A2 |

---

## Detailed Wiring Connections

### 1. Active Piezo Buzzer (`BZ1`) → 40-Pin GPIO Header (`RPI1`)
| `BZ1` Pin | Schematic Net | Pi 5 Physical Pin | BCM GPIO | Signal |
| :---: | :---: | :--- | :--- | :--- |
| Pin 1 (`+`) | `D26` | **Pin 37** | `GPIO 26` | `3.3V` Active-High 3-Tier ADAS Alarm (`gpiozero.Buzzer(26)`) |
| Pin 2 (`-`) | `GND` | **Pin 39** | `GND` | `0V` Ground Reference |

> **Electrical Safety Note:** Raspberry Pi 5 RP1 GPIO pins operate at **3.3V** and are **NOT 5V tolerant** (maximum `16 mA` per pin). If your buzzer draws more than `16 mA` or requires `5V`, drive it through an **NPN transistor (`2N2222` / `S8050`)** with a **`1 kΩ` base resistor** from GPIO 26 and a flyback diode (`1N4148`) if using an electromagnetic buzzer.

### 2. IMX219 Camera Module (`CAM`) → MIPI CSI-2 Port
* Use a **Raspberry Pi 5 22-pin (0.5 mm) to 15-pin (1.0 mm) CSI FPC ribbon cable** (not a Pi 4 15-pin cable at the Pi end).
* **Schematic Port:** `CAM/DISP0` (Pin 43 on `RPI1` symbol). Either `CAM/DISP0` (`dtoverlay=imx219,cam0`) or `CAM/DISP1` (`dtoverlay=imx219,cam1`) is supported in `/boot/firmware/config.txt` depending on enclosure ribbon routing.
* **Orientation Support:** If mechanical mounting requires an inverted or sideways camera ribbon (`0°`, `90°`, `180°`, or `270°`), set **Camera Rotation** live inside **Settings → Appearance** (persisted across reboots in `settings.json`, default `180°`).

### 3. Active Cooler Fan → 4-Pin JST-SH `FAN` Header
| JST-SH Pin | Wire Color | Function |
| :---: | :--- | :--- |
| Pin 1 | Black | `GND` |
| Pin 2 | Red | `+5V` Power |
| Pin 3 | Yellow | `TACH` (RPM Feedback) |
| Pin 4 | Blue | `PWM` Speed Control |

### 4. Power Supply Integrity (`USB C Power` → `5V`)
* Continuous MediaPipe vision + `1280×720` MJPEG streaming + Wi-Fi radio draw significant transient current.
* Always use a regulated **5V / 5A USB-C PD (`27W`)** supply — avoid proprietary phone fast chargers (e.g., VOOC/SUPERVOOC) that fall back to `5V / 2A` and trigger under-voltage throttling.
* Verify power health anytime with `vcgencmd get_throttled` (healthy output: `throttled=0x0`).
