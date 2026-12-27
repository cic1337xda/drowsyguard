# DrowsyGuard AI — Dokumentasi API REST & Penstriman

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](API_DOCUMENTATION.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](API_DOCUMENTATION_MY.md)**

---

## URL Asas & Pengepala Respons
* **Port Lalai:** `5000` (`http://pi.local:5000` atau `http://<IP_PI>:5000`, boleh ubah melalui `DROWSY_APP_PORT`)
* **Pengesahan:** Studio LAN / kabin tempatan (akses terus tanpa skrin log masuk).
* **Pengepala Piawai Setiap Respons:** `X-Request-ID`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
* **Zon Masa Piawai:** `Asia/Kuala_Lumpur` (GMT+8).

---

## 1. Titik Akhir Penstriman (*Streaming*)

### `GET /video_feed`
Menstrim video kamera MJPEG `1280×720` bersih (`multipart/x-mixed-replace; boundary=frame`) tanpa teks OpenCV, disegerakkan melalui `threading.Condition` supaya setiap frame hanya dikodkan sekali.

### `GET /api/stream`
*Server-Sent Events* (`text/event-stream`) yang menghantar paket JSON telemetri lengkap serta-merta selepas setiap frame MediaPipe diproses (~15–20 Hz).

---

## 2. Gambar Seketika Telemetri (*Snapshot*)

### `GET /api/telemetry`
Memulangkan objek JSON telemetri terkini termasuk `ear`, `mar`, `pitch`, `yaw`, `roll`, `perclos`, `droopy_pct`, `focus_score`, `focus_grade`, `interval` (rekod semasa + sejarah selang), `pi_temp_c`, `pi_fan_rpm`, serta koordinat ternormal `ar` untuk kanvas pelayar.

---

## 3. Konfigurasi & Kawalan Langsung

### `GET /api/config`
Memulangkan nilai *threshold* pengesanan dan status buzzer semasa.

### `POST /api/config`
Mengemas kini *threshold* atau tempoh tetingkap penilaian secara langsung tanpa memulakan semula Python.

| Parameter | Julat Sah | Lalai | Penerangan |
| :--- | :--- | :--- | :--- |
| `ear_threshold` | `0.12 – 0.35` | `0.22` | Ambang mata tertutup rapat |
| `eye_closed_seconds` | `0.4 – 5.0` | `1.5` | Tempoh mata tertutup sebelum amaran kritikal |
| `mar_threshold` | `0.25 – 0.85` | `0.42` | Ambang nisbah mulut menguap |
| `yawn_seconds` | `0.4 – 4.0` | `0.9` | Tempoh bukaan mulut menguap |
| `pitch_threshold` | `5.0 – 35.0` | `10.0` | Sudut kepala tunduk ke bawah (°) |
| `nod_seconds` | `0.4 – 4.0` | `1.1` | Tempoh kepala tunduk sebelum amaran |
| `focus_buzzer_threshold` | `25 – 80` | `55` | Ambang buzzer kombinasi keletihan Tahap 2 (`Focus < nilai`) |
| `interval_seconds` | `10 – 300` | `30` | Tetingkap penilaian berkala Skor Fokus (`15s/30s/60s`) |
| `camera_rotation` | `0 / 90 / 180 / 270` | `180` | Putaran orientasi kamera kekal (disimpan dalam `settings.json`) |
| `buzzer_enabled` | `true / false` | `true` | Aktifkan atau senyapkan buzzer fizikal GPIO 26 |

### `POST /api/calibrate`
Memulakan **kalibrasi garis dasar 3 saat** — mengambil median EAR mata celik dan sudut neutral kepala untuk mengunci `baseline_pitch` dan `ear_threshold = baseline_ear × 0.74`.

### `POST /api/buzzer/test`
Menghantar denyutan ujian `350 ms` ke buzzer piezo pada GPIO 26.

### `POST /api/session/reset`
Menetapkan semula pembilang sesi, memori PERCLOS/Kuyu, Skor Kualiti Fokus (`100.0`), dan sejarah penilaian berkala.

---

## 4. Semakan Kesihatan & Metadata Edge

### `GET /api/health`
Memulangkan status kesihatan servis, kesediaan kamera (`camera_ready`), `fps`, suhu Pi 5 (`pi_temp_c`), ketersediaan buzzer GPIO 26, dan cap masa Waktu Piawai Malaysia (`Asia/Kuala_Lumpur`, GMT+8).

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
Menyediakan polisi *crawler* (menyekat `/api/` & `/video_feed`) dan metadata servis *edge*. Laluan tidak wujud memulangkan `404.html` berjenama (atau JSON berstruktur dengan `request_id` bagi `/api/*`).
