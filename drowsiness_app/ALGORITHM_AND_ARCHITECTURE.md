# DrowsyGuard AI — Computer Vision Algorithms & Fatigue-Debt Architecture

## 📑 Language Options / Pilihan Bahasa
* 🇬🇧 **[English Documentation (Current)](ALGORITHM_AND_ARCHITECTURE.md)**
* 🇲🇾 **[Dokumentasi Bahasa Melayu](ALGORITHM_AND_ARCHITECTURE_MY.md)**

---

## 1. Dual-Resolution Edge Inference Pipeline

To balance full-screen visual fidelity with low-latency edge AI on the Raspberry Pi 5:
1. `Picamera2` captures `1280×720` `RGB888` frames directly through the PiSP ISP pipeline.
2. A lightweight `640×360` copy is converted to `SRGB` for **MediaPipe Face Landmarker (478 landmarks)**, sustaining **15–20 FPS** CPU inference via the XNNPACK delegate.
3. Because MediaPipe outputs normalized coordinates `(x, y) ∈ [0, 1]`, the browser AR `<canvas>` maps those coordinates onto the full `1280×720` video using an exact `object-fit: cover` transform and exponential smoothing (`α = 0.42`) at **60 FPS**.

---

## 2. Facial Biometric Formulations

### A. Eye Aspect Ratio (EAR) & Blink / PERCLOS Tracking
Using 6 canonical MediaPipe landmarks per eye (`LEFT_EYE_IDX = [33, 160, 158, 133, 153, 144]`, `RIGHT_EYE_IDX = [362, 385, 387, 263, 373, 380]`):

$$\text{EAR} = \frac{\|p_2 - p_6\| + \|p_3 - p_5\|}{2 \cdot \|p_1 - p_4\|}$$

* **Bilateral Average:** $\text{EAR}_{\text{avg}} = \frac{\text{EAR}_L + \text{EAR}_R}{2}$
* **Prolonged Eye Closure Alert:** $\text{EAR}_{\text{avg}} < 0.22$ continuously for $\ge 1.5\text{ s}$.
* **Sluggish Blink Penalty:** Blinks lasting `0.45s – 1.5s` register as heavy/sluggish blinks.
* **PERCLOS (60s Rolling Window):** Percentage of monitored frames in the trailing 60 seconds with $\text{EAR} < \text{ear\_threshold}$.

### B. Sub-Threshold Droopy Eyes ("Mata Kuyu") Detection
Drivers frequently exhibit heavy, half-closed eyelids long before total eye closure. DrowsyGuard models an adaptive **Droopy Eye Band**:
* Collects upright open-eye EAR samples (`0.26 ≤ EAR ≤ 0.36`, `|Pitch| < 10°`) to establish an adaptive 75th-percentile open-eye baseline `effective_base_ear` (or uses the calibrated baseline).
* Computes `droopy_thresh = clamp(effective_base_ear × 0.86, ear_threshold + 0.032, 0.285)`.
* Any frame with `ear_threshold ≤ EAR < droopy_thresh` increments **Droopy %**, turns AR eye contours **Amber**, and drains Focus Quality smoothly after `1.2s` of continuous droop.

### C. Mouth Aspect Ratio (MAR) — Yawn Detection
Using 8 lip landmarks (`MOUTH_IDX = [61, 291, 13, 14, 81, 178, 311, 402]`):

$$\text{MAR} = \frac{\|p_{\text{top,mid}} - p_{\text{bot,mid}}\| + \|p_{\text{top,L}} - p_{\text{bot,L}}\| + \|p_{\text{top,R}} - p_{\text{bot,R}}\|}{3 \cdot \|p_{\text{left}} - p_{\text{right}}\|}$$

* **Yawn Trigger:** $\text{MAR} > 0.42$ continuously for $\ge 0.9\text{ s}$.

### D. 3D Head Pose Estimation (`cv2.solvePnP`)
Six anatomical anchor points (`POSE_IDX = [1, 152, 33, 263, 61, 291]`: nose tip, chin, eye corners, mouth corners) are fitted against a generic 3D craniofacial model using `cv2.solvePnP` + `cv2.decomposeProjectionMatrix`:
* Euler angles `(Pitch, Yaw, Roll)` are normalized to `[-90°, +90°]`.
* Relative pitch $\Delta\text{Pitch} = \text{Pitch}_{\text{raw}} - \text{Pitch}_{\text{baseline}}$ triggers **HEAD NODDING** when $\Delta\text{Pitch} > 10.0^\circ$ for $\ge 0.9\text{ s}$.
* `cv2.projectPoints` projects 3D `(X, Y, Z)` axes from the nose tip onto the AR HUD.

---

## 3. Continuous Physiological Fatigue-Debt Model (`Focus Score 100 → 0`)

Rather than snapping back to `100` immediately after an alert stops, `focus_quality ∈ [0, 100]` evolves continuously every frame step $\Delta t$:

| Physiological Cue | Immediate Event Penalty | Continuous Drain Rate |
| :--- | :--- | :--- |
| **Isolated Yawn (1st in 3 min)** | `-6.0 pts` | `-1.2 pts/s` while `yawn_sec > 0.6s` |
| **Repeated Yawns (2nd / 3rd+ in 3 min)** | `-9.0 / -12.0 pts` | Progressive compounding |
| **Droopy Eyes ("Mata Kuyu")** | — | `-(1.6 + 2.8 × depth) pts/s` after `1.2s` |
| **Prolonged Eye Closure / Microsleep** | `-12.0` to `-22.0 pts` | `-8.5 pts/s` while closed `> 0.35s` |
| **Downward Head Slump / Nod** | `-12.0` to `-22.0 pts` | `-1.8 pts/s` slump · `-5.5 pts/s` nod |
| **Sustained PERCLOS > 15% / Droopy > 35%** | — | Up to `-2.5 pts/s` drag |

### Gradual Recovery Rule
Focus Quality recovers **only** when the driver is genuinely alert (eyes open above `droopy_thresh`, upright head, no yawning) for at least **`3.0 seconds`** since the last cue:

$$\text{Recovery Rate} = \max\left(0.28,\ \frac{1.15}{1 + 0.25 N_{\text{yawn}} + 0.45 N_{\text{nod}} + 0.55 N_{\text{eye}}}\right)\ \text{pts/s}$$

where $N_{\text{yawn}}, N_{\text{nod}}, N_{\text{eye}}$ are event counts over the rolling **180-second (3-minute)** memory window.

### Grading Scale & Periodic Evaluation (`15s / 30s / 60s`)
* **`80 – 100`**: `OPTIMAL` (Emerald)
* **`60 – 79`**: `MILD FATIGUE` (Cobalt)
* **`40 – 59`**: `DROWSY RISK` (Amber)
* **`0 – 39`**: `CRITICAL` (Red)

Each completed interval snapshots the mean Focus Quality, Avg Eye Open %, Avg EAR, Droopy %, PERCLOS %, and event counts without resetting the live physiological score.

---

## 4. 3-Tier Automotive ADAS Buzzer Escalation (GPIO 26 + Web Audio)

To eliminate alarm fatigue from isolated yawns while maintaining zero-latency microsleep intervention:

| Tier | Trigger Condition | GPIO 26 Buzzer & Web Audio Behavior |
| :---: | :--- | :--- |
| **Tier 1 (`VISUAL`)** | Single isolated yawn (`Focus ≥ 55`) or early droopy eyes (`≥ 3s`) | **Silent buzzer** — visual HUD cue only + drains Focus Quality score |
| **Tier 2 (`FATIGUE`)** | Combined fatigue (`Focus < 55`, hysteresis clear at `≥ 61`) from repeated yawns + droopy eyes + head slumps | **Intermittent double-beep pulse** (`2 × 160 ms` every `4.0 s`) + gentle sine chime |
| **Tier 3 (`CRITICAL`)** | Acute microsleep: prolonged eye closure (`≥ 1.5s`) OR sustained head nod (`≥ 1.1s`) | **Immediate continuous urgent buzzer** + rapid square-wave alarm |
