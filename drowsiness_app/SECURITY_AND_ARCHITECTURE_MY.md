# DrowsyGuard AI — Keselamatan, Privasi & Seni Bina Sistem Edge

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](SECURITY_AND_ARCHITECTURE.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](SECURITY_AND_ARCHITECTURE_MY.md)**

---

## 1. Model Privasi *Edge* Tempatan (*Local-First*)

DrowsyGuard AI direka sebagai **nod penglihatan komputer *edge* 100% kendiri** dalam rangkaian tempatan (LAN) kenderaan:
* **Tiada Penghantaran Video ke Awan (*Zero Cloud Upload*):** Semua frame kamera `1280×720` dan pengekstrakan 478-titik wajah MediaPipe diproses sepenuhnya dalam RAM Raspberry Pi 5 tanpa dihantar ke pelayan luar.
* **Tiada Rakaman Video ke Storan:** Frame kamera dikodkan secara sementara dalam memori sebagai penimbal MJPEG dan tidak pernah ditulis ke kad microSD.
* **Akses Terus Kabin (*Zero-Login*):** Direka untuk operasi kokpit satu kenderaan supaya paparan AR sentiasa sedia tanpa gangguan skrin log masuk.

---

## 2. Seni Bina Konkurensi & Saluran Paip Latensi Rendah

Untuk mengekalkan penstriman `1280×720` yang lancar serentak dengan inferens MediaPipe `15–20 Hz`:

```text
Picamera2 (1280x720 RGB888)
   ├──► Penimbal JPEG Dikongsi (frame_cond) ──► Pelbagai Klien MJPEG (/video_feed)
   └──► Salinan 640x360 ──► MediaPipe FaceLandmarker ──► Enjin Fatigue-Debt & ADAS 3-Tahap
                                                           ├──► Buzzer GPIO 26 (lgpio)
                                                           └──► Telemetri Dikongsi (telemetry_cond)
                                                                   └──► Klien SSE (/api/stream)
```

* **Pengekodan Sekali Sahaja (*Encode-Once Broadcast*):** Setiap frame kamera dikodkan kepada JPEG sekali dalam benang latar dan disiarkan kepada semua klien `/video_feed` melalui `threading.Condition` (`frame_cond`).
* **Penghantaran Telemetri Disegerakkan:** Setiap kitaran biometrik mengemas kini `latest_telemetry` dan menghantar paket SSE ke semua pelayar melalui `telemetry_cond`.
* **Kunci Berasingan (*Fine-Grained Locks*):** Kunci bebas (`config_lock`, `cal_lock`, `session_lock`, `interval_lock`, `focus_state_lock`) memastikan perubahan tetapan pengguna tidak menyekat gelung inferens kamera.

---

## 3. Pengukuhan Keselamatan HTTP & Kebolehcerapan

Kedua-dua servis Flask (`drowsyguard-app` pada `:5000` dan `drowsyguard-wifi` pada `:80`) menguatkuasakan pengepala keselamatan HTTP dan penjejakan permintaan pada setiap respons:

| Pengepala / Mekanisme | Nilai / Pelaksanaan | Tujuan |
| :--- | :--- | :--- |
| **`X-Frame-Options`** | `DENY` | Mencegah serangan *clickjacking* dan pembenaman `iframe` tidak sah |
| **`X-Content-Type-Options`** | `nosniff` | Menghalang pelayar meneka jenis MIME bagi aset statik & JSON |
| **`Referrer-Policy`** | `strict-origin-when-cross-origin` | Mengehadkan kebocoran maklumat *referrer* |
| **`X-Request-ID`** | Diteruskan atau UUID 12-heks | Korelasi permintaan hujung-ke-hujung bagi semakan ralat & log |
| **Pengapitan Input Ketat** | Pengesahan jenis & julat di pelayan | Semua nilai `/api/config` dan putaran kamera (`0/90/180/270`) disahkan sebelum disimpan ke `settings.json` |
| **Pengesahan Input Portal Wi-Fi** | SSID `1–32` aksara, WPA PSK `8–63` aksara, senarai argumen (tanpa `shell=True`) | Menghapuskan risiko suntikan *shell* semasa memanggil `nmcli` melalui `subprocess.run([...])` |
| **Halaman Ralat Tersuai** | `404.html` berjenama (HTML) & objek JSON (`/api/*`) | Mengelakkan paparan *stack trace* pelayan |
| **Kawalan Indeks** | `/robots.txt` & `/llms.txt` | Menghalang pengindeksan laluan `/api/` dan `/video_feed` |

---

## 4. Zon Masa Serantau & Pemantauan Kesihatan

* **Waktu Piawai Malaysia (`Asia/Kuala_Lumpur`, GMT+8):** Ditetapkan melalui `Environment=TZ=Asia/Kuala_Lumpur` dalam kedua-dua unit `systemd` serta cap masa ISO-8601 `UTC+8` pada `GET /api/health`.
* **Semakan Kesihatan Servis (*Healthchecks*):**
  * Studio AR (`:5000`): `GET /api/health` memulangkan `camera_ready`, `fps` semasa, `pi_temp_c`, `buzzer_available`, dan cap masa GMT+8.
  * Watchdog Wi-Fi (`:80`): `GET /api/health` memulangkan `mode` aktif (`CONNECTED` / `AP_MODE` / `CHECKING`), SSID/IP AP, dan cap masa GMT+8.
* **Pemisahan Keistimewaan (*Privilege Separation*):** `drowsyguard-app.service` berjalan tanpa kuasa root sebagai pengguna `pi`, manakala `drowsyguard-wifi.service` diasingkan bagi mengurus profil `NetworkManager` pada `wlan0` dan Port `80`.
