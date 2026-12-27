# DrowsyGuard AI — Security, Privacy & Edge System Architecture

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](SECURITY_AND_ARCHITECTURE.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](SECURITY_AND_ARCHITECTURE_MY.md)**

---

## 1. Local-First Edge Privacy Model

DrowsyGuard AI is architected as a **100% on-device edge computer vision node** inside the vehicle LAN:
* **Zero Cloud Video Transmission:** All `1280×720` camera frames and MediaPipe 478-point facial landmark extractions stay strictly inside the Raspberry Pi 5 RAM. No frames, biometrics, or driver identifiers are uploaded to external cloud servers.
* **No Video Disk Persistence:** Camera frames are encoded in memory directly into transient MJPEG byte buffers and never written to the microSD card.
* **Direct Zero-Login Cabin Access:** Designed for single-vehicle cockpit operation without interrupting driving with authentication gates.

---

## 2. Concurrency & Low-Latency Pipeline Architecture

To sustain smooth `1280×720` streaming alongside `15–20 Hz` MediaPipe inference without frame tearing or lock contention:

```text
Picamera2 (1280x720 RGB888)
   ├──► Shared JPEG Buffer (protected by frame_cond) ──► Multiple MJPEG Clients (/video_feed)
   └──► 640x360 Downscale ──► MediaPipe FaceLandmarker ──► Fatigue-Debt & 3-Tier ADAS Engine
                                                              ├──► GPIO 26 Buzzer (lgpio)
                                                              └──► Shared Telemetry Dict (telemetry_cond)
                                                                      └──► SSE Clients (/api/stream)
```

* **Encode-Once Broadcast:** Each camera frame is JPEG-encoded once inside the background worker thread and broadcast to all connected `/video_feed` clients via `threading.Condition` (`frame_cond`).
* **Synchronized Telemetry Dispatch:** Each processed biometric frame updates `latest_telemetry` and wakes all `/api/stream` SSE subscribers via `telemetry_cond`.
* **Isolated State Locks:** Separate fine-grained locks (`config_lock`, `cal_lock`, `session_lock`, `interval_lock`, `focus_state_lock`) prevent UI configuration updates or resets from blocking the vision loop.

---

## 3. HTTP Security Hardening & Observability

Both Flask services (`drowsyguard-app` on `:5000` and `drowsyguard-wifi` on `:80`) enforce baseline HTTP defensive headers and request traceability on every response:

| Header / Mechanism | Value / Implementation | Purpose |
| :--- | :--- | :--- |
| **`X-Frame-Options`** | `DENY` | Prevents clickjacking and unauthorized iframe embedding |
| **`X-Content-Type-Options`** | `nosniff` | Disables MIME-type sniffing across static and JSON endpoints |
| **`Referrer-Policy`** | `strict-origin-when-cross-origin` | Restricts referrer leakage on cross-origin navigations |
| **`X-Request-ID`** | Propagated or 12-hex UUID | End-to-end request correlation for debugging & error responses |
| **Strict Input Clamping** | Server-side type casting & numeric bounds | All `/api/config` thresholds, intervals, and rotations (`0/90/180/270`) are validated and clamped before persisting to `settings.json` |
| **Captive Portal Input Validation** | SSID `1–32` chars, WPA PSK `8–63` chars, argument lists (no `shell=True`) | Eliminates shell injection risks when invoking `nmcli` via `subprocess.run([...])` |
| **Custom Error Pages** | Branded `404.html` (HTML) & JSON error envelopes (`/api/*`) | Prevents framework stack traces or server internals from leaking |
| **Crawler & Edge Discovery** | `/robots.txt` & `/llms.txt` | Blocks indexing of `/api/` and `/video_feed` streams |

---

## 4. Regional Timezone & Health Monitoring

* **Malaysia Standard Time (`Asia/Kuala_Lumpur`, GMT+8):** Configured via `Environment=TZ=Asia/Kuala_Lumpur` in both `systemd` units and explicit `UTC+8` ISO-8601 timestamps on `GET /api/health`.
* **Service Healthchecks:**
  * AR Studio (`:5000`): `GET /api/health` reports `camera_ready`, live `fps`, `pi_temp_c`, `buzzer_available`, and GMT+8 timestamp.
  * Wi-Fi Watchdog (`:80`): `GET /api/health` reports active `mode` (`CONNECTED` / `AP_MODE` / `CHECKING`), AP SSID/IP, and GMT+8 timestamp.
* **Privilege Separation:** `drowsyguard-app.service` runs unprivileged as user `pi` (accessing camera and GPIO groups only), while `drowsyguard-wifi.service` runs isolated with `NetworkManager` permissions to manage `wlan0` profiles and Port `80` captive fallback.
