# DrowsyGuard AI — REST & Streaming API Documentation

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](API_DOCUMENTATION.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](API_DOCUMENTATION_MY.md)**

---

## Base URL & Response Headers
* **Default Port:** `5000` (`http://pi.local:5000` or `http://<PI_IP>:5000`, override via `DROWSY_APP_PORT`)
* **Authentication:** Local vehicle / edge LAN studio (direct zero-login access).
* **Standard Headers on Every Response:** `X-Request-ID`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
* **Timezone Standard:** `Asia/Kuala_Lumpur` (GMT+8).

---

## 1. Streaming Endpoints

### `GET /video_feed`
Streams a clean `1280×720` MJPEG camera feed (`multipart/x-mixed-replace; boundary=frame`) without OpenCV text overlays, synchronized via a condition variable so frames are encoded once per camera capture.

### `GET /api/stream`
Server-Sent Events (`text/event-stream`) pushing the complete JSON telemetry envelope after every processed MediaPipe frame (~15–20 Hz).

---

## 2. Telemetry Snapshot

### `GET /api/telemetry`
Returns the latest telemetry JSON snapshot immediately.

#### Response Example (`200 OK`)
```json
{
  "ts": 1797751623.51,
  "fps": 19.8,
  "face_detected": true,
  "state": "ALERT",
  "alert_level": "normal",
  "alerts": [],
  "alert_message": "Driver attentive — eyes open & head aligned.",
  "ear": 0.312,
  "left_ear": 0.308,
  "right_ear": 0.316,
  "mar": 0.124,
  "pitch": -1.2,
  "raw_pitch": -1.2,
  "yaw": 2.4,
  "roll": -1.8,
  "perclos": 1.4,
  "droopy_pct": 3.2,
  "droopy_sec": 0.0,
  "droopy_threshold": 0.258,
  "eyes_droopy": false,
  "eye_closed_sec": 0.0,
  "eye_progress": 0.0,
  "yawn_sec": 0.0,
  "yawn_progress": 0.0,
  "nod_sec": 0.0,
  "nod_progress": 0.0,
  "alertness_score": 98,
  "focus_score": 96,
  "focus_grade": "OPTIMAL",
  "interval": {
    "window_sec": 30,
    "elapsed_sec": 12.4,
    "remaining_sec": 17.6,
    "progress": 0.413,
    "live_score": 97,
    "grade": "OPTIMAL",
    "perclos": 1.1,
    "droopy_pct": 2.5,
    "avg_ear": 0.309,
    "avg_eye_open_pct": 99,
    "eye_events": 0,
    "yawn_events": 0,
    "nod_events": 0,
    "eval_seq": 2,
    "last_record": null,
    "history": []
  },
  "buzzer_available": true,
  "buzzer_enabled": true,
  "buzzer_active": false,
  "buzzer_tier": 0,
  "buzzer_mode": "IDLE",
  "pi_temp_c": 41.4,
  "pi_fan_rpm": 4550,
  "calibrating": false,
  "calibration_progress": 0.0,
  "session": {
    "blink_count": 14,
    "yawn_count": 0,
    "nod_count": 0,
    "drowsy_alert_count": 0,
    "alert_frames": 620,
    "warning_frames": 10,
    "drowsy_frames": 0,
    "duration_sec": 45
  },
  "frame_size": { "width": 1280, "height": 720 },
  "ar": {
    "bbox": [0.35, 0.21, 0.64, 0.77],
    "oval": [[0.5, 0.22]],
    "left_eye": [[0.42, 0.41]],
    "right_eye": [[0.58, 0.41]],
    "left_iris": [0.44, 0.41],
    "right_iris": [0.56, 0.41],
    "axes": { "origin": [0.5, 0.48], "x": [0.58, 0.48], "y": [0.5, 0.36], "z": [0.51, 0.50] }
  }
}
```

---

## 3. Configuration & Controls

### `GET /api/config`
Returns the active detection thresholds and hardware switches.

### `POST /api/config`
Updates thresholds or interval window live without restarting Python.

#### Request Body (all fields optional)
```json
{
  "ear_threshold": 0.22,
  "eye_closed_seconds": 1.5,
  "mar_threshold": 0.42,
  "yawn_seconds": 0.9,
  "pitch_threshold": 10.0,
  "nod_seconds": 1.1,
  "focus_buzzer_threshold": 55,
  "interval_seconds": 30,
  "camera_rotation": 180,
  "buzzer_enabled": true
}
```

| Parameter | Valid Range | Default | Description |
| :--- | :--- | :--- | :--- |
| `ear_threshold` | `0.12 – 0.35` | `0.22` | Hard eye-closure threshold |
| `eye_closed_seconds` | `0.4 – 5.0` | `1.5` | Seconds closed before critical alert |
| `mar_threshold` | `0.25 – 0.85` | `0.42` | Mouth Aspect Ratio yawn trigger |
| `yawn_seconds` | `0.4 – 4.0` | `0.9` | Yawn hold duration |
| `pitch_threshold` | `5.0 – 35.0` | `10.0` | Downward head-nod angle (°) |
| `nod_seconds` | `0.4 – 4.0` | `1.1` | Head-nod hold duration |
| `focus_buzzer_threshold` | `25 – 80` | `55` | Tier-2 cumulative fatigue buzzer threshold (`Focus < value`) |
| `interval_seconds` | `10 – 300` | `30` | Periodic Focus Quality evaluation window |
| `camera_rotation` | `0 / 90 / 180 / 270` | `180` | Persistent camera orientation rotation (saved to `settings.json`) |
| `buzzer_enabled` | `true / false` | `true` | Arm or mute physical GPIO 26 buzzer |

### `POST /api/calibrate`
Starts a **3-second baseline calibration**. Samples open-eye median EAR and neutral head Pitch, automatically locking `baseline_pitch` and personalized `ear_threshold = baseline_ear × 0.74`.

### `POST /api/buzzer/test`
Sends a `350 ms` confirmation pulse to the GPIO 26 piezo buzzer.
```json
{ "ok": true, "available": true }
```

### `POST /api/session/reset`
Resets trip counters, rolling PERCLOS/Droopy memory, Focus Quality score (`100.0`), and periodic evaluation history.

---

## 4. Healthcheck & Edge Metadata

### `GET /api/health`
Returns service readiness, camera lock status, live FPS, Pi 5 temperature, GPIO 26 availability, and Malaysia Standard Time (`Asia/Kuala_Lumpur`, GMT+8) timestamp.

#### Response Example (`200 OK`)
```json
{
  "status": "healthy",
  "service": "drowsyguard-app",
  "timestamp": "2026-12-27T13:20:00+08:00",
  "timezone": "Asia/Kuala_Lumpur",
  "camera_ready": true,
  "fps": 19.6,
  "pi_temp_c": 42.1,
  "buzzer_available": true
}
```

### `GET /robots.txt` & `GET /llms.txt`
Serves crawler disallow rules for `/api/` and `/video_feed`, plus machine-readable edge service metadata. Unknown routes return branded `404.html` (or structured JSON with `request_id` for `/api/*`).
