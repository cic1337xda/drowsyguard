# DrowsyGuard AI — Algoritma Penglihatan Komputer & Model Keletihan

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation](ALGORITHM_AND_ARCHITECTURE.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu (Semasa)](ALGORITHM_AND_ARCHITECTURE_MY.md)**

---

## 1. Saluran Inferens Dwi-Resolusi pada Edge

Untuk mengekalkan visual skrin penuh yang tajam sambil memastikan pemprosesan AI pantas pada Raspberry Pi 5:
1. `Picamera2` merakam video `1280×720` `RGB888` terus melalui pemproses PiSP ISP.
2. Salinan ringan `640×360` ditukar ke `SRGB` untuk **MediaPipe Face Landmarker (478 titik muka)**, mencapai **15–20 FPS** menggunakan pecutan CPU XNNPACK.
3. Koordinat ternormal `(x, y) ∈ [0, 1]` dipetakan secara tepat oleh kanvas AR pelayar menggunakan matematik `object-fit: cover` dan pelicinan eksponen (`α = 0.42`) pada **60 FPS**.

---

## 2. Formula Biometrik Wajah

### A. Eye Aspect Ratio (EAR), Kelipan & PERCLOS
Menggunakan 6 titik rujukan setiap mata (`LEFT_EYE_IDX = [33, 160, 158, 133, 153, 144]`, `RIGHT_EYE_IDX = [362, 385, 387, 263, 373, 380]`):

$$\text{EAR} = \frac{\|p_2 - p_6\| + \|p_3 - p_5\|}{2 \cdot \|p_1 - p_4\|}$$

* **Amaran Mata Tertutup:** $\text{EAR}_{\text{purata}} < 0.22$ berterusan $\ge 1.5\text{ saat}$.
* **Kelipan Berat (*Sluggish Blink*):** Kelipan `0.45s – 1.5s` menambah penalti keletihan ringan.
* **PERCLOS (60 Saat):** Peratusan frame dalam 60 saat terakhir yang berada di bawah ambang tutup mata.

### B. Pengesanan Mata Kuyu (*Sub-Threshold Droopy Eyes*)
Pemandu yang mengantuk lazimnya memaparkan kelopak mata berat sebelum mata tertutup sepenuhnya:
* Sistem mengumpul sampel mata celik normal (`0.26 ≤ EAR ≤ 0.36`, `|Pitch| < 10°`) untuk menentukan garis dasar persentil ke-75 (`effective_base_ear`).
* Ambang mata kuyu ditetapkan pada `droopy_thresh = clamp(effective_base_ear × 0.86, ear_threshold + 0.032, 0.285)`.
* Jika `ear_threshold ≤ EAR < droopy_thresh` berterusan melebihi `1.2s`, kontur mata AR bertukar **Kuning/Amber**, peratusan **Droopy %** meningkat, dan Skor Fokus menyusut secara beransur-ansur.

### C. Mouth Aspect Ratio (MAR) — Menguap
Menggunakan 8 titik bibir (`MOUTH_IDX = [61, 291, 13, 14, 81, 178, 311, 402]`):

$$\text{MAR} = \frac{\|p_{\text{atas,tgh}} - p_{\text{bwh,tgh}}\| + \|p_{\text{atas,L}} - p_{\text{bwh,L}}\| + \|p_{\text{atas,R}} - p_{\text{bwh,R}}\|}{3 \cdot \|p_{\text{kiri}} - p_{\text{kanan}}\|}$$

* **Cetus Menguap:** $\text{MAR} > 0.42$ berterusan $\ge 0.9\text{ saat}$.

### D. Anggaran Pose Kepala 3D (`cv2.solvePnP`)
Enam titik anatomi (`POSE_IDX = [1, 152, 33, 263, 61, 291]`) dipadankan dengan model muka 3D generik menggunakan `cv2.solvePnP` + `cv2.decomposeProjectionMatrix`:
* Sudut Euler `(Pitch, Yaw, Roll)` dinormalkan ke julat `[-90°, +90°]`.
* Pitch relatif $\Delta\text{Pitch} = \text{Pitch}_{\text{mentah}} - \text{Pitch}_{\text{asas}}$ mencetuskan **HEAD NODDING** apabila $\Delta\text{Pitch} > 10.0^\circ$ selama $\ge 0.9\text{ saat}$.

---

## 3. Model Fisiologi Kualiti Fokus Berterusan (*Fatigue-Debt `100 → 0`*)

Skor fokus tidak melompat balik ke `100` sejurus amaran berhenti, sebaliknya dikemas kini secara berterusan setiap langkah masa $\Delta t$:

| Petunjuk Fisiologi | Penalti Kejadian Serta-Merta | Kadar Susutan Berterusan |
| :--- | :--- | :--- |
| **Menguap Kali Pertama (dalam 3 min)** | `-6.0 mata` | `-1.2 mata/s` semasa `yawn_sec > 0.6s` |
| **Menguap Berulang (ke-2 / ke-3+)** | `-9.0 / -12.0 mata` | Keletihan terkumpul (*compounding*) |
| **Mata Kuyu (*Droopy Eyes*)** | — | `-(1.6 + 2.8 × kedalaman) mata/s` selepas `1.2s` |
| **Mata Tertutup Lama (*Microsleep*)** | `-12.0` hingga `-22.0 mata` | `-8.5 mata/s` semasa tertutup `> 0.35s` |
| **Kepala Tunduk / Terangguk** | `-12.0` hingga `-22.0 mata` | `-1.8 mata/s` tunduk separa · `-5.5 mata/s` angguk penuh |

### Pemulihan Beransur-Ansur (*Gradual Recovery*)
Skor hanya pulih apabila pemandu benar-benar celik (di atas `droopy_thresh`), kepala tegak, dan tidak menguap sekurang-kurangnya **`3.0 saat`** selepas petunjuk terakhir:

$$\text{Kadar Pemulihan} = \max\left(0.28,\ \frac{1.15}{1 + 0.25 N_{\text{yawn}} + 0.45 N_{\text{nod}} + 0.55 N_{\text{eye}}}\right)\ \text{mata/s}$$

### Skala Gred & Rekod Berkala (`15s / 30s / 60s`)
* **`80 – 100`**: `OPTIMAL` (Hijau)
* **`60 – 79`**: `MILD FATIGUE` (Biru)
* **`40 – 59`**: `DROWSY RISK` (Kuning/Oren)
* **`0 – 39`**: `CRITICAL` (Merah)

---

## 4. Penggera Buzzer Pintar 3-Tahap ADAS (GPIO 26 + Audio Pelayar)

Bagi mengelakkan gangguan *alarm fatigue* ketika pemandu menguap sekali, sambil mengekalkan keselamatan *microsleep* serta-merta:

| Tahap | Syarat Cetus | Kelakuan Buzzer GPIO 26 & Audio |
| :---: | :--- | :--- |
| **Tahap 1 (`VISUAL`)** | Menguap sekali (`Focus ≥ 55`) atau mata kuyu awal (`≥ 3s`) | **Buzzer senyap** — amaran visual di HUD AR sahaja + tolak skor Focus |
| **Tahap 2 (`FATIGUE`)** | Kombinasi keletihan (`Focus < 55`, pulih apabila `≥ 61`) hasil menguap berulang + mata kuyu + tunduk | **Denyutan sopan 2× pendek** (`2 × 160 ms` setiap `4.0 s`) + nada lembut |
| **Tahap 3 (`CRITICAL`)** | *Microsleep* kritikal: mata tertutup lama (`≥ 1.5s`) ATAU kepala tunduk lama (`≥ 1.1s`) | **Buzzer berterusan segera** + penggera pantas untuk kejutkan pemandu |
