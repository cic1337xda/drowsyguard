import glob
import json
import os
import threading
import time
import uuid
from collections import deque
from datetime import datetime, timedelta, timezone

import cv2
import mediapipe as mp
import numpy as np
from flask import Flask, Response, g, jsonify, request, send_from_directory
from mediapipe.tasks import python
from mediapipe.tasks.python import vision
from picamera2 import Picamera2

# ---------------------------------------------------------------------------
# Hardware Buzzer (GPIO 26 / Physical Pin 37 on Raspberry Pi 5)
# ---------------------------------------------------------------------------
try:
    from gpiozero import Buzzer

    BUZZER_PIN = 26
    buzzer = Buzzer(BUZZER_PIN)
    BUZZER_AVAILABLE = True
except Exception:
    BUZZER_PIN = 26
    buzzer = None
    BUZZER_AVAILABLE = False

# ---------------------------------------------------------------------------
# MediaPipe 478 Face Landmark Indices
# ---------------------------------------------------------------------------
LEFT_EYE_IDX = [33, 160, 158, 133, 153, 144]
RIGHT_EYE_IDX = [362, 385, 387, 263, 373, 380]
MOUTH_IDX = [61, 291, 13, 14, 81, 178, 311, 402]
POSE_IDX = [1, 152, 33, 263, 61, 291]  # Nose tip, chin, eye corners, mouth corners

# Rich AR overlay contour subsets (normalized coords sent to browser HUD)
LEFT_EYE_RING = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]
RIGHT_EYE_RING = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398]
MOUTH_OUTER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
MOUTH_INNER = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]
FACE_OVAL = [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
    397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
    172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
]
LEFT_BROW = [70, 63, 105, 66, 107]
RIGHT_BROW = [336, 296, 334, 293, 300]
NOSE_BRIDGE = [168, 6, 197, 195, 5, 4, 1]

MODEL_POINTS_3D = np.array(
    [
        (0.0, 0.0, 0.0),          # Nose tip
        (0.0, -330.0, -65.0),     # Chin
        (-225.0, 170.0, -135.0),  # Left eye left corner
        (225.0, 170.0, -135.0),   # Right eye right corner
        (-150.0, -150.0, -125.0), # Left mouth corner
        (150.0, -150.0, -125.0),  # Right mouth corner
    ],
    dtype=np.float64,
)

# ---------------------------------------------------------------------------
# Flask App & Shared State
# ---------------------------------------------------------------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")
SETTINGS_PATH = os.path.join(BASE_DIR, "settings.json")
APP_PORT = int(os.environ.get("DROWSY_APP_PORT", "5000"))
MY_TZ = timezone(timedelta(hours=8))

app = Flask(__name__, static_folder=STATIC_DIR, static_url_path="/static")


@app.before_request
def attach_request_id():
    g.request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:12]


@app.after_request
def attach_security_headers(response):
    response.headers.setdefault("X-Request-ID", getattr(g, "request_id", ""))
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response

config_lock = threading.Lock()
config_state = {
    "ear_threshold": 0.22,
    "eye_closed_seconds": 1.5,
    "mar_threshold": 0.42,
    "yawn_seconds": 0.9,
    "pitch_threshold": 10.0,
    "nod_seconds": 1.1,
    "focus_buzzer_threshold": 55,
    "interval_seconds": 30,
    "camera_rotation": 180,
    "buzzer_enabled": True,
    "baseline_ear": 0.30,
    "baseline_pitch": 0.0,
    "calibrated": False,
}


def load_persisted_config() -> None:
    try:
        if os.path.exists(SETTINGS_PATH):
            with open(SETTINGS_PATH, "r", encoding="utf-8") as f:
                saved = json.load(f)
            if isinstance(saved, dict):
                with config_lock:
                    for k in config_state:
                        if k in saved:
                            config_state[k] = saved[k]
    except Exception:
        pass


def save_persisted_config() -> None:
    try:
        with config_lock:
            snap = dict(config_state)
        with open(SETTINGS_PATH, "w", encoding="utf-8") as f:
            json.dump(snap, f, indent=2)
    except Exception:
        pass


load_persisted_config()

# Calibration state
cal_lock = threading.Lock()
cal_state = {
    "active": False,
    "start_time": 0.0,
    "duration": 3.0,
    "ear_samples": [],
    "pitch_samples": [],
    "mar_samples": [],
}

# Session counters & Interval Focus Evaluation (100 = Optimal Focus -> 0 = Severe Drowsiness)
session_lock = threading.Lock()
session_stats = {
    "start_time": time.time(),
    "blink_count": 0,
    "yawn_count": 0,
    "nod_count": 0,
    "drowsy_alert_count": 0,
    "alert_frames": 0,
    "warning_frames": 0,
    "drowsy_frames": 0,
}

interval_lock = threading.Lock()
interval_tracker = {
    "start_time": time.time(),
    "frames_total": 0,
    "frames_closed": 0,
    "frames_droopy": 0,
    "eye_events": 0,
    "yawn_events": 0,
    "nod_events": 0,
    "max_eye_closed_sec": 0.0,
    "ear_sum": 0.0,
    "focus_sum": 0.0,
    "eval_seq": 0,
}
interval_history: deque[dict] = deque(maxlen=60)

# Continuous physiological Focus Quality state (100 = Fresh -> 0 = Severely Fatigued)
focus_state_lock = threading.Lock()
focus_state = {
    "score": 100.0,
    "last_cue_time": 0.0,
    "reset_requested": False,
}

# Buzzer manual test override
buzzer_test_until = 0.0

# Encoded JPEG frame buffer + Condition for zero-waste MJPEG streaming
frame_cond = threading.Condition()
latest_jpeg: bytes | None = None
latest_frame_seq = 0
stream_resolution = {"width": 1280, "height": 720}

# Latest telemetry snapshot + Condition for instant SSE push
telemetry_cond = threading.Condition()
latest_telemetry: dict = {
    "ts": time.time(),
    "fps": 0.0,
    "face_detected": False,
    "state": "INITIALIZING",
    "alert_level": "normal",
    "alerts": [],
    "alert_message": "Starting Raspberry Pi 5 camera & MediaPipe Face Landmarker...",
    "ear": 0.0,
    "left_ear": 0.0,
    "right_ear": 0.0,
    "mar": 0.0,
    "pitch": 0.0,
    "raw_pitch": 0.0,
    "yaw": 0.0,
    "roll": 0.0,
    "perclos": 0.0,
    "droopy_pct": 0.0,
    "droopy_sec": 0.0,
    "droopy_threshold": 0.26,
    "eyes_droopy": False,
    "eye_closed_sec": 0.0,
    "eye_progress": 0.0,
    "yawn_sec": 0.0,
    "yawn_progress": 0.0,
    "nod_sec": 0.0,
    "nod_progress": 0.0,
    "alertness_score": 100,
    "focus_score": 100,
    "focus_grade": "OPTIMAL",
    "interval": {
        "window_sec": 30,
        "elapsed_sec": 0.0,
        "remaining_sec": 30.0,
        "progress": 0.0,
        "live_score": 100,
        "grade": "OPTIMAL",
        "perclos": 0.0,
        "droopy_pct": 0.0,
        "avg_ear": 0.0,
        "avg_eye_open_pct": 100,
        "eye_events": 0,
        "yawn_events": 0,
        "nod_events": 0,
        "eval_seq": 0,
        "last_record": None,
        "history": [],
    },
    "buzzer_available": BUZZER_AVAILABLE,
    "buzzer_enabled": True,
    "buzzer_active": False,
    "buzzer_tier": 0,
    "buzzer_mode": "IDLE",
    "pi_temp_c": None,
    "pi_fan_rpm": None,
    "calibrating": False,
    "calibration_progress": 0.0,
    "session": {
        "blink_count": 0,
        "yawn_count": 0,
        "nod_count": 0,
        "drowsy_alert_count": 0,
        "duration_sec": 0,
    },
    "thresholds": dict(config_state),
    "frame_size": dict(stream_resolution),
    "ar": None,
}
latest_telemetry_seq = 0


# ---------------------------------------------------------------------------
# Geometry & Head Pose Helpers
# ---------------------------------------------------------------------------
def euclidean_dist(p1: np.ndarray, p2: np.ndarray) -> float:
    return float(np.linalg.norm(p1 - p2))


def compute_ear(landmarks: np.ndarray, indices: list[int]) -> float:
    p1, p2, p3, p4, p5, p6 = [landmarks[i] for i in indices]
    vertical_1 = euclidean_dist(p2, p6)
    vertical_2 = euclidean_dist(p3, p5)
    horizontal = euclidean_dist(p1, p4)
    if horizontal == 0:
        return 0.0
    return (vertical_1 + vertical_2) / (2.0 * horizontal)


def compute_mar(landmarks: np.ndarray, indices: list[int]) -> float:
    left, right, top_mid, bot_mid, top_l, bot_l, top_r, bot_r = [landmarks[i] for i in indices]
    v1 = euclidean_dist(top_mid, bot_mid)
    v2 = euclidean_dist(top_l, bot_l)
    v3 = euclidean_dist(top_r, bot_r)
    horizontal = euclidean_dist(left, right)
    if horizontal == 0:
        return 0.0
    return (v1 + v2 + v3) / (3.0 * horizontal)


def estimate_head_pose(landmarks: np.ndarray, width: int, height: int):
    image_points = np.array([landmarks[i] for i in POSE_IDX], dtype=np.float64)
    focal_length = float(width)
    center = (width / 2.0, height / 2.0)
    camera_matrix = np.array(
        [
            [focal_length, 0.0, center[0]],
            [0.0, focal_length, center[1]],
            [0.0, 0.0, 1.0],
        ],
        dtype=np.float64,
    )
    dist_coeffs = np.zeros((4, 1), dtype=np.float64)

    success, rotation_vec, translation_vec = cv2.solvePnP(
        MODEL_POINTS_3D,
        image_points,
        camera_matrix,
        dist_coeffs,
        flags=cv2.SOLVEPNP_ITERATIVE,
    )
    if not success:
        return 0.0, 0.0, 0.0, None

    rotation_mat, _ = cv2.Rodrigues(rotation_vec)
    pose_mat = cv2.hconcat((rotation_mat, np.zeros((3, 1))))
    _, _, _, _, _, _, euler_angles = cv2.decomposeProjectionMatrix(pose_mat)
    pitch = float(euler_angles[0][0])
    yaw = float(euler_angles[1][0])
    roll = float(euler_angles[2][0])

    # Normalize angle wrap-around
    if pitch > 90:
        pitch -= 180
    elif pitch < -90:
        pitch += 180

    if yaw > 90:
        yaw -= 180
    elif yaw < -90:
        yaw += 180

    if roll > 90:
        roll -= 180
    elif roll < -90:
        roll += 180

    # Project 3D orientation axes from nose tip for AR HUD vector
    axis_len = 220.0
    axis_3d = np.array(
        [
            (0.0, 0.0, 0.0),           # origin (nose)
            (axis_len, 0.0, 0.0),      # +X
            (0.0, axis_len, 0.0),      # +Y
            (0.0, 0.0, axis_len * 1.4),# +Z (gaze vector)
        ],
        dtype=np.float64,
    )
    projected, _ = cv2.projectPoints(axis_3d, rotation_vec, translation_vec, camera_matrix, dist_coeffs)
    projected = projected.reshape(-1, 2)
    axes_norm = {
        "origin": [round(float(projected[0][0]) / width, 4), round(float(projected[0][1]) / height, 4)],
        "x": [round(float(projected[1][0]) / width, 4), round(float(projected[1][1]) / height, 4)],
        "y": [round(float(projected[2][0]) / width, 4), round(float(projected[2][1]) / height, 4)],
        "z": [round(float(projected[3][0]) / width, 4), round(float(projected[3][1]) / height, 4)],
    }

    return pitch, yaw, roll, axes_norm


def read_pi_thermal() -> tuple[float | None, int | None]:
    temp_c = None
    fan_rpm = None
    try:
        with open("/sys/class/thermal/thermal_zone0/temp", "r", encoding="utf-8") as f:
            temp_c = round(int(f.read().strip()) / 1000.0, 1)
    except Exception:
        pass
    try:
        matches = glob.glob("/sys/devices/platform/cooling_fan/hwmon/hwmon*/fan1_input")
        if matches:
            with open(matches[0], "r", encoding="utf-8") as f:
                fan_rpm = int(f.read().strip())
    except Exception:
        pass
    return temp_c, fan_rpm


def pack_points(raw_landmarks, indices: list[int]) -> list[list[float]]:
    n = len(raw_landmarks)
    return [
        [round(float(raw_landmarks[i].x), 4), round(float(raw_landmarks[i].y), 4)]
        for i in indices
        if i < n
    ]


def focus_grade(score: int) -> str:
    if score >= 80:
        return "OPTIMAL"
    if score >= 60:
        return "MILD FATIGUE"
    if score >= 40:
        return "DROWSY RISK"
    return "CRITICAL"


def compute_interval_focus(
    frames_total: int,
    frames_closed: int,
    eye_events: int,
    yawn_events: int,
    nod_events: int,
    max_eye_closed_sec: float,
    eye_closed_thresh_sec: float,
) -> tuple[int, str, float]:
    """
    Weighted Focus Score (100 = Optimal Focus -> 0 = Critical Fatigue):
      - PERCLOS weight:             up to 40 pts
      - Microsleep / Eye Closure:   up to 30 pts
      - Yawn frequency:             up to 15 pts
      - Head nodding events:        up to 15 pts
    """
    if frames_total <= 0:
        return 100, "OPTIMAL", 0.0

    perclos_pct = (frames_closed / frames_total) * 100.0
    p_perclos = min(40.0, (perclos_pct / 35.0) * 40.0)
    p_microsleep = min(
        30.0,
        eye_events * 18.0 + min(12.0, (max_eye_closed_sec / max(eye_closed_thresh_sec, 0.5)) * 8.0),
    )
    p_yawn = min(15.0, yawn_events * 10.0)
    p_nod = min(15.0, nod_events * 12.0)

    score = int(round(max(0.0, min(100.0, 100.0 - (p_perclos + p_microsleep + p_yawn + p_nod)))))
    return score, focus_grade(score), round(perclos_pct, 1)


# ---------------------------------------------------------------------------
# Real-Time Detection & Capture Worker
# ---------------------------------------------------------------------------
def detection_loop() -> None:
    global latest_jpeg, latest_frame_seq, latest_telemetry, latest_telemetry_seq

    model_path = os.path.join(BASE_DIR, "face_landmarker.task")
    if not os.path.exists(model_path):
        alt_path = os.path.join(os.path.dirname(BASE_DIR), "face_landmarker.task")
        if os.path.exists(alt_path):
            model_path = alt_path
    base_options = python.BaseOptions(model_asset_path=model_path)
    options = vision.FaceLandmarkerOptions(
        base_options=base_options,
        output_face_blendshapes=False,
        output_facial_transformation_matrixes=False,
        num_faces=1,
        min_face_detection_confidence=0.5,
        min_face_presence_confidence=0.5,
        min_tracking_confidence=0.5,
    )
    detector = vision.FaceLandmarker.create_from_options(options)

    picam2 = Picamera2()
    # Use crisp 16:9 widescreen 1280x720 (ideal for 0°/180° landscape mounting); fall back to 640x480
    cam_w, cam_h = 1280, 720
    try:
        config = picam2.create_preview_configuration(
            main={"format": "RGB888", "size": (cam_w, cam_h)}
        )
        picam2.configure(config)
    except Exception:
        cam_w, cam_h = 640, 480
        config = picam2.create_preview_configuration(
            main={"format": "RGB888", "size": (cam_w, cam_h)}
        )
        picam2.configure(config)

    stream_resolution["width"] = cam_w
    stream_resolution["height"] = cam_h

    picam2.start()
    time.sleep(0.8)

    eye_closed_start = None
    droopy_start = None
    slump_start = None
    yawn_start = None
    nod_start = None
    in_blink = False
    blink_start_time = 0.0
    in_eye_event = False
    in_yawn_event = False
    in_nod_event = False
    in_drowsy_alert = False
    tier2_fatigue_active = False
    tier2_start_time = 0.0

    # Rolling 60-second PERCLOS & Droopy (Mata Kuyu) histories
    perclos_window: deque[tuple[float, bool]] = deque()
    droopy_window: deque[tuple[float, bool]] = deque()
    # Rolling 180-second (3-min) fatigue event memory for progressive decay & recovery damping
    recent_eye_events: deque[float] = deque()
    recent_yawn_events: deque[float] = deque()
    recent_nod_events: deque[float] = deque()
    # Adaptive open-eye baseline samples (when not explicitly calibrated)
    open_ear_samples: deque[float] = deque(maxlen=120)

    fps_ema = 0.0
    prev_time = time.time()
    last_thermal_poll = 0.0
    pi_temp_c, pi_fan_rpm = read_pi_thermal()

    try:
        while True:
            frame_bgr = picam2.capture_array()

            with config_lock:
                cfg = dict(config_state)

            rot = int(cfg.get("camera_rotation", 0))
            if rot == 90:
                frame_bgr = cv2.rotate(frame_bgr, cv2.ROTATE_90_CLOCKWISE)
            elif rot == 180:
                frame_bgr = cv2.rotate(frame_bgr, cv2.ROTATE_180)
            elif rot == 270:
                frame_bgr = cv2.rotate(frame_bgr, cv2.ROTATE_90_COUNTERCLOCKWISE)

            height, width, _ = frame_bgr.shape

            # Downscale by max dimension for fast MediaPipe inference in both landscape & portrait
            max_dim = max(width, height)
            if max_dim > 640:
                scale = 640.0 / max_dim
                inf_w = int(round(width * scale))
                inf_h = int(round(height * scale))
                small_bgr = cv2.resize(frame_bgr, (inf_w, inf_h), interpolation=cv2.INTER_LINEAR)
            else:
                inf_w, inf_h = width, height
                small_bgr = frame_bgr

            frame_rgb = cv2.cvtColor(small_bgr, cv2.COLOR_BGR2RGB)
            mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=frame_rgb)

            result = detector.detect(mp_image)
            now = time.time()
            dt = min(0.25, max(0.01, now - prev_time))
            inst_fps = 1.0 / max(now - prev_time, 1e-6)
            fps_ema = inst_fps if fps_ema == 0.0 else (fps_ema * 0.82 + inst_fps * 0.18)
            prev_time = now

            # Check if session reset requested clearing rolling fatigue memory
            with focus_state_lock:
                if focus_state["reset_requested"]:
                    focus_state["score"] = 100.0
                    focus_state["last_cue_time"] = 0.0
                    focus_state["reset_requested"] = False
                    perclos_window.clear()
                    droopy_window.clear()
                    recent_eye_events.clear()
                    recent_yawn_events.clear()
                    recent_nod_events.clear()

            # Prune rolling 180-second fatigue memory
            while recent_eye_events and (now - recent_eye_events[0]) > 180.0:
                recent_eye_events.popleft()
            while recent_yawn_events and (now - recent_yawn_events[0]) > 180.0:
                recent_yawn_events.popleft()
            while recent_nod_events and (now - recent_nod_events[0]) > 180.0:
                recent_nod_events.popleft()

            alerts: list[str] = []
            face_detected = False
            left_ear = 0.0
            right_ear = 0.0
            ear_val = 0.0
            mar_val = 0.0
            raw_pitch = 0.0
            pitch_val = 0.0
            yaw_val = 0.0
            roll_val = 0.0
            eye_closed_sec = 0.0
            droopy_sec = 0.0
            slump_sec = 0.0
            yawn_sec = 0.0
            nod_sec = 0.0
            eyes_closed = False
            eyes_droopy = False
            droopy_depth = 0.0
            effective_base_ear = max(cfg["ear_threshold"] + 0.05, min(0.34, float(cfg.get("baseline_ear", 0.30))))
            droopy_thresh = round(max(cfg["ear_threshold"] + 0.032, min(0.285, effective_base_ear * 0.86)), 3)
            instant_event_penalty = 0.0
            ar_payload = None
            calibrating = False
            cal_progress = 0.0

            if result.face_landmarks:
                face_detected = True
                raw_landmarks = result.face_landmarks[0]
                pts = np.array(
                    [(lm.x * inf_w, lm.y * inf_h) for lm in raw_landmarks],
                    dtype=np.float64,
                )

                left_ear = compute_ear(pts, LEFT_EYE_IDX)
                right_ear = compute_ear(pts, RIGHT_EYE_IDX)
                ear_val = (left_ear + right_ear) / 2.0
                mar_val = compute_mar(pts, MOUTH_IDX)
                raw_pitch, yaw_val, roll_val, pose_axes = estimate_head_pose(pts, inf_w, inf_h)
                pitch_val = raw_pitch - cfg["baseline_pitch"]

                # Handle active 3-second baseline calibration
                with cal_lock:
                    if cal_state["active"]:
                        calibrating = True
                        elapsed_cal = now - cal_state["start_time"]
                        cal_progress = min(1.0, elapsed_cal / cal_state["duration"])
                        if ear_val > 0.16:
                            cal_state["ear_samples"].append(ear_val)
                        cal_state["pitch_samples"].append(raw_pitch)
                        cal_state["mar_samples"].append(mar_val)

                        if elapsed_cal >= cal_state["duration"]:
                            cal_state["active"] = False
                            calibrating = False
                            cal_progress = 1.0
                            if cal_state["ear_samples"]:
                                base_ear = float(np.median(cal_state["ear_samples"]))
                                base_pitch = float(np.median(cal_state["pitch_samples"]))
                                new_ear_thresh = round(max(0.15, min(0.29, base_ear * 0.74)), 3)
                                with config_lock:
                                    config_state["baseline_ear"] = round(base_ear, 3)
                                    config_state["baseline_pitch"] = round(base_pitch, 1)
                                    config_state["ear_threshold"] = new_ear_thresh
                                    config_state["calibrated"] = True
                                    cfg = dict(config_state)
                                save_persisted_config()
                                pitch_val = raw_pitch - cfg["baseline_pitch"]

                # Compute face bounding box from face oval for AR target-lock brackets
                oval_pts = pack_points(raw_landmarks, FACE_OVAL)
                xs = [p[0] for p in oval_pts]
                ys = [p[1] for p in oval_pts]
                bbox = [
                    round(min(xs), 4),
                    round(min(ys), 4),
                    round(max(xs), 4),
                    round(max(ys), 4),
                ] if oval_pts else [0.25, 0.2, 0.75, 0.8]

                left_iris = (
                    [round(float(raw_landmarks[468].x), 4), round(float(raw_landmarks[468].y), 4)]
                    if len(raw_landmarks) > 473
                    else None
                )
                right_iris = (
                    [round(float(raw_landmarks[473].x), 4), round(float(raw_landmarks[473].y), 4)]
                    if len(raw_landmarks) > 473
                    else None
                )

                ar_payload = {
                    "bbox": bbox,
                    "oval": oval_pts,
                    "left_eye": pack_points(raw_landmarks, LEFT_EYE_RING),
                    "right_eye": pack_points(raw_landmarks, RIGHT_EYE_RING),
                    "left_iris": left_iris,
                    "right_iris": right_iris,
                    "left_brow": pack_points(raw_landmarks, LEFT_BROW),
                    "right_brow": pack_points(raw_landmarks, RIGHT_BROW),
                    "mouth_outer": pack_points(raw_landmarks, MOUTH_OUTER),
                    "mouth_inner": pack_points(raw_landmarks, MOUTH_INNER),
                    "nose": pack_points(raw_landmarks, NOSE_BRIDGE),
                    "axes": pose_axes,
                }

                # --- Adaptive Open-Eye Baseline & Droopy Eye ("Mata Kuyu") Band ---
                # Ignore extreme EAR spikes caused by glasses glare or deep downward head tilt
                if cfg.get("calibrated"):
                    effective_base_ear = max(cfg["ear_threshold"] + 0.05, min(0.35, float(cfg.get("baseline_ear", 0.30))))
                else:
                    if (cfg["ear_threshold"] + 0.04) <= ear_val <= 0.36 and abs(pitch_val) < 10.0:
                        open_ear_samples.append(ear_val)
                    if len(open_ear_samples) >= 20:
                        effective_base_ear = max(
                            cfg["ear_threshold"] + 0.05,
                            min(0.34, float(np.percentile(list(open_ear_samples), 75))),
                        )
                    else:
                        effective_base_ear = max(cfg["ear_threshold"] + 0.05, 0.30)

                droopy_thresh = round(
                    max(cfg["ear_threshold"] + 0.032, min(0.285, effective_base_ear * 0.86)),
                    3,
                )

                # --- Prolonged Eye Closure, Droopy Eyelids & Blink Detection ---
                eyes_closed = ear_val < cfg["ear_threshold"]
                eyes_droopy = (not eyes_closed) and (ear_val < droopy_thresh)
                if eyes_droopy:
                    droopy_depth = min(
                        1.0,
                        max(0.0, (droopy_thresh - ear_val) / max(droopy_thresh - cfg["ear_threshold"], 0.025)),
                    )

                perclos_window.append((now, eyes_closed))
                while perclos_window and (now - perclos_window[0][0]) > 60.0:
                    perclos_window.popleft()

                droopy_window.append((now, eyes_droopy or eyes_closed))
                while droopy_window and (now - droopy_window[0][0]) > 60.0:
                    droopy_window.popleft()

                if eyes_droopy and not calibrating:
                    if droopy_start is None:
                        droopy_start = now
                    droopy_sec = now - droopy_start
                else:
                    droopy_start = None
                    droopy_sec = 0.0

                if eyes_closed and not calibrating:
                    if eye_closed_start is None:
                        eye_closed_start = now
                        in_blink = True
                        blink_start_time = now
                    eye_closed_sec = now - eye_closed_start
                    if eye_closed_sec >= cfg["eye_closed_seconds"]:
                        alerts.append("DROWSY: EYES CLOSED!")
                        if not in_eye_event:
                            in_eye_event = True
                            recent_eye_events.append(now)
                            instant_event_penalty += min(22.0, 12.0 + (len(recent_eye_events) - 1) * 4.0)
                            with interval_lock:
                                interval_tracker["eye_events"] += 1
                else:
                    if in_blink and not eyes_closed:
                        blink_dur = now - blink_start_time
                        if 0.05 <= blink_dur < cfg["eye_closed_seconds"]:
                            with session_lock:
                                session_stats["blink_count"] += 1
                            # Sluggish / heavy blink (>0.45s) indicates mounting drowsiness
                            if blink_dur > 0.45:
                                instant_event_penalty += 2.5
                    in_blink = False
                    in_eye_event = False
                    eye_closed_start = None
                    eye_closed_sec = 0.0

                # --- Yawning Detection (1 isolated yawn = gentle dip; repeated yawns compound) ---
                if mar_val > cfg["mar_threshold"] and not calibrating:
                    if yawn_start is None:
                        yawn_start = now
                    yawn_sec = now - yawn_start
                    if yawn_sec >= cfg["yawn_seconds"]:
                        alerts.append("FATIGUE: YAWNING!")
                        if not in_yawn_event:
                            in_yawn_event = True
                            recent_yawn_events.append(now)
                            # 1st yawn: -6 pts, 2nd: -9 pts, 3rd+: -12 pts
                            instant_event_penalty += min(13.0, 6.0 + (len(recent_yawn_events) - 1) * 3.0)
                            with session_lock:
                                session_stats["yawn_count"] += 1
                            with interval_lock:
                                interval_tracker["yawn_events"] += 1
                else:
                    yawn_start = None
                    yawn_sec = 0.0
                    in_yawn_event = False

                # --- Head Nodding & Partial Downward Slump Detection ---
                if pitch_val > cfg["pitch_threshold"] * 0.65 and not calibrating:
                    if slump_start is None:
                        slump_start = now
                    slump_sec = now - slump_start
                else:
                    slump_start = None
                    slump_sec = 0.0

                if pitch_val > cfg["pitch_threshold"] and not calibrating:
                    if nod_start is None:
                        nod_start = now
                    nod_sec = now - nod_start
                    if nod_sec >= cfg["nod_seconds"]:
                        alerts.append("DROWSY: HEAD NODDING!")
                        if not in_nod_event:
                            in_nod_event = True
                            recent_nod_events.append(now)
                            instant_event_penalty += min(22.0, 12.0 + (len(recent_nod_events) - 1) * 4.0)
                            with session_lock:
                                session_stats["nod_count"] += 1
                            with interval_lock:
                                interval_tracker["nod_events"] += 1
                else:
                    nod_start = None
                    nod_sec = 0.0
                    in_nod_event = False
            else:
                eye_closed_start = None
                droopy_start = None
                slump_start = None
                yawn_start = None
                nod_start = None
                in_blink = False
                in_eye_event = False
                in_yawn_event = False
                in_nod_event = False
                with cal_lock:
                    if cal_state["active"]:
                        calibrating = True
                        cal_progress = min(0.95, (now - cal_state["start_time"]) / cal_state["duration"])

            # Compute rolling 60s PERCLOS & Droopy (Mata Kuyu) %
            if perclos_window:
                closed_cnt = sum(1 for _, c in perclos_window if c)
                perclos = round((closed_cnt / len(perclos_window)) * 100.0, 1)
            else:
                perclos = 0.0

            if droopy_window:
                droopy_cnt = sum(1 for _, c in droopy_window if c)
                droopy_pct = round((droopy_cnt / len(droopy_window)) * 100.0, 1)
            else:
                droopy_pct = 0.0

            # --- Continuous Physiological Focus Quality Update (Decay + Gradual Recovery) ---
            if face_detected and not calibrating:
                drain_rate = 0.0
                active_fatigue_cue = False

                # 1) Eyes fully closed past normal blink (>0.35s)
                if eyes_closed and eye_closed_sec > 0.35:
                    drain_rate += 8.5
                    active_fatigue_cue = True
                # 2) Mata kuyu / heavy droopy eyelids even above hard closed threshold!
                elif eyes_droopy and droopy_sec > 1.2:
                    drain_rate += 1.6 + 2.8 * droopy_depth
                    active_fatigue_cue = True

                # 3) Active yawning (gentle continuous drain; main progressive hit is on event trigger)
                if yawn_sec > 0.6:
                    drain_rate += 1.2
                    active_fatigue_cue = True

                # 4) Head nod / partial heavy downward head slump
                if nod_sec > 0.6:
                    drain_rate += 5.5
                    active_fatigue_cue = True
                elif slump_sec > 1.5:
                    drain_rate += 1.8
                    active_fatigue_cue = True

                # 5) High sustained rolling PERCLOS / heavy-eye drag
                if perclos > 15.0:
                    drain_rate += min(2.5, (perclos - 15.0) * 0.08)
                elif droopy_pct > 35.0:
                    drain_rate += min(1.8, (droopy_pct - 35.0) * 0.04)

                with focus_state_lock:
                    cur_focus = focus_state["score"]
                    if instant_event_penalty > 0.0 or active_fatigue_cue:
                        focus_state["last_cue_time"] = now
                    cur_focus -= instant_event_penalty
                    cur_focus -= drain_rate * dt

                    # Gradual recovery ONLY when genuinely bright, alert & upright for >= 3.0s
                    since_last_cue = now - focus_state["last_cue_time"]
                    if (
                        not active_fatigue_cue
                        and not eyes_closed
                        and not eyes_droopy
                        and yawn_sec == 0.0
                        and slump_sec == 0.0
                        and since_last_cue >= 3.0
                    ):
                        # Compound fatigue memory slows recovery realistically after multiple yawns/nods
                        fatigue_load = (
                            len(recent_yawn_events) * 0.25
                            + len(recent_nod_events) * 0.45
                            + len(recent_eye_events) * 0.55
                        )
                        rec_rate = max(0.28, 1.15 / (1.0 + fatigue_load))
                        cur_focus += rec_rate * dt

                    cur_focus = max(0.0, min(100.0, cur_focus))
                    focus_state["score"] = cur_focus

                # Accumulate current interval biometrics
                with interval_lock:
                    interval_tracker["frames_total"] += 1
                    if eyes_closed:
                        interval_tracker["frames_closed"] += 1
                    if eyes_droopy or eyes_closed:
                        interval_tracker["frames_droopy"] += 1
                    if eye_closed_sec > interval_tracker["max_eye_closed_sec"]:
                        interval_tracker["max_eye_closed_sec"] = eye_closed_sec
                    interval_tracker["ear_sum"] += ear_val
                    interval_tracker["focus_sum"] += cur_focus
            else:
                with focus_state_lock:
                    cur_focus = focus_state["score"]

            eye_progress = min(1.0, eye_closed_sec / max(cfg["eye_closed_seconds"], 0.1))
            yawn_progress = min(1.0, yawn_sec / max(cfg["yawn_seconds"], 0.1))
            nod_progress = min(1.0, nod_sec / max(cfg["nod_seconds"], 0.1))

            # 3-Tier ADAS Escalation Evaluation
            display_focus_score = int(round(cur_focus))
            display_focus_grade = focus_grade(display_focus_score)
            focus_thresh = int(cfg.get("focus_buzzer_threshold", 55))

            if face_detected and not calibrating and display_focus_score < focus_thresh:
                if not tier2_fatigue_active:
                    tier2_fatigue_active = True
                    tier2_start_time = now
            elif (not face_detected) or calibrating or display_focus_score >= (focus_thresh + 6):
                tier2_fatigue_active = False

            has_critical_microsleep = any("EYES CLOSED" in a or "HEAD NODDING" in a for a in alerts)
            if tier2_fatigue_active and not has_critical_microsleep:
                alerts.append("FATIGUE: LOW FOCUS — TAKE A BREAK!")

            # Determine Driver State & Alert Level
            has_buzzer_alert = has_critical_microsleep or tier2_fatigue_active
            if has_buzzer_alert and not in_drowsy_alert:
                in_drowsy_alert = True
                with session_lock:
                    session_stats["drowsy_alert_count"] += 1
            elif not has_buzzer_alert:
                in_drowsy_alert = False

            if calibrating:
                state_label = "CALIBRATING"
                alert_level = "normal"
                alert_message = "Look straight ahead naturally with eyes open..."
            elif not face_detected:
                state_label = "NO DRIVER"
                alert_level = "warning"
                alert_message = "No driver face detected in camera view."
            elif any("EYES CLOSED" in a for a in alerts):
                state_label = "EYES CLOSED"
                alert_level = "exceeded"
                alert_message = "Critical microsleep detected — wake up and pull over!"
            elif any("HEAD NODDING" in a for a in alerts):
                state_label = "HEAD NODDING"
                alert_level = "exceeded"
                alert_message = "Microsleep head drop detected — stay alert!"
            elif tier2_fatigue_active:
                state_label = "FATIGUE ALERT"
                alert_level = "critical"
                alert_message = f"Combined fatigue (Focus < {focus_thresh}) — take a rest break!"
            elif any("YAWNING" in a for a in alerts):
                state_label = "YAWNING"
                alert_level = "warning"
                alert_message = "Single yawn detected (visual cue only — Focus draining)."
            elif droopy_sec >= 3.0:
                state_label = "DROOPY EYES"
                alert_level = "warning"
                alert_message = "Heavy eyelids (mata kuyu) detected — focus quality declining."
            elif eye_progress > 0.35 or yawn_progress > 0.40 or nod_progress > 0.40:
                state_label = "FATIGUE WATCH"
                alert_level = "warning"
                alert_message = "Early drowsiness cue — monitoring closely..."
            else:
                state_label = "ALERT"
                alert_level = "normal"
                alert_message = "Driver attentive — eyes open & head aligned."

            # Track session frame distribution
            if face_detected and not calibrating:
                with session_lock:
                    if alert_level in ("exceeded", "critical"):
                        session_stats["drowsy_frames"] += 1
                    elif alert_level == "warning":
                        session_stats["warning_frames"] += 1
                    else:
                        session_stats["alert_frames"] += 1

            with session_lock:
                total_f = (
                    session_stats["alert_frames"]
                    + session_stats["warning_frames"]
                    + session_stats["drowsy_frames"]
                )
                if total_f > 0:
                    alertness_score = int(
                        round(
                            (
                                session_stats["alert_frames"]
                                + session_stats["warning_frames"] * 0.55
                            )
                            / total_f
                            * 100.0
                        )
                    )
                else:
                    alertness_score = 100
                sess_snap = {
                    "blink_count": session_stats["blink_count"],
                    "yawn_count": session_stats["yawn_count"],
                    "nod_count": session_stats["nod_count"],
                    "drowsy_alert_count": session_stats["drowsy_alert_count"],
                    "alert_frames": session_stats["alert_frames"],
                    "warning_frames": session_stats["warning_frames"],
                    "drowsy_frames": session_stats["drowsy_frames"],
                    "duration_sec": int(now - session_stats["start_time"]),
                }

            # Interval Focus Quality evaluation (continuous across windows — NO fake reset to 100!)
            window_sec = int(cfg.get("interval_seconds", 30))

            with interval_lock:
                elapsed_iv = now - interval_tracker["start_time"]
                ft = interval_tracker["frames_total"]
                iv_perclos = round((interval_tracker["frames_closed"] / ft) * 100.0, 1) if ft > 0 else 0.0
                iv_droopy_pct = round((interval_tracker["frames_droopy"] / ft) * 100.0, 1) if ft > 0 else 0.0
                iv_avg_ear = round(interval_tracker["ear_sum"] / ft, 3) if ft > 0 else round(ear_val, 3)
                iv_avg_eye_open_pct = (
                    int(round(max(0.0, min(100.0, (iv_avg_ear / max(effective_base_ear, 0.25)) * 100.0))))
                    if ft > 0
                    else 100
                )
                iv_avg_focus = int(round(interval_tracker["focus_sum"] / ft)) if ft > 0 else display_focus_score
                iv_grade = focus_grade(iv_avg_focus)

                # Finalize completed interval into timestamped history
                if elapsed_iv >= window_sec:
                    if ft > 0:
                        rec = {
                            "seq": interval_tracker["eval_seq"] + 1,
                            "time": time.strftime("%H:%M:%S", time.localtime(now)),
                            "window_sec": window_sec,
                            "focus_score": iv_avg_focus,
                            "grade": iv_grade,
                            "perclos": iv_perclos,
                            "droopy_pct": iv_droopy_pct,
                            "avg_ear": iv_avg_ear,
                            "avg_eye_open_pct": iv_avg_eye_open_pct,
                            "eye_events": interval_tracker["eye_events"],
                            "yawn_events": interval_tracker["yawn_events"],
                            "nod_events": interval_tracker["nod_events"],
                        }
                        interval_history.append(rec)
                        interval_tracker["eval_seq"] += 1

                    interval_tracker["start_time"] = now
                    interval_tracker["frames_total"] = 0
                    interval_tracker["frames_closed"] = 0
                    interval_tracker["frames_droopy"] = 0
                    interval_tracker["eye_events"] = 0
                    interval_tracker["yawn_events"] = 0
                    interval_tracker["nod_events"] = 0
                    interval_tracker["max_eye_closed_sec"] = 0.0
                    interval_tracker["ear_sum"] = 0.0
                    interval_tracker["focus_sum"] = 0.0
                    elapsed_iv = 0.0

                remaining_iv = max(0.0, window_sec - elapsed_iv)
                hist_list = list(interval_history)[-30:]
                last_rec = hist_list[-1] if hist_list else None
                iv_snap = {
                    "window_sec": window_sec,
                    "elapsed_sec": round(elapsed_iv, 1),
                    "remaining_sec": round(remaining_iv, 1),
                    "progress": round(min(1.0, elapsed_iv / max(window_sec, 1)), 3),
                    "live_score": iv_avg_focus,
                    "grade": iv_grade,
                    "perclos": iv_perclos,
                    "droopy_pct": iv_droopy_pct,
                    "avg_ear": iv_avg_ear,
                    "avg_eye_open_pct": iv_avg_eye_open_pct,
                    "eye_events": interval_tracker["eye_events"],
                    "yawn_events": interval_tracker["yawn_events"],
                    "nod_events": interval_tracker["nod_events"],
                    "eval_seq": interval_tracker["eval_seq"],
                    "last_record": last_rec,
                    "history": hist_list,
                }

            # Poll Raspberry Pi 5 CPU temp & fan RPM every 2s (negligible sysfs cost)
            if (now - last_thermal_poll) >= 2.0:
                pi_temp_c, pi_fan_rpm = read_pi_thermal()
                last_thermal_poll = now

            # 3-Tier Smart Buzzer Escalation on GPIO 26:
            #   Tier 3 (Critical Microsleep: Eyes Closed / Head Nod) -> Continuous urgent buzz
            #   Tier 2 (Combined Fatigue: Focus < threshold)         -> Polite 2-beep pulse every 4s
            #   Tier 1 (Isolated Yawn / Early Droopy Eyes)           -> Visual HUD only (silent GPIO)
            #   Tier 0 (Attentive)                                   -> Idle / Silent
            if now < buzzer_test_until:
                buzzer_tier = 3
                buzzer_mode = "TEST"
                should_buzz = True
            elif has_critical_microsleep:
                buzzer_tier = 3
                buzzer_mode = "CRITICAL"
                should_buzz = bool(cfg["buzzer_enabled"])
            elif tier2_fatigue_active:
                buzzer_tier = 2
                buzzer_mode = "FATIGUE"
                cycle = (now - tier2_start_time) % 4.0
                should_buzz = bool(cfg["buzzer_enabled"]) and (
                    (0.0 <= cycle < 0.16) or (0.30 <= cycle < 0.46)
                )
            elif any("YAWNING" in a for a in alerts) or droopy_sec >= 3.0:
                buzzer_tier = 1
                buzzer_mode = "VISUAL"
                should_buzz = False
            else:
                buzzer_tier = 0
                buzzer_mode = "IDLE"
                should_buzz = False

            if buzzer is not None:
                try:
                    if should_buzz:
                        buzzer.on()
                    else:
                        buzzer.off()
                except Exception:
                    pass

            # Encode clean MJPEG frame (no ugly OpenCV HUD baked in!)
            ok_enc, encoded = cv2.imencode(
                ".jpg", frame_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 78]
            )
            if ok_enc:
                jpg_bytes = encoded.tobytes()
                with frame_cond:
                    latest_jpeg = jpg_bytes
                    latest_frame_seq += 1
                    frame_cond.notify_all()

            # Publish rich AR telemetry packet
            packet = {
                "ts": round(now, 3),
                "fps": round(fps_ema, 1),
                "face_detected": face_detected,
                "state": state_label,
                "alert_level": alert_level,
                "alerts": alerts,
                "alert_message": alert_message,
                "ear": round(ear_val, 3),
                "left_ear": round(left_ear, 3),
                "right_ear": round(right_ear, 3),
                "mar": round(mar_val, 3),
                "pitch": round(pitch_val, 1),
                "raw_pitch": round(raw_pitch, 1),
                "yaw": round(yaw_val, 1),
                "roll": round(roll_val, 1),
                "perclos": perclos,
                "droopy_pct": droopy_pct,
                "droopy_sec": round(droopy_sec, 2),
                "droopy_threshold": droopy_thresh,
                "eyes_droopy": bool(eyes_droopy),
                "eye_closed_sec": round(eye_closed_sec, 2),
                "eye_progress": round(eye_progress, 3),
                "yawn_sec": round(yawn_sec, 2),
                "yawn_progress": round(yawn_progress, 3),
                "nod_sec": round(nod_sec, 2),
                "nod_progress": round(nod_progress, 3),
                "alertness_score": alertness_score,
                "focus_score": display_focus_score,
                "focus_grade": display_focus_grade,
                "interval": iv_snap,
                "buzzer_available": BUZZER_AVAILABLE,
                "buzzer_enabled": cfg["buzzer_enabled"],
                "buzzer_active": bool(should_buzz),
                "buzzer_tier": buzzer_tier,
                "buzzer_mode": buzzer_mode,
                "pi_temp_c": pi_temp_c,
                "pi_fan_rpm": pi_fan_rpm,
                "calibrating": calibrating,
                "calibration_progress": round(cal_progress, 3),
                "session": sess_snap,
                "thresholds": cfg,
                "frame_size": {"width": width, "height": height},
                "ar": ar_payload,
            }

            with telemetry_cond:
                latest_telemetry = packet
                latest_telemetry_seq += 1
                telemetry_cond.notify_all()
    finally:
        if buzzer is not None:
            try:
                buzzer.off()
            except Exception:
                pass
        picam2.stop()


# ---------------------------------------------------------------------------
# Streaming Generators
# ---------------------------------------------------------------------------
def generate_mjpeg():
    last_seq = -1
    while True:
        with frame_cond:
            if latest_jpeg is None or latest_frame_seq == last_seq:
                frame_cond.wait(timeout=1.0)
            if latest_jpeg is None:
                continue
            frame_bytes = latest_jpeg
            last_seq = latest_frame_seq

        yield (
            b"--frame\r\n"
            b"Content-Type: image/jpeg\r\n\r\n" + frame_bytes + b"\r\n"
        )


def generate_sse():
    last_seq = -1
    while True:
        with telemetry_cond:
            if latest_telemetry_seq == last_seq:
                telemetry_cond.wait(timeout=1.0)
            payload = json.dumps(latest_telemetry, separators=(",", ":"))
            last_seq = latest_telemetry_seq
        yield f"data: {payload}\n\n"


# ---------------------------------------------------------------------------
# HTTP Routes (No Login Required — Direct AR Studio Dashboard)
# ---------------------------------------------------------------------------
@app.route("/")
def index():
    return send_from_directory(STATIC_DIR, "index.html")


@app.route("/favicon.svg")
def favicon_svg():
    return send_from_directory(STATIC_DIR, "favicon.svg", mimetype="image/svg+xml")


@app.route("/favicon.ico")
def favicon_ico():
    return send_from_directory(STATIC_DIR, "favicon.ico", mimetype="image/x-icon")


@app.route("/robots.txt")
def robots_txt():
    return send_from_directory(STATIC_DIR, "robots.txt", mimetype="text/plain")


@app.route("/llms.txt")
def llms_txt():
    return send_from_directory(STATIC_DIR, "llms.txt", mimetype="text/plain")


@app.route("/api/health")
def api_health():
    with frame_cond:
        camera_ready = latest_jpeg is not None
    with telemetry_cond:
        fps = latest_telemetry.get("fps", 0.0)
        pi_temp_c = latest_telemetry.get("pi_temp_c")
    return jsonify(
        {
            "status": "healthy",
            "service": "drowsyguard-app",
            "timestamp": datetime.now(MY_TZ).isoformat(timespec="seconds"),
            "timezone": "Asia/Kuala_Lumpur",
            "camera_ready": camera_ready,
            "fps": fps,
            "pi_temp_c": pi_temp_c,
            "buzzer_available": BUZZER_AVAILABLE,
        }
    )


@app.errorhandler(404)
def handle_not_found(_err):
    if request.path.startswith("/api/"):
        return jsonify({"ok": False, "error": "Endpoint not found", "request_id": getattr(g, "request_id", "")}), 404
    return send_from_directory(STATIC_DIR, "404.html"), 404


@app.route("/video_feed")
def video_feed():
    return Response(
        generate_mjpeg(),
        mimetype="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
    )


@app.route("/api/stream")
def api_stream():
    return Response(
        generate_sse(),
        mimetype="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@app.route("/api/telemetry")
def api_telemetry():
    with telemetry_cond:
        return jsonify(latest_telemetry)


@app.route("/api/config", methods=["GET", "POST"])
def api_config():
    if request.method == "GET":
        with config_lock:
            return jsonify(config_state)

    data = request.get_json(silent=True) or {}
    bounds = {
        "ear_threshold": (0.12, 0.35, float),
        "eye_closed_seconds": (0.4, 5.0, float),
        "mar_threshold": (0.25, 0.85, float),
        "yawn_seconds": (0.4, 4.0, float),
        "pitch_threshold": (5.0, 35.0, float),
        "nod_seconds": (0.4, 4.0, float),
        "focus_buzzer_threshold": (25, 80, int),
        "interval_seconds": (10, 300, int),
    }
    interval_changed = False
    with config_lock:
        for key, (lo, hi, caster) in bounds.items():
            if key in data:
                try:
                    val = caster(data[key])
                    clamped = max(lo, min(hi, val))
                    new_v = int(clamped) if caster is int else round(clamped, 3)
                    if key == "interval_seconds" and new_v != config_state.get("interval_seconds"):
                        interval_changed = True
                    config_state[key] = new_v
                except (TypeError, ValueError):
                    pass
        if "buzzer_enabled" in data:
            config_state["buzzer_enabled"] = bool(data["buzzer_enabled"])
        if "camera_rotation" in data:
            try:
                rot_val = int(data["camera_rotation"]) % 360
                if rot_val in (0, 90, 180, 270):
                    config_state["camera_rotation"] = rot_val
            except (TypeError, ValueError):
                pass
        updated = dict(config_state)
    save_persisted_config()
    if interval_changed:
        with interval_lock:
            interval_tracker["start_time"] = time.time()
            interval_tracker["frames_total"] = 0
            interval_tracker["frames_closed"] = 0
            interval_tracker["frames_droopy"] = 0
            interval_tracker["eye_events"] = 0
            interval_tracker["yawn_events"] = 0
            interval_tracker["nod_events"] = 0
            interval_tracker["max_eye_closed_sec"] = 0.0
            interval_tracker["ear_sum"] = 0.0
            interval_tracker["focus_sum"] = 0.0
    return jsonify({"ok": True, "config": updated})


@app.route("/api/calibrate", methods=["POST"])
def api_calibrate():
    with cal_lock:
        cal_state["active"] = True
        cal_state["start_time"] = time.time()
        cal_state["ear_samples"] = []
        cal_state["pitch_samples"] = []
        cal_state["mar_samples"] = []
    return jsonify({"ok": True, "duration": cal_state["duration"]})


@app.route("/api/buzzer/test", methods=["POST"])
def api_buzzer_test():
    global buzzer_test_until
    buzzer_test_until = time.time() + 0.35
    return jsonify({"ok": True, "available": BUZZER_AVAILABLE})


@app.route("/api/session/reset", methods=["POST"])
def api_session_reset():
    now = time.time()
    with session_lock:
        session_stats["start_time"] = now
        session_stats["blink_count"] = 0
        session_stats["yawn_count"] = 0
        session_stats["nod_count"] = 0
        session_stats["drowsy_alert_count"] = 0
        session_stats["alert_frames"] = 0
        session_stats["warning_frames"] = 0
        session_stats["drowsy_frames"] = 0
    with interval_lock:
        interval_tracker["start_time"] = now
        interval_tracker["frames_total"] = 0
        interval_tracker["frames_closed"] = 0
        interval_tracker["frames_droopy"] = 0
        interval_tracker["eye_events"] = 0
        interval_tracker["yawn_events"] = 0
        interval_tracker["nod_events"] = 0
        interval_tracker["max_eye_closed_sec"] = 0.0
        interval_tracker["ear_sum"] = 0.0
        interval_tracker["focus_sum"] = 0.0
        interval_tracker["eval_seq"] = 0
        interval_history.clear()
    with focus_state_lock:
        focus_state["reset_requested"] = True
    return jsonify({"ok": True})


if __name__ == "__main__":
    worker = threading.Thread(target=detection_loop, daemon=True)
    worker.start()
    app.run(host="0.0.0.0", port=APP_PORT, threaded=True)
