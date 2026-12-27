/* ============================================================================
   DrowsyGuard AI — Real-Time AR HUD Overlay, Telemetry & Analytics Engine
   ============================================================================ */

(function () {
  var CIRCUMFERENCE = 2 * Math.PI * 52; // r=52 -> 326.73

  // Runtime state
  var videoFeed = document.getElementById("videoFeed");
  var arCanvas = document.getElementById("arOverlay");
  var arCtx = arCanvas ? arCanvas.getContext("2d") : null;

  var isMirrored = true;
  var arEnabled = true;
  var arOpts = {
    brackets: true,
    mesh: true,
    axes: true,
    callouts: true,
    scoreBubble: true,
  };
  var cleanHud = false;
  var currentViewMode = "camera"; // "camera" | "split" | "twin"
  var headTwin = null;

  // Audio alarm (Web Audio API)
  var audioCtx = null;
  var audioMuted = localStorage.getItem("drowsy_audio_muted") === "1";
  var lastAlarmBeep = 0;

  // SSE + Demo state
  var eventSource = null;
  var demoMode = false;
  var demoTimer = null;
  var demoClock = 0;
  var latestData = null;
  var smoothAr = null;
  var lastAlertSignature = "";
  var lastWasCalibrating = false;
  var lastEvalSeq = 0;
  var latestIntervalHistory = [];
  var currentIntervalSec = 30;

  // Waveform & Timeline buffers
  var earHistory = new Array(84).fill(0.30);
  var timelineHistory = []; // { ear, level } max 160 points
  var eventLog = [];

  try {
    var savedLog = JSON.parse(localStorage.getItem("drowsy_event_log") || "[]");
    if (Array.isArray(savedLog)) eventLog = savedLog.slice(0, 50);
  } catch (e) {}

  // Sensitivity presets
  var PRESETS = {
    strict: {
      ear_threshold: 0.24,
      eye_closed_seconds: 1.0,
      mar_threshold: 0.36,
      yawn_seconds: 0.7,
      pitch_threshold: 8.0,
      nod_seconds: 0.8,
      focus_buzzer_threshold: 65,
    },
    balanced: {
      ear_threshold: 0.22,
      eye_closed_seconds: 1.5,
      mar_threshold: 0.42,
      yawn_seconds: 0.9,
      pitch_threshold: 10.0,
      nod_seconds: 1.1,
      focus_buzzer_threshold: 55,
    },
    relaxed: {
      ear_threshold: 0.19,
      eye_closed_seconds: 2.0,
      mar_threshold: 0.50,
      yawn_seconds: 1.2,
      pitch_threshold: 14.0,
      nod_seconds: 1.4,
      focus_buzzer_threshold: 45,
    },
  };

  // --- TOAST NOTIFICATIONS ---
  function showToast(msg, type) {
    var container = document.getElementById("toast-container");
    if (!container) return;
    var el = document.createElement("div");
    el.className =
      "studio-toast " +
      (type === "error" ? "toast-error" : type === "info" ? "toast-info" : "toast-success");
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(function () {
      el.style.opacity = "0";
      el.style.transform = "translateX(16px)";
      el.style.transition = "all 0.25s ease";
      setTimeout(function () {
        el.remove();
      }, 250);
    }, 3200);
  }

  // --- AUDIO ALARM ---
  function playBeep(freq, duration, type) {
    if (audioMuted) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = type || "sine";
      osc.frequency.value = freq;
      gain.gain.value = 0.13;
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(audioCtx.currentTime);
      osc.stop(audioCtx.currentTime + duration);
    } catch (e) {}
  }

  function updateAudioButton() {
    var btn = document.getElementById("audio-toggle-btn");
    var icon = document.getElementById("audio-icon");
    if (!btn || !icon) return;
    btn.setAttribute("data-tip", audioMuted ? "Browser Alarm: Muted" : "Browser Alarm: On");
    icon.innerHTML = audioMuted
      ? '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line>'
      : '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>';
  }

  // --- THEME ---
  function applyTheme(theme) {
    var isDark = theme !== "light";
    document.body.classList.toggle("dark", isDark);
    localStorage.setItem("drowsy_theme", isDark ? "dark" : "light");

    var icon = document.getElementById("theme-icon");
    if (icon) {
      icon.innerHTML = isDark
        ? '<circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>'
        : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>';
    }
    var btnL = document.getElementById("btn-theme-light");
    var btnD = document.getElementById("btn-theme-dark");
    if (btnL && btnD) {
      btnL.classList.toggle("active", !isDark);
      btnD.classList.toggle("active", isDark);
    }
    if (headTwin) headTwin.applyTheme();
  }

  // --- FULLSCREEN ---
  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      var target = document.documentElement;
      if (target.requestFullscreen) target.requestFullscreen().catch(function () {});
    } else {
      if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
    }
  }

  function updateFullscreenIcon() {
    var btn = document.getElementById("fullscreen-btn");
    var icon = document.getElementById("fullscreen-icon");
    var isFs = !!document.fullscreenElement;
    if (btn) btn.setAttribute("data-tip", isFs ? "Exit Fullscreen (F)" : "Fullscreen (F)");
    if (icon) {
      icon.innerHTML = isFs
        ? '<polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line>'
        : '<polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line>';
    }
  }

  // --- EVENT LOG ---
  function escapeHtml(str) {
    return String(str || "").replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function addEvent(title, badgeText, badgeClass, details) {
    var ts = new Date().toTimeString().slice(0, 8);
    eventLog.unshift({
      time: ts,
      title: title,
      badgeText: badgeText,
      badgeClass: badgeClass,
      details: details,
    });
    if (eventLog.length > 50) eventLog.pop();
    try {
      localStorage.setItem("drowsy_event_log", JSON.stringify(eventLog));
    } catch (e) {}
    renderEventLog();
  }

  function renderEventLog() {
    var tbody = document.getElementById("event-log-tbody");
    var countBadge = document.getElementById("event-count-badge");
    if (countBadge) {
      countBadge.textContent = eventLog.length + (eventLog.length === 1 ? " event" : " events");
    }
    if (!tbody) return;
    if (eventLog.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="4" style="text-align:center; padding:24px; color:var(--ink-3);">Monitoring active — no drowsiness events logged yet.</td></tr>';
      return;
    }
    tbody.innerHTML = eventLog
      .map(function (ev) {
        return (
          "<tr>" +
          '<td class="mono">' + escapeHtml(ev.time) + "</td>" +
          "<td><strong>" + escapeHtml(ev.title) + "</strong></td>" +
          '<td><span class="badge ' + escapeHtml(ev.badgeClass || "") + '">' + escapeHtml(ev.badgeText) + "</span></td>" +
          '<td style="color:var(--ink-2);">' + escapeHtml(ev.details) + "</td>" +
          "</tr>"
        );
      })
      .join("");
  }

  // --- VIEW MODE SWITCHER (AR CAMERA | SPLIT 3D | 3D TWIN ONLY) ---
  function setViewMode(mode) {
    currentViewMode = mode;
    var frame = document.getElementById("hero-stage-frame");
    if (frame) {
      frame.classList.toggle("split-3d", mode === "split");
      frame.classList.toggle("twin-only", mode === "twin");
    }

    var mapNav = { camera: "nav-camera-btn", split: "nav-split-btn", twin: "nav-twin-btn" };
    var mapDock = { camera: "dock-camera-btn", split: "dock-split-btn", twin: "dock-twin-btn" };
    Object.keys(mapNav).forEach(function (k) {
      var nb = document.getElementById(mapNav[k]);
      var db = document.getElementById(mapDock[k]);
      if (nb) nb.classList.toggle("active", k === mode);
      if (db) db.classList.toggle("active", k === mode);
    });

    var resetBtn = document.getElementById("reset-3d-btn");
    if (resetBtn) resetBtn.style.display = mode === "camera" ? "none" : "inline-flex";

    if (mode !== "camera") {
      ensureHeadTwin();
      setTimeout(function () {
        if (headTwin) headTwin.resize();
      }, 60);
    }
    resizeArCanvas();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function ensureHeadTwin() {
    if (headTwin || !window.DriverHeadRenderer) return;
    headTwin = new window.DriverHeadRenderer("driver-3d-stage");
    headTwin.setDemoMode(demoMode);
  }

  // --- SCROLL-DRIVEN CINEMA FRAME SHRINK CHOREOGRAPHY ---
  function initScrollChoreography() {
    var frame = document.getElementById("hero-stage-frame");
    var hud = document.getElementById("studio-hud-layer");
    if (!frame || !hud) return;

    function onScroll() {
      var vh = window.innerHeight || 900;
      var p = Math.max(0, Math.min(1, window.scrollY / (vh * 0.72)));
      var scale = 1 - p * 0.2;
      var radius = p * 26;
      var opacity = 1 - p * 0.42;

      frame.style.transform = "scale(" + scale.toFixed(4) + ")";
      frame.style.borderRadius = radius.toFixed(1) + "px";
      frame.style.opacity = opacity.toFixed(3);
      frame.classList.toggle("shrunk", p > 0.08);

      hud.style.opacity = Math.max(0, 1 - p * 1.45).toFixed(3);
      hud.style.transform = "translateY(" + (-p * 28).toFixed(1) + "px)";

      var navAnalytics = document.getElementById("nav-analytics-btn");
      if (navAnalytics) navAnalytics.classList.toggle("active", p > 0.65);
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  // --- LIVE EAR OSCILLOSCOPE ---
  function drawOscilloscope(earThreshold, droopyThreshold) {
    var canvas = document.getElementById("ear-oscilloscope");
    if (!canvas) return;
    var ctx = canvas.getContext("2d");
    var w = canvas.width;
    var h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    var minEar = 0.08;
    var maxEar = 0.44;
    var thresh = earThreshold || 0.22;
    var droopyT = droopyThreshold || (thresh + 0.045);

    // Grid lines
    ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
    ctx.lineWidth = 1;
    [0.25, 0.5, 0.75].forEach(function (frac) {
      var gy = Math.round(h * frac) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    });

    // Amber dashed Mata Kuyu (Droopy Eye) threshold line
    var dy = h - ((droopyT - minEar) / (maxEar - minEar)) * h;
    ctx.strokeStyle = "rgba(245, 158, 11, 0.52)";
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(0, dy);
    ctx.lineTo(w, dy);
    ctx.stroke();

    // Red dashed hard-closed EAR threshold line
    var ty = h - ((thresh - minEar) / (maxEar - minEar)) * h;
    ctx.strokeStyle = "rgba(239, 68, 68, 0.65)";
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, ty);
    ctx.lineTo(w, ty);
    ctx.stroke();
    ctx.setLineDash([]);

    var lastVal = earHistory[earHistory.length - 1] || 0.30;
    var lineColor = lastVal < thresh ? "#ef4444" : lastVal < droopyT ? "#f59e0b" : "#10b981";

    var grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(
      0,
      lastVal < thresh
        ? "rgba(239,68,68,0.34)"
        : lastVal < droopyT
        ? "rgba(245,158,11,0.28)"
        : "rgba(16,185,129,0.28)"
    );
    grad.addColorStop(1, "rgba(16,185,129,0.0)");

    ctx.beginPath();
    for (var i = 0; i < earHistory.length; i++) {
      var x = (i / (earHistory.length - 1)) * w;
      var clamped = Math.max(minEar, Math.min(maxEar, earHistory[i]));
      var y = h - ((clamped - minEar) / (maxEar - minEar)) * h;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = "round";
    ctx.stroke();

    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
  }

  // --- SESSION TIMELINE CHART ---
  function drawTimelineChart(earThreshold) {
    var canvas = document.getElementById("session-timeline-chart");
    if (!canvas) return;
    var ctx = canvas.getContext("2d");
    var w = canvas.width;
    var h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
    ctx.lineWidth = 1;
    [0.2, 0.4, 0.6, 0.8].forEach(function (f) {
      var gy = Math.round(h * f) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    });

    if (timelineHistory.length < 2) {
      ctx.fillStyle = "rgba(148, 163, 184, 0.65)";
      ctx.font = "500 12px 'Plus Jakarta Sans', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Collecting live driver EAR telemetry...", w / 2, h / 2);
      return;
    }

    var minEar = 0.08;
    var maxEar = 0.44;
    var thresh = earThreshold || 0.22;
    var ty = h - ((thresh - minEar) / (maxEar - minEar)) * (h - 20) - 10;
    ctx.strokeStyle = "rgba(239, 68, 68, 0.46)";
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(0, ty);
    ctx.lineTo(w, ty);
    ctx.stroke();
    ctx.setLineDash([]);

    for (var i = 1; i < timelineHistory.length; i++) {
      var prev = timelineHistory[i - 1];
      var cur = timelineHistory[i];
      var x1 = ((i - 1) / (timelineHistory.length - 1)) * w;
      var x2 = (i / (timelineHistory.length - 1)) * w;
      var y1 = h - ((Math.max(minEar, Math.min(maxEar, prev.ear)) - minEar) / (maxEar - minEar)) * (h - 20) - 10;
      var y2 = h - ((Math.max(minEar, Math.min(maxEar, cur.ear)) - minEar) / (maxEar - minEar)) * (h - 20) - 10;

      var col =
        cur.level === "exceeded" || cur.level === "critical"
          ? "#ef4444"
          : cur.level === "warning"
          ? "#f59e0b"
          : "#10b981";
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }

  // ============================================================================
  // REAL-TIME HiDPI AR HUD RENDERER (60 FPS, EXACT object-fit: cover MAPPING)
  // ============================================================================
  function resizeArCanvas() {
    if (!arCanvas) return;
    var pane = document.getElementById("cameraPane");
    if (!pane) return;
    var rect = pane.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var targetW = Math.max(1, Math.round(rect.width * dpr));
    var targetH = Math.max(1, Math.round(rect.height * dpr));
    if (arCanvas.width !== targetW || arCanvas.height !== targetH) {
      arCanvas.width = targetW;
      arCanvas.height = targetH;
    }
  }

  function lerpPt(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  function lerpPts(prevArr, nextArr, t) {
    if (!prevArr || !nextArr || prevArr.length !== nextArr.length) return nextArr;
    var out = new Array(nextArr.length);
    for (var i = 0; i < nextArr.length; i++) {
      out[i] = lerpPt(prevArr[i], nextArr[i], t);
    }
    return out;
  }

  function getCoverTransform(paneW, paneH, frameSize) {
    var imgW = (videoFeed && videoFeed.naturalWidth) || (frameSize && frameSize.width) || 1280;
    var imgH = (videoFeed && videoFeed.naturalHeight) || (frameSize && frameSize.height) || 720;
    var scale = Math.max(paneW / imgW, paneH / imgH);
    var renderedW = imgW * scale;
    var renderedH = imgH * scale;
    var offsetX = (paneW - renderedW) * 0.5;
    var offsetY = (paneH - renderedH) * 0.5;
    return { offsetX: offsetX, offsetY: offsetY, renderedW: renderedW, renderedH: renderedH };
  }

  function projectPt(pt, tr) {
    var nx = isMirrored ? 1 - pt[0] : pt[0];
    var ny = pt[1];
    return [tr.offsetX + nx * tr.renderedW, tr.offsetY + ny * tr.renderedH];
  }

  function tracePolygon(ctx, pts, tr, closePath) {
    if (!pts || pts.length < 2) return;
    ctx.beginPath();
    for (var i = 0; i < pts.length; i++) {
      var p = projectPt(pts[i], tr);
      if (i === 0) ctx.moveTo(p[0], p[1]);
      else ctx.lineTo(p[0], p[1]);
    }
    if (closePath) ctx.closePath();
  }

  function drawArLoop() {
    requestAnimationFrame(drawArLoop);
    if (!arCtx || !arCanvas) return;

    resizeArCanvas();
    var w = arCanvas.width;
    var h = arCanvas.height;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    arCtx.clearRect(0, 0, w, h);

    if (!arEnabled || !latestData) return;

    var d = latestData;
    var rawAr = d.ar;
    if (!d.face_detected || !rawAr) {
      smoothAr = null;
      drawNoFaceReticle(arCtx, w, h, dpr);
      return;
    }

    // Smooth AR coordinates for silky 60fps HUD motion
    var alpha = 0.42;
    if (!smoothAr) {
      smoothAr = JSON.parse(JSON.stringify(rawAr));
    } else {
      smoothAr.oval = lerpPts(smoothAr.oval, rawAr.oval, alpha);
      smoothAr.left_eye = lerpPts(smoothAr.left_eye, rawAr.left_eye, alpha);
      smoothAr.right_eye = lerpPts(smoothAr.right_eye, rawAr.right_eye, alpha);
      smoothAr.left_brow = lerpPts(smoothAr.left_brow, rawAr.left_brow, alpha);
      smoothAr.right_brow = lerpPts(smoothAr.right_brow, rawAr.right_brow, alpha);
      smoothAr.mouth_outer = lerpPts(smoothAr.mouth_outer, rawAr.mouth_outer, alpha);
      smoothAr.mouth_inner = lerpPts(smoothAr.mouth_inner, rawAr.mouth_inner, alpha);
      smoothAr.nose = lerpPts(smoothAr.nose, rawAr.nose, alpha);
      smoothAr.left_iris = smoothAr.left_iris && rawAr.left_iris ? lerpPt(smoothAr.left_iris, rawAr.left_iris, alpha) : rawAr.left_iris;
      smoothAr.right_iris = smoothAr.right_iris && rawAr.right_iris ? lerpPt(smoothAr.right_iris, rawAr.right_iris, alpha) : rawAr.right_iris;
      if (rawAr.bbox && smoothAr.bbox) {
        for (var b = 0; b < 4; b++) smoothAr.bbox[b] += (rawAr.bbox[b] - smoothAr.bbox[b]) * alpha;
      } else {
        smoothAr.bbox = rawAr.bbox;
      }
      if (rawAr.axes && smoothAr.axes) {
        smoothAr.axes.origin = lerpPt(smoothAr.axes.origin, rawAr.axes.origin, alpha);
        smoothAr.axes.x = lerpPt(smoothAr.axes.x, rawAr.axes.x, alpha);
        smoothAr.axes.y = lerpPt(smoothAr.axes.y, rawAr.axes.y, alpha);
        smoothAr.axes.z = lerpPt(smoothAr.axes.z, rawAr.axes.z, alpha);
      } else {
        smoothAr.axes = rawAr.axes;
      }
    }

    var tr = getCoverTransform(w, h, d.frame_size);
    var lvl = d.alert_level || "normal";
    var primaryCol =
      lvl === "exceeded" || lvl === "critical"
        ? "#ef4444"
        : lvl === "warning"
        ? "#f59e0b"
        : "#10b981";
    var accentCol = lvl === "exceeded" ? "#ef4444" : "#38bdf8";

    var thresh = d.thresholds || {};
    var eyesLow = d.ear < (thresh.ear_threshold || 0.22);
    var eyesDroopy = !!d.eyes_droopy;
    var mouthHigh = d.mar > (thresh.mar_threshold || 0.42);

    arCtx.save();

    // 1. Subtle Holographic Face Oval & Eyebrow Curves
    if (arOpts.mesh) {
      arCtx.strokeStyle = lvl === "exceeded" ? "rgba(239, 68, 68, 0.34)" : "rgba(56, 189, 248, 0.28)";
      arCtx.lineWidth = 1.4 * dpr;
      tracePolygon(arCtx, smoothAr.oval, tr, true);
      arCtx.stroke();

      arCtx.strokeStyle = "rgba(148, 163, 184, 0.32)";
      arCtx.lineWidth = 1.2 * dpr;
      tracePolygon(arCtx, smoothAr.left_brow, tr, false);
      arCtx.stroke();
      tracePolygon(arCtx, smoothAr.right_brow, tr, false);
      arCtx.stroke();

      // Glowing Left & Right Eye Contours (Green = Alert, Amber = Droopy/Kuyu, Red = Closed)
      var eyeCol = eyesLow ? "#ef4444" : eyesDroopy ? "#f59e0b" : "#10b981";
      arCtx.save();
      arCtx.strokeStyle = eyeCol;
      arCtx.fillStyle = eyesLow
        ? "rgba(239, 68, 68, 0.28)"
        : eyesDroopy
        ? "rgba(245, 158, 11, 0.22)"
        : "rgba(16, 185, 129, 0.14)";
      arCtx.lineWidth = 2.0 * dpr;
      arCtx.shadowColor = eyeCol;
      arCtx.shadowBlur = 12 * dpr;

      tracePolygon(arCtx, smoothAr.left_eye, tr, true);
      arCtx.fill();
      arCtx.stroke();

      tracePolygon(arCtx, smoothAr.right_eye, tr, true);
      arCtx.fill();
      arCtx.stroke();
      arCtx.restore();

      // Iris Tracking Reticles
      [smoothAr.left_iris, smoothAr.right_iris].forEach(function (iris) {
        if (!iris) return;
        var ip = projectPt(iris, tr);
        arCtx.save();
        arCtx.strokeStyle = eyesLow ? "#fca5a5" : "#6ee7b7";
        arCtx.lineWidth = 1.5 * dpr;
        arCtx.beginPath();
        arCtx.arc(ip[0], ip[1], 5.5 * dpr, 0, Math.PI * 2);
        arCtx.stroke();
        arCtx.fillStyle = "#ffffff";
        arCtx.beginPath();
        arCtx.arc(ip[0], ip[1], 1.8 * dpr, 0, Math.PI * 2);
        arCtx.fill();
        arCtx.restore();
      });

      // Glowing Mouth Contours
      var mouthCol = mouthHigh ? "#f59e0b" : "#38bdf8";
      arCtx.save();
      arCtx.strokeStyle = mouthCol;
      arCtx.fillStyle = mouthHigh ? "rgba(245, 158, 11, 0.24)" : "rgba(56, 189, 248, 0.08)";
      arCtx.lineWidth = 1.8 * dpr;
      arCtx.shadowColor = mouthCol;
      arCtx.shadowBlur = 10 * dpr;
      tracePolygon(arCtx, smoothAr.mouth_outer, tr, true);
      arCtx.stroke();
      tracePolygon(arCtx, smoothAr.mouth_inner, tr, true);
      arCtx.fill();
      arCtx.stroke();
      arCtx.restore();
    }

    // 2. Futuristic ADAS Target-Lock Corner Brackets around Face
    var bx1, by1, bx2, by2;
    if (smoothAr.bbox) {
      var pTL = projectPt([smoothAr.bbox[0], smoothAr.bbox[1]], tr);
      var pBR = projectPt([smoothAr.bbox[2], smoothAr.bbox[3]], tr);
      bx1 = Math.min(pTL[0], pBR[0]) - 22 * dpr;
      bx2 = Math.max(pTL[0], pBR[0]) + 22 * dpr;
      by1 = Math.min(pTL[1], pBR[1]) - 26 * dpr;
      by2 = Math.max(pTL[1], pBR[1]) + 22 * dpr;

      if (arOpts.brackets) {
        var bw = bx2 - bx1;
        var bh = by2 - by1;
        var corner = Math.max(18 * dpr, Math.min(36 * dpr, bw * 0.16));

        arCtx.save();
        arCtx.strokeStyle = primaryCol;
        arCtx.lineWidth = 2.6 * dpr;
        arCtx.lineCap = "round";
        arCtx.shadowColor = primaryCol;
        arCtx.shadowBlur = 14 * dpr;

        // Top-Left
        arCtx.beginPath();
        arCtx.moveTo(bx1, by1 + corner);
        arCtx.lineTo(bx1, by1);
        arCtx.lineTo(bx1 + corner, by1);
        // Top-Right
        arCtx.moveTo(bx2 - corner, by1);
        arCtx.lineTo(bx2, by1);
        arCtx.lineTo(bx2, by1 + corner);
        // Bottom-Left
        arCtx.moveTo(bx1, by2 - corner);
        arCtx.lineTo(bx1, by2);
        arCtx.lineTo(bx1 + corner, by2);
        // Bottom-Right
        arCtx.moveTo(bx2 - corner, by2);
        arCtx.lineTo(bx2, by2);
        arCtx.lineTo(bx2, by2 - corner);
        arCtx.stroke();

        // Subtle side telemetry ruler ticks
        arCtx.shadowBlur = 0;
        arCtx.strokeStyle = "rgba(255, 255, 255, 0.25)";
        arCtx.lineWidth = 1.2 * dpr;
        for (var tk = 1; tk <= 4; tk++) {
          var tyPos = by1 + (bh * tk) / 5;
          arCtx.beginPath();
          arCtx.moveTo(bx1 - 6 * dpr, tyPos);
          arCtx.lineTo(bx1, tyPos);
          arCtx.moveTo(bx2, tyPos);
          arCtx.lineTo(bx2 + 6 * dpr, tyPos);
          arCtx.stroke();
        }
        arCtx.restore();
      }
    }

    // 3. 3D Head-Pose Orientation Axis projecting from Nose Tip
    if (arOpts.axes && smoothAr.axes) {
      var orig = projectPt(smoothAr.axes.origin, tr);
      var axX = projectPt(smoothAr.axes.x, tr);
      var axY = projectPt(smoothAr.axes.y, tr);
      var axZ = projectPt(smoothAr.axes.z, tr);

      arCtx.save();
      arCtx.lineCap = "round";

      // Subtle X & Y reference vectors
      arCtx.strokeStyle = "rgba(244, 63, 94, 0.55)";
      arCtx.lineWidth = 1.8 * dpr;
      arCtx.beginPath();
      arCtx.moveTo(orig[0], orig[1]);
      arCtx.lineTo(orig[0] + (axX[0] - orig[0]) * 0.45, orig[1] + (axX[1] - orig[1]) * 0.45);
      arCtx.stroke();

      arCtx.strokeStyle = "rgba(16, 185, 129, 0.55)";
      arCtx.beginPath();
      arCtx.moveTo(orig[0], orig[1]);
      arCtx.lineTo(orig[0] + (axY[0] - orig[0]) * 0.45, orig[1] + (axY[1] - orig[1]) * 0.45);
      arCtx.stroke();

      // Primary Gaze / Head Direction Beam (+Z)
      arCtx.strokeStyle = accentCol;
      arCtx.lineWidth = 2.6 * dpr;
      arCtx.shadowColor = accentCol;
      arCtx.shadowBlur = 12 * dpr;
      arCtx.beginPath();
      arCtx.moveTo(orig[0], orig[1]);
      arCtx.lineTo(axZ[0], axZ[1]);
      arCtx.stroke();

      // Tip target diamond
      arCtx.fillStyle = "#ffffff";
      arCtx.beginPath();
      arCtx.arc(axZ[0], axZ[1], 3.8 * dpr, 0, Math.PI * 2);
      arCtx.fill();
      arCtx.restore();
    }

    // 4. Radial On-Face Closure / Yawn / Nod Progress Ring (activates immediately when closing eyes!)
    var activeProg = Math.max(d.eye_progress || 0, d.yawn_progress || 0, d.nod_progress || 0);
    if (activeProg > 0.08 && smoothAr.axes) {
      var ringCenter = projectPt(smoothAr.axes.origin, tr);
      var ringR = 34 * dpr;
      arCtx.save();
      arCtx.strokeStyle = "rgba(15, 23, 42, 0.55)";
      arCtx.lineWidth = 5 * dpr;
      arCtx.beginPath();
      arCtx.arc(ringCenter[0], ringCenter[1], ringR, 0, Math.PI * 2);
      arCtx.stroke();

      var ringCol = activeProg >= 1.0 ? "#ef4444" : "#f59e0b";
      arCtx.strokeStyle = ringCol;
      arCtx.lineWidth = 5 * dpr;
      arCtx.lineCap = "round";
      arCtx.shadowColor = ringCol;
      arCtx.shadowBlur = 14 * dpr;
      arCtx.beginPath();
      arCtx.arc(ringCenter[0], ringCenter[1], ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, activeProg));
      arCtx.stroke();
      arCtx.restore();
    }

    // 5. Floating AR Biometric Callout Tags attached to Face Brackets
    if (arOpts.callouts && typeof bx2 === "number") {
      arCtx.save();
      var fontSize = Math.round(11 * dpr);
      arCtx.font = "700 " + fontSize + "px 'JetBrains Mono', monospace";

      var drawTag = function (anchorX, anchorY, label, value, color) {
        var text = label + " " + value;
        var padX = 8 * dpr;
        var tagH = 22 * dpr;
        var tw = arCtx.measureText(text).width + padX * 2;
        var tx = Math.min(w - tw - 12 * dpr, anchorX + 14 * dpr);
        var ty = anchorY - tagH * 0.5;

        // Leader line
        arCtx.strokeStyle = color;
        arCtx.lineWidth = 1.4 * dpr;
        arCtx.beginPath();
        arCtx.moveTo(anchorX, anchorY);
        arCtx.lineTo(tx, anchorY);
        arCtx.stroke();

        // Pill background
        arCtx.fillStyle = "rgba(10, 14, 22, 0.78)";
        arCtx.strokeStyle = color;
        arCtx.lineWidth = 1.2 * dpr;
        roundRect(arCtx, tx, ty, tw, tagH, 6 * dpr);
        arCtx.fill();
        arCtx.stroke();

        arCtx.fillStyle = "#f8fafc";
        arCtx.textBaseline = "middle";
        arCtx.fillText(text, tx + padX, anchorY + 0.5 * dpr);
      };

      drawTag(
        bx2,
        by1 + 26 * dpr,
        "EAR",
        d.ear.toFixed(2) + (eyesDroopy ? " DROOPY" : ""),
        eyesLow ? "#ef4444" : eyesDroopy ? "#f59e0b" : "#10b981"
      );
      drawTag(bx2, by1 + 56 * dpr, "MAR", d.mar.toFixed(2), mouthHigh ? "#f59e0b" : "#38bdf8");
      drawTag(bx2, by1 + 86 * dpr, "PITCH", (d.pitch >= 0 ? "+" : "") + d.pitch.toFixed(1) + "°", d.nod_progress > 0.3 ? "#ef4444" : "#38bdf8");

      // Top face lock header tag
      var hdr = "ID:DRIVER · " + d.state;
      var hw = arCtx.measureText(hdr).width + 16 * dpr;
      var hx = bx1;
      var hy = Math.max(82 * dpr, by1 - 28 * dpr);
      arCtx.fillStyle = "rgba(10, 14, 22, 0.80)";
      arCtx.strokeStyle = primaryCol;
      arCtx.lineWidth = 1.2 * dpr;
      roundRect(arCtx, hx, hy, hw, 20 * dpr, 6 * dpr);
      arCtx.fill();
      arCtx.stroke();
      arCtx.fillStyle = primaryCol;
      arCtx.textBaseline = "middle";
      arCtx.fillText(hdr, hx + 8 * dpr, hy + 10.5 * dpr);
      arCtx.restore();
    }

    // 6. Glowing AR Focus Score Bubble (100 = Optimal Focus -> 0 = Critical Fatigue)
    if (arOpts.scoreBubble && typeof bx1 === "number") {
      var fScore = typeof d.focus_score === "number" ? d.focus_score : 100;
      var fGrade = d.focus_grade || "OPTIMAL";
      var ivData = d.interval || {};
      var remSec = typeof ivData.remaining_sec === "number" ? Math.ceil(ivData.remaining_sec) : currentIntervalSec;
      var scoreCol = focusColor(fScore);

      var bRad = 34 * dpr;
      var cxB = Math.max(bRad + 16 * dpr, bx1 - bRad - 22 * dpr);
      var cyB = Math.max(118 * dpr, by1 + bRad + 10 * dpr);

      arCtx.save();

      // Leader connector from face target-lock bracket to AR Score Bubble
      arCtx.strokeStyle = scoreCol;
      arCtx.lineWidth = 1.5 * dpr;
      arCtx.beginPath();
      arCtx.moveTo(bx1, by1 + 26 * dpr);
      arCtx.lineTo(cxB + bRad, cyB);
      arCtx.stroke();

      // Frosted obsidian glass bubble disc
      arCtx.fillStyle = "rgba(10, 14, 22, 0.84)";
      arCtx.beginPath();
      arCtx.arc(cxB, cyB, bRad, 0, Math.PI * 2);
      arCtx.fill();

      // Subtle inner track ring
      arCtx.strokeStyle = "rgba(148, 163, 184, 0.24)";
      arCtx.lineWidth = 4.2 * dpr;
      arCtx.beginPath();
      arCtx.arc(cxB, cyB, bRad - 5 * dpr, 0, Math.PI * 2);
      arCtx.stroke();

      // Glowing radial focus score arc
      arCtx.strokeStyle = scoreCol;
      arCtx.lineWidth = 4.4 * dpr;
      arCtx.lineCap = "round";
      arCtx.shadowColor = scoreCol;
      arCtx.shadowBlur = 14 * dpr;
      arCtx.beginPath();
      arCtx.arc(
        cxB,
        cyB,
        bRad - 5 * dpr,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, fScore / 100)
      );
      arCtx.stroke();

      // Center Focus Score number + micro label
      arCtx.shadowBlur = 0;
      arCtx.fillStyle = "#f8fafc";
      arCtx.font = "800 " + Math.round(20 * dpr) + "px 'JetBrains Mono', monospace";
      arCtx.textAlign = "center";
      arCtx.textBaseline = "middle";
      arCtx.fillText(String(fScore), cxB, cyB - 4 * dpr);

      arCtx.fillStyle = scoreCol;
      arCtx.font = "700 " + Math.round(8.5 * dpr) + "px 'Plus Jakarta Sans', sans-serif";
      arCtx.fillText("FOCUS", cxB, cyB + 13 * dpr);

      // Floating Grade + Interval Countdown pill beneath the bubble
      var pillTxt = fGrade + " · " + remSec + "s";
      arCtx.font = "700 " + Math.round(9.5 * dpr) + "px 'JetBrains Mono', monospace";
      var pw = arCtx.measureText(pillTxt).width + 14 * dpr;
      var ph = 18 * dpr;
      var px = Math.max(10 * dpr, cxB - pw * 0.5);
      var py = cyB + bRad + 6 * dpr;
      arCtx.fillStyle = "rgba(10, 14, 22, 0.84)";
      arCtx.strokeStyle = scoreCol;
      arCtx.lineWidth = 1.2 * dpr;
      roundRect(arCtx, px, py, pw, ph, 9 * dpr);
      arCtx.fill();
      arCtx.stroke();
      arCtx.fillStyle = "#f8fafc";
      arCtx.textAlign = "center";
      arCtx.fillText(pillTxt, px + pw * 0.5, py + ph * 0.5 + 0.5 * dpr);

      arCtx.restore();
    }

    arCtx.restore();
  }

  function focusColor(score) {
    if (score >= 80) return "#10b981";
    if (score >= 60) return "#3b82f6";
    if (score >= 40) return "#f59e0b";
    return "#ef4444";
  }

  function focusBadgeClass(score) {
    if (score >= 80) return "badge-bio";
    if (score >= 60) return "badge-accent";
    if (score >= 40) return "badge-warn";
    return "badge-danger";
  }

  // --- INTERVAL FOCUS SCORE HISTORY CHART (BARS + TREND LINE) ---
  function drawFocusIntervalChart(history, liveScore, windowSec) {
    var canvas = document.getElementById("focus-interval-chart");
    if (!canvas) return;
    var ctx = canvas.getContext("2d");
    var w = canvas.width;
    var h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    var padL = 42;
    var padR = 18;
    var padT = 18;
    var padB = 28;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;

    // Horizontal grid & threshold lines (80 Optimal, 60 Mild, 40 Drowsy)
    var yFor = function (val) {
      return padT + (1 - Math.max(0, Math.min(100, val)) / 100) * plotH;
    };

    [100, 80, 60, 40, 20, 0].forEach(function (v) {
      var gy = Math.round(yFor(v)) + 0.5;
      ctx.strokeStyle =
        v === 80
          ? "rgba(16, 185, 129, 0.30)"
          : v === 40
          ? "rgba(239, 68, 68, 0.36)"
          : "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 1;
      if (v === 80 || v === 40) ctx.setLineDash([5, 5]);
      else ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(w - padR, gy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = "rgba(148, 163, 184, 0.72)";
      ctx.font = "600 11px 'JetBrains Mono', monospace";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(String(v), padL - 8, gy);
    });

    // Combine completed intervals + current live bar
    var items = (history || []).slice(-18).map(function (r) {
      return { score: r.focus_score, label: r.time.slice(0, 5), isLive: false };
    });
    items.push({ score: liveScore, label: "LIVE (" + windowSec + "s)", isLive: true });

    var count = items.length;
    var slotW = plotW / Math.max(count, 6);
    var barW = Math.max(16, Math.min(46, slotW * 0.56));
    var points = [];

    for (var i = 0; i < count; i++) {
      var it = items[i];
      var cx = padL + slotW * (i + 0.5);
      var topY = yFor(it.score);
      var barH = Math.max(4, padT + plotH - topY);
      var col = focusColor(it.score);

      var grad = ctx.createLinearGradient(0, topY, 0, padT + plotH);
      grad.addColorStop(0, it.isLive ? col + "bb" : col + "e6");
      grad.addColorStop(1, col + "22");

      ctx.save();
      ctx.fillStyle = grad;
      roundRect(ctx, cx - barW * 0.5, topY, barW, barH, 6);
      ctx.fill();
      if (it.isLive) {
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        roundRect(ctx, cx - barW * 0.5, topY, barW, barH, 6);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();

      // Score value above bar
      ctx.fillStyle = col;
      ctx.font = "700 11px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(String(it.score), cx, topY - 4);

      // X-axis label
      ctx.fillStyle = it.isLive ? "#f8fafc" : "rgba(148, 163, 184, 0.78)";
      ctx.font = (it.isLive ? "700 " : "500 ") + "10.5px 'JetBrains Mono', monospace";
      ctx.textBaseline = "top";
      ctx.fillText(it.label, cx, padT + plotH + 8);

      points.push([cx, topY]);
    }

    // Smooth glowing trend line connecting interval tops
    if (points.length >= 2) {
      ctx.save();
      ctx.strokeStyle = "rgba(241, 245, 249, 0.72)";
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.beginPath();
      for (var p = 0; p < points.length; p++) {
        if (p === 0) ctx.moveTo(points[p][0], points[p][1]);
        else ctx.lineTo(points[p][0], points[p][1]);
      }
      ctx.stroke();
      points.forEach(function (pt, idx) {
        ctx.fillStyle = focusColor(items[idx].score);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();
    }
  }

  function renderIntervalTable(history, windowSec) {
    var tbody = document.getElementById("interval-log-tbody");
    var badge = document.getElementById("interval-count-badge");
    var tblBadge = document.getElementById("interval-table-badge");
    var avgEl = document.getElementById("kpi-avg-focus");

    var list = history || [];
    if (badge) badge.textContent = list.length + (list.length === 1 ? " interval" : " intervals");
    if (tblBadge) tblBadge.textContent = windowSec + "s Window";

    if (avgEl) {
      if (list.length > 0) {
        var sum = list.reduce(function (acc, r) { return acc + (r.focus_score || 0); }, 0);
        var avg = Math.round(sum / list.length);
        avgEl.innerHTML = avg + '<span style="font-size:15px; color:var(--ink-3);">/100</span>';
        avgEl.style.color = focusColor(avg);
      } else {
        avgEl.innerHTML = '--<span style="font-size:15px; color:var(--ink-3);">/100</span>';
        avgEl.style.color = "var(--accent)";
      }
    }

    if (!tbody) return;
    if (list.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="10" style="text-align:center; padding:24px; color:var(--ink-3);">First focus evaluation will appear once the current ' +
        escapeHtml(windowSec) +
        "s interval finishes...</td></tr>";
      return;
    }

    tbody.innerHTML = list
      .slice()
      .reverse()
      .map(function (r) {
        var col = focusColor(r.focus_score);
        var eyeOpenPct = typeof r.avg_eye_open_pct === "number" ? r.avg_eye_open_pct : Math.min(100, Math.round(((r.avg_ear || 0.30) / 0.30) * 100));
        return (
          "<tr>" +
          '<td class="mono">#' + escapeHtml(r.seq) + "</td>" +
          '<td class="mono">' + escapeHtml(r.time) + "</td>" +
          '<td class="mono">' + escapeHtml(r.window_sec) + "s</td>" +
          '<td class="mono"><strong style="color:' + col + '; font-size:14px;">' + escapeHtml(r.focus_score) + '/100</strong></td>' +
          '<td><span class="badge ' + focusBadgeClass(r.focus_score) + '">' + escapeHtml(r.grade) + "</span></td>" +
          '<td class="mono"><strong>' + escapeHtml(eyeOpenPct) + '%</strong> <span style="color:var(--ink-3);">(' + Number(r.avg_ear || 0).toFixed(3) + ")</span></td>" +
          '<td class="mono">' + Number(r.droopy_pct || 0).toFixed(1) + "% / " + Number(r.perclos || 0).toFixed(1) + "%</td>" +
          '<td class="mono" style="color:' + ((r.yawn_events || 0) > 0 ? "var(--warn)" : "var(--ink-2)") + '; font-weight:700;">' + escapeHtml(r.yawn_events || 0) + "</td>" +
          '<td class="mono" style="color:' + ((r.nod_events || 0) > 0 ? "var(--accent)" : "var(--ink-2)") + '; font-weight:700;">' + escapeHtml(r.nod_events || 0) + "</td>" +
          '<td class="mono" style="color:' + ((r.eye_events || 0) > 0 ? "var(--danger)" : "var(--ink-2)") + '; font-weight:700;">' + escapeHtml(r.eye_events || 0) + "</td>" +
          "</tr>"
        );
      })
      .join("");
  }

  function drawNoFaceReticle(ctx, w, h, dpr) {
    var cx = w * 0.5;
    var cy = h * 0.5;
    var r = 95 * dpr;
    ctx.save();
    ctx.strokeStyle = "rgba(245, 158, 11, 0.55)";
    ctx.lineWidth = 2 * dpr;
    ctx.setLineDash([8 * dpr, 8 * dpr]);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = "700 " + Math.round(12 * dpr) + "px 'JetBrains Mono', monospace";
    ctx.fillStyle = "rgba(245, 158, 11, 0.92)";
    ctx.textAlign = "center";
    ctx.fillText("SCANNING FOR DRIVER FACE...", cx, cy + r + 24 * dpr);
    ctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  // ============================================================================
  // SYNC DASHBOARD UI WITH LIVE TELEMETRY
  // ============================================================================
  function formatDuration(sec) {
    var s = Math.max(0, Math.floor(sec || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? "0" : "") + m + ":" + (r < 10 ? "0" : "") + r;
  }

  function updateUI(d) {
    if (!d) return;
    latestData = d;

    var lvl = d.alert_level || "normal";
    var isDanger = lvl === "exceeded" || lvl === "critical";
    var isWarn = lvl === "warning";
    var thresh = d.thresholds || {};
    var earThresh = thresh.ear_threshold || 0.22;
    var marThresh = thresh.mar_threshold || 0.42;
    var pitchThresh = thresh.pitch_threshold || 18.0;

    // Stream status pill (subtle FPS + Pi 5 CPU temp)
    var camDot = document.getElementById("cam-dot");
    var camTxt = document.getElementById("streamStatusText");
    var fpsTag = document.getElementById("streamFpsTag");
    var tempTag = document.getElementById("streamTempTag");
    if (camDot) camDot.className = "status-dot " + (d.face_detected ? (isDanger ? "danger" : "online") : "warn");
    if (camTxt) camTxt.textContent = demoMode ? "Demo Simulation" : d.face_detected ? "Pi 5 Live · Face Locked" : "Pi 5 Live · Scanning";
    if (fpsTag) fpsTag.textContent = (d.fps || 0).toFixed(1) + " FPS";
    if (tempTag && typeof d.pi_temp_c === "number") {
      tempTag.textContent = d.pi_temp_c.toFixed(0) + "°C";
      tempTag.style.color = d.pi_temp_c >= 75 ? "#f87171" : d.pi_temp_c >= 65 ? "#fbbf24" : "#cbd5e1";
      var rpmInfo = typeof d.pi_fan_rpm === "number" ? " · Fan " + d.pi_fan_rpm + " RPM" : "";
      tempTag.title = "Pi 5 CPU " + d.pi_temp_c.toFixed(1) + "°C" + rpmInfo;
    }

    // Edge strobe & Center AR Alert Banner
    var edgeGlow = document.getElementById("alertEdgeGlow");
    var centerBanner = document.getElementById("arCenterAlert");
    var centerBannerTxt = document.getElementById("arCenterAlertText");
    if (edgeGlow) edgeGlow.classList.toggle("active", lvl === "exceeded");
    if (centerBanner && centerBannerTxt) {
      var hasAlerts = d.alerts && d.alerts.length > 0;
      centerBanner.classList.toggle("show", hasAlerts);
      centerBanner.classList.toggle("warn-banner", hasAlerts && lvl !== "exceeded");
      if (hasAlerts) centerBannerTxt.textContent = d.alerts.join(" · ");
    }

    // Header Buzzer Chip & 3-Tier Status Badge
    var hDot = document.getElementById("header-buzzer-dot");
    var hTxt = document.getElementById("header-buzzer-text");
    var bBadge = document.getElementById("buzzerBadge");
    var modalBSub = document.getElementById("modal-buzzer-sub");
    var bTier = typeof d.buzzer_tier === "number" ? d.buzzer_tier : 0;
    var bMode = d.buzzer_mode || "IDLE";

    if (hDot && hTxt) {
      if (bMode === "CRITICAL" || bMode === "TEST") {
        hDot.className = "status-dot danger";
        hTxt.textContent = "GPIO26 · CRITICAL";
      } else if (bMode === "FATIGUE") {
        hDot.className = "status-dot warn";
        hTxt.textContent = "GPIO26 · FATIGUE PULSE";
      } else if (!d.buzzer_available) {
        hDot.className = "status-dot warn";
        hTxt.textContent = "Pi 5 · Audio Only";
      } else if (d.buzzer_enabled) {
        hDot.className = "status-dot online";
        hTxt.textContent = bMode === "VISUAL" ? "GPIO26 · Visual Cue" : "GPIO26 · Armed";
      } else {
        hDot.className = "status-dot offline";
        hTxt.textContent = "GPIO26 · Muted";
      }
    }
    if (bBadge) {
      bBadge.textContent =
        bMode === "CRITICAL"
          ? "CRITICAL ALARM"
          : bMode === "FATIGUE"
          ? "FATIGUE PULSE"
          : bMode === "VISUAL"
          ? "Visual Only"
          : d.buzzer_enabled
          ? "3-Tier Armed"
          : "Buzzer Muted";
      bBadge.className =
        "badge " +
        (bMode === "CRITICAL"
          ? "badge-danger"
          : bMode === "FATIGUE" || bMode === "VISUAL"
          ? "badge-warn"
          : d.buzzer_enabled
          ? "badge-bio"
          : "");
    }
    if (modalBSub) {
      modalBSub.textContent = d.buzzer_available
        ? "GPIO 26 (Pin 37) active-high hardware buzzer detected."
        : "No GPIO buzzer detected — browser audio alerts active.";
    }

    // Left Bubble 1: Driver Status Hero
    var stateEl = document.getElementById("driverStateLabel");
    var cardEl = document.getElementById("statusCard");
    var badgeEl = document.getElementById("alertLevelBadge");
    var msgEl = document.getElementById("alertMessage");

    if (stateEl) {
      stateEl.textContent = d.state || "ALERT";
      stateEl.className =
        "driver-state-hero " +
        (isDanger ? "danger" : isWarn ? "warning" : d.face_detected ? "alert" : "waiting");
    }
    if (cardEl) {
      cardEl.className =
        "hud-bubble" +
        (lvl === "exceeded" ? " state-exceeded" : lvl === "critical" ? " state-critical" : lvl === "warning" ? " state-warning" : "");
    }
    if (badgeEl) {
      badgeEl.textContent =
        lvl === "exceeded" ? "Critical Alert" : lvl === "critical" ? "Fatigue Alert" : lvl === "warning" ? "Watch" : "Attentive";
      badgeEl.className =
        "badge " + (isDanger ? "badge-danger" : isWarn ? "badge-warn" : "badge-bio");
    }
    if (msgEl) msgEl.textContent = d.alert_message || "";

    // Radial Focus Score Ring — ALWAYS dedicated to Focus Quality (never hijacked by Hold %)
    var ringFill = document.getElementById("safetyRingFill");
    var ringVal = document.getElementById("ringCenterVal");
    var ringCap = document.getElementById("ringCenterCaption");
    var maxHold = Math.max(d.eye_progress || 0, d.yawn_progress || 0, d.nod_progress || 0);
    var focusScore = typeof d.focus_score === "number" ? d.focus_score : (typeof d.alertness_score === "number" ? d.alertness_score : 100);
    var iv = d.interval || {};
    var windowSec = iv.window_sec || thresh.interval_seconds || 30;
    currentIntervalSec = windowSec;

    if (ringFill && ringVal && ringCap) {
      ringFill.setAttribute("stroke-dashoffset", (CIRCUMFERENCE * (1 - focusScore / 100)).toFixed(1));
      ringFill.style.stroke = focusColor(focusScore);
      ringVal.textContent = String(focusScore);
      ringCap.textContent = "Focus";
    }

    // Show active trigger hold duration cleanly in badge when charging
    if (badgeEl && maxHold > 0.14) {
      if (d.eye_progress >= maxHold) {
        badgeEl.textContent = "Eyes " + (d.eye_closed_sec || 0).toFixed(1) + "s";
      } else if (d.yawn_progress >= maxHold) {
        badgeEl.textContent = "Yawn " + (d.yawn_sec || 0).toFixed(1) + "s";
      } else {
        badgeEl.textContent = "Nod " + (d.nod_sec || 0).toFixed(1) + "s";
      }
    }

    // Interval Countdown, Progress Bar & Current Window Breakdown in Left Bubble 1
    var ivCd = document.getElementById("hudIntervalCountdown");
    var ivBar = document.getElementById("hudIntervalBar");
    if (ivCd) {
      var rem = typeof iv.remaining_sec === "number" ? Math.ceil(iv.remaining_sec) : windowSec;
      ivCd.textContent = rem + "s";
    }
    if (ivBar) {
      ivBar.style.width = Math.round((iv.progress || 0) * 100) + "%";
    }
    var wEye = document.getElementById("winEyeOpen");
    var wYawn = document.getElementById("winYawns");
    var wNod = document.getElementById("winNods");
    var wShut = document.getElementById("winShut");
    if (wEye) {
      var openPct = typeof iv.avg_eye_open_pct === "number" ? iv.avg_eye_open_pct : 100;
      wEye.textContent = openPct + "%";
      wEye.style.color = openPct >= 86 ? "var(--bio)" : openPct >= 72 ? "var(--warn)" : "var(--danger)";
    }
    if (wYawn) wYawn.textContent = iv.yawn_events || 0;
    if (wNod) wNod.textContent = iv.nod_events || 0;
    if (wShut) wShut.textContent = iv.eye_events || 0;

    // Sync active HUD interval button
    document.querySelectorAll("[data-interval]").forEach(function (b) {
      b.classList.toggle("active", parseInt(b.getAttribute("data-interval"), 10) === windowSec);
    });

    // Update Interval History Chart & Table
    var ivHist = Array.isArray(iv.history) ? iv.history : [];
    latestIntervalHistory = ivHist;
    drawFocusIntervalChart(ivHist, focusScore, windowSec);
    renderIntervalTable(ivHist, windowSec);

    if (typeof iv.eval_seq === "number" && iv.eval_seq > lastEvalSeq && iv.last_record) {
      lastEvalSeq = iv.eval_seq;
      var lr = iv.last_record;
      showToast(
        "Interval #" + lr.seq + " (" + lr.window_sec + "s): Focus " + lr.focus_score + "/100 (" + lr.grade + ")",
        lr.focus_score >= 60 ? "success" : "error"
      );
      addEvent(
        "Focus Interval #" + lr.seq + " (" + lr.window_sec + "s)",
        lr.focus_score + "/100 · " + lr.grade,
        focusBadgeClass(lr.focus_score),
        "PERCLOS " + lr.perclos + "% · Avg EAR " + lr.avg_ear + " · Eye/Yawn/Nod: " + lr.eye_events + "/" + lr.yawn_events + "/" + lr.nod_events
      );
    }

    var perclosEl = document.getElementById("hudPerclos");
    var droopyEl = document.getElementById("hudDroopyPct");
    var headSumEl = document.getElementById("hudHeadSummary");
    if (perclosEl) {
      perclosEl.textContent = (d.perclos || 0).toFixed(1) + "%";
      perclosEl.style.color = (d.perclos || 0) > 20 ? "var(--danger)" : (d.perclos || 0) > 10 ? "var(--warn)" : "var(--ink)";
    }
    if (droopyEl) {
      droopyEl.textContent = (d.droopy_pct || 0).toFixed(1) + "%";
      droopyEl.style.color = (d.droopy_pct || 0) > 40 ? "var(--danger)" : (d.droopy_pct || 0) > 18 ? "var(--warn)" : "var(--bio)";
    }
    if (headSumEl) {
      headSumEl.textContent = "Yaw " + (d.yaw || 0).toFixed(0) + "° · Roll " + (d.roll || 0).toFixed(0) + "°";
    }

    // Calibration overlay sync
    var calOverlay = document.getElementById("calOverlay");
    if (d.calibrating) {
      var pct = Math.round((d.calibration_progress || 0) * 100);
      calOverlay.classList.add("active");
      document.getElementById("calText").textContent = "Calibrating " + pct + "%";
      document.getElementById("calProgressBar").style.width = pct + "%";
      lastWasCalibrating = true;
    } else {
      calOverlay.classList.remove("active");
      if (lastWasCalibrating) {
        lastWasCalibrating = false;
        showToast("Driver baseline calibrated! EAR < " + earThresh.toFixed(2), "success");
        addEvent("Baseline Calibrated", "Locked", "badge-bio", "EAR threshold auto-tuned to " + earThresh.toFixed(3));
        syncModalSliders(thresh);
      }
    }

    // Left Bubble 2: Session Counters
    var sess = d.session || {};
    var durStr = formatDuration(sess.duration_sec || 0);
    document.getElementById("hudSessionDuration").textContent = durStr;
    document.getElementById("hudBlinkCount").textContent = sess.blink_count || 0;
    document.getElementById("hudYawnCount").textContent = sess.yawn_count || 0;
    document.getElementById("hudAlertCount").textContent = sess.drowsy_alert_count || 0;

    // Right Bubble 3: EAR Oscilloscope
    var earVal = d.ear || 0;
    var droopyThresh = d.droopy_threshold || (earThresh + 0.045);
    var oscBadge = document.getElementById("oscEarBadge");
    if (oscBadge) {
      oscBadge.textContent = earVal.toFixed(3);
      oscBadge.className = "badge mono " + (earVal < earThresh ? "badge-danger" : earVal < droopyThresh ? "badge-warn" : "badge-bio");
    }
    var mPill = document.getElementById("metricPill");
    if (mPill) {
      mPill.textContent =
        "L: " + (d.left_ear || 0).toFixed(2) +
        " · R: " + (d.right_ear || 0).toFixed(2) +
        " · Droopy <" + droopyThresh.toFixed(2) +
        " · Shut <" + earThresh.toFixed(2);
    }

    if (d.face_detected) {
      earHistory.push(earVal);
      if (earHistory.length > 84) earHistory.shift();
      timelineHistory.push({ ear: earVal, level: lvl });
      if (timelineHistory.length > 160) timelineHistory.shift();
    }
    drawOscilloscope(earThresh, droopyThresh);
    drawTimelineChart(earThresh);

    // Right Bubble 4: Biometric Bars
    var earPct = Math.max(4, Math.min(100, (earVal / 0.38) * 100));
    document.getElementById("bioEarText").textContent = earVal.toFixed(3) + (d.eyes_droopy ? " (Droopy)" : "");
    var earBar = document.getElementById("bioEarBar");
    earBar.style.width = earPct + "%";
    earBar.className = "progress-fill " + (earVal < earThresh ? "danger" : earVal < droopyThresh ? "warn" : "bio");

    var marVal = d.mar || 0;
    var marPct = Math.max(4, Math.min(100, (marVal / 0.68) * 100));
    document.getElementById("bioMarText").textContent = marVal.toFixed(3);
    var marBar = document.getElementById("bioMarBar");
    marBar.style.width = marPct + "%";
    marBar.className = "progress-fill " + (marVal > marThresh ? "danger" : marVal > marThresh * 0.8 ? "warn" : "");

    var pitchVal = d.pitch || 0;
    var pitchPct = Math.max(4, Math.min(100, (Math.abs(pitchVal) / 35.0) * 100));
    document.getElementById("bioPitchText").textContent = (pitchVal >= 0 ? "+" : "") + pitchVal.toFixed(1) + "°";
    var pitchBar = document.getElementById("bioPitchBar");
    pitchBar.style.width = pitchPct + "%";
    pitchBar.className = "progress-fill " + (pitchVal > pitchThresh ? "danger" : pitchVal > pitchThresh * 0.72 ? "warn" : "");

    // Analytics Sheet Mini Bar & KPIs
    document.getElementById("miniState").textContent = d.state || "ALERT";
    document.getElementById("miniStateDot").className = "kinetic-dot " + (isDanger ? "danger" : isWarn ? "warn" : "bio");
    document.getElementById("miniEar").textContent = earVal.toFixed(3);
    document.getElementById("miniMar").textContent = marVal.toFixed(3);
    document.getElementById("miniPitch").textContent = pitchVal.toFixed(1) + "°";
    document.getElementById("miniScore").textContent = focusScore + "/100";
    document.getElementById("miniScore").style.color = focusColor(focusScore);
    var miniWin = document.getElementById("miniWindow");
    if (miniWin) miniWin.textContent = windowSec + "s";
    document.getElementById("miniFps").textContent = (d.fps || 0).toFixed(1);
    var miniTemp = document.getElementById("miniTemp");
    if (miniTemp && typeof d.pi_temp_c === "number") {
      miniTemp.textContent = d.pi_temp_c.toFixed(1) + "°C";
      miniTemp.style.color = d.pi_temp_c >= 75 ? "var(--danger)" : d.pi_temp_c >= 65 ? "var(--warn)" : "var(--ink)";
    }

    document.getElementById("kpi-score").innerHTML = focusScore + '<span style="font-size:15px; color:var(--ink-3);">/100</span>';
    document.getElementById("kpi-score").style.color = focusColor(focusScore);
    document.getElementById("kpi-alerts").textContent = sess.drowsy_alert_count || 0;
    document.getElementById("kpi-yawns").textContent = sess.yawn_count || 0;
    document.getElementById("kpi-nods").textContent = sess.nod_count || 0;
    document.getElementById("kpi-blinks").textContent = sess.blink_count || 0;
    document.getElementById("kpi-duration").textContent = durStr;

    var af = sess.alert_frames || 0;
    var wf = sess.warning_frames || 0;
    var df = sess.drowsy_frames || 0;
    var tf = af + wf + df;
    if (tf > 0) {
      var ap = Math.round((af / tf) * 100);
      var wp = Math.round((wf / tf) * 100);
      var dp = Math.max(0, 100 - ap - wp);
      document.getElementById("dist-alert-pct").textContent = ap + "%";
      document.getElementById("dist-alert-bar").style.width = ap + "%";
      document.getElementById("dist-warn-pct").textContent = wp + "%";
      document.getElementById("dist-warn-bar").style.width = wp + "%";
      document.getElementById("dist-drowsy-pct").textContent = dp + "%";
      document.getElementById("dist-drowsy-bar").style.width = dp + "%";
    }

    // Event Logging & Browser Audio Alarm on active alerts
    var alertSig = (d.alerts || []).join("|");
    if (alertSig && alertSig !== lastAlertSignature) {
      addEvent(
        d.alerts[0],
        lvl === "exceeded" ? "CRITICAL" : "FATIGUE",
        lvl === "exceeded" ? "badge-danger" : "badge-warn",
        "EAR " + earVal.toFixed(3) + " · MAR " + marVal.toFixed(3) + " · Pitch " + pitchVal.toFixed(1) + "°"
      );
    }
    lastAlertSignature = alertSig;

    // 3-Tier Browser Audio Escalation (matches GPIO 26 physical buzzer behavior!)
    //   Tier 3 (CRITICAL): Urgent rapid square-wave double alarm
    //   Tier 2 (FATIGUE):  Polite intermittent sine-wave warning chime every 4s
    //   Tier 1 (VISUAL):   Silent (single isolated yawn / early droop — visual HUD only!)
    var nowMs = Date.now();
    if (bTier === 3 && bMode !== "TEST") {
      if (nowMs - lastAlarmBeep > 1350) {
        lastAlarmBeep = nowMs;
        playBeep(960, 0.16, "square");
        setTimeout(function () {
          playBeep(720, 0.22, "square");
        }, 210);
      }
    } else if (bTier === 2) {
      if (nowMs - lastAlarmBeep > 4000) {
        lastAlarmBeep = nowMs;
        playBeep(660, 0.14, "sine");
        setTimeout(function () {
          playBeep(540, 0.16, "sine");
        }, 240);
      }
    }

    // Drive 3D Head-Pose Digital Twin
    if (headTwin) {
      headTwin.setTelemetry(d);
    }
  }

  // --- SSE TELEMETRY STREAM ---
  function connectTelemetryStream() {
    if (eventSource) {
      try { eventSource.close(); } catch (e) {}
    }
    eventSource = new EventSource("/api/stream");
    eventSource.onmessage = function (ev) {
      if (demoMode) return;
      try {
        var data = JSON.parse(ev.data);
        updateUI(data);
      } catch (e) {}
    };
    eventSource.onerror = function () {
      if (!demoMode) {
        var camDot = document.getElementById("cam-dot");
        var camTxt = document.getElementById("streamStatusText");
        if (camDot) camDot.className = "status-dot danger";
        if (camTxt) camTxt.textContent = "Reconnecting to Pi 5...";
      }
    };
  }

  // --- DEMO SIMULATION MODE ---
  function buildDemoFaceAr(ear, mar, pitch, yaw) {
    var cx = 0.5 + yaw * 0.002;
    var cy = 0.47 + pitch * 0.002;
    var rx = 0.13;
    var ry = 0.23;

    var oval = [];
    for (var i = 0; i < 28; i++) {
      var a = (i / 28) * Math.PI * 2;
      oval.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
    }

    var makeEye = function (ex) {
      var ey = cy - 0.04;
      var eh = Math.max(0.004, ear * 0.065);
      var ew = 0.032;
      var pts = [];
      for (var k = 0; k < 12; k++) {
        var a = (k / 12) * Math.PI * 2;
        pts.push([ex + Math.cos(a) * ew, ey + Math.sin(a) * eh]);
      }
      return pts;
    };

    var mh = Math.max(0.007, mar * 0.065);
    var mouthOuter = [];
    var mouthInner = [];
    for (var m = 0; m < 14; m++) {
      var am = (m / 14) * Math.PI * 2;
      mouthOuter.push([cx + Math.cos(am) * 0.045, cy + 0.10 + Math.sin(am) * (mh + 0.008)]);
      mouthInner.push([cx + Math.cos(am) * 0.034, cy + 0.10 + Math.sin(am) * mh]);
    }

    return {
      bbox: [cx - rx, cy - ry, cx + rx, cy + ry],
      oval: oval,
      left_eye: makeEye(cx - 0.048),
      right_eye: makeEye(cx + 0.048),
      left_iris: [cx - 0.048, cy - 0.04],
      right_iris: [cx + 0.048, cy - 0.04],
      left_brow: [[cx - 0.075, cy - 0.08], [cx - 0.045, cy - 0.09], [cx - 0.02, cy - 0.08]],
      right_brow: [[cx + 0.02, cy - 0.08], [cx + 0.045, cy - 0.09], [cx + 0.075, cy - 0.08]],
      mouth_outer: mouthOuter,
      mouth_inner: mouthInner,
      nose: [[cx, cy - 0.04], [cx, cy + 0.03]],
      axes: {
        origin: [cx, cy + 0.02],
        x: [cx + 0.09, cy + 0.02],
        y: [cx, cy - 0.09],
        z: [cx + yaw * 0.004, cy + 0.02 + pitch * 0.005],
      },
    };
  }

  function toggleDemoMode() {
    demoMode = !demoMode;
    var btn = document.getElementById("demo-toggle-btn");
    if (btn) {
      btn.textContent = demoMode ? "Stop Demo" : "Demo Mode";
      btn.classList.toggle("active", demoMode);
    }

    if (demoMode) {
      if (currentViewMode === "camera") setViewMode("split");
      ensureHeadTwin();
      if (headTwin) headTwin.setDemoMode(true);
      showToast("Demo simulation active — showcasing AR HUD & 3D Head Twin.", "info");
      demoTimer = setInterval(function () {
        demoClock += 0.12;
        var phase = (demoClock % 12) / 12;
        var drowsy = phase > 0.62 && phase < 0.85;
        var yawning = phase > 0.30 && phase < 0.48;
        var ear = drowsy ? 0.15 : 0.31 + Math.sin(demoClock * 2.1) * 0.015;
        var mar = yawning ? 0.74 : 0.14 + Math.abs(Math.sin(demoClock)) * 0.04;
        var pitch = drowsy ? 22.0 : Math.sin(demoClock * 0.8) * 5.0;
        var yaw = Math.sin(demoClock * 0.6) * 14.0;
        var roll = Math.cos(demoClock * 0.5) * 4.5;
        var alerts = drowsy ? ["DROWSY: EYES CLOSED!"] : yawning ? ["FATIGUE: YAWNING!"] : [];

        updateUI({
          fps: 24.5,
          face_detected: true,
          state: drowsy ? "EYES CLOSED" : yawning ? "YAWNING" : "ALERT",
          alert_level: drowsy ? "exceeded" : yawning ? "critical" : "normal",
          alerts: alerts,
          alert_message: drowsy
            ? "Simulated drowsiness alert — eyes closed & head drop!"
            : yawning
            ? "Simulated yawn fatigue cue..."
            : "Driver attentive — eyes open & head aligned.",
          ear: ear,
          left_ear: ear,
          right_ear: ear,
          mar: mar,
          pitch: pitch,
          yaw: yaw,
          roll: roll,
          perclos: drowsy ? 24.5 : 4.2,
          eye_progress: drowsy ? 1.0 : 0.0,
          yawn_progress: yawning ? 1.0 : 0.0,
          nod_progress: drowsy ? 0.9 : 0.0,
          alertness_score: drowsy ? 72 : 96,
          focus_score: drowsy ? 34 : yawning ? 68 : 95,
          focus_grade: drowsy ? "CRITICAL" : yawning ? "MILD FATIGUE" : "OPTIMAL",
          interval: {
            window_sec: currentIntervalSec,
            elapsed_sec: +(demoClock * 2.5 % currentIntervalSec).toFixed(1),
            remaining_sec: +(currentIntervalSec - (demoClock * 2.5 % currentIntervalSec)).toFixed(1),
            progress: (demoClock * 2.5 % currentIntervalSec) / currentIntervalSec,
            live_score: drowsy ? 42 : yawning ? 72 : 96,
            grade: drowsy ? "DROWSY RISK" : yawning ? "MILD FATIGUE" : "OPTIMAL",
            perclos: drowsy ? 24.5 : 4.2,
            eval_seq: 4,
            history: [
              { seq: 1, time: "19:00:30", window_sec: currentIntervalSec, focus_score: 96, grade: "OPTIMAL", perclos: 2.1, avg_ear: 0.312, eye_events: 0, yawn_events: 0, nod_events: 0 },
              { seq: 2, time: "19:01:00", window_sec: currentIntervalSec, focus_score: 88, grade: "OPTIMAL", perclos: 5.4, avg_ear: 0.295, eye_events: 0, yawn_events: 1, nod_events: 0 },
              { seq: 3, time: "19:01:30", window_sec: currentIntervalSec, focus_score: 64, grade: "MILD FATIGUE", perclos: 14.2, avg_ear: 0.264, eye_events: 1, yawn_events: 1, nod_events: 0 },
              { seq: 4, time: "19:02:00", window_sec: currentIntervalSec, focus_score: 42, grade: "DROWSY RISK", perclos: 26.8, avg_ear: 0.221, eye_events: 1, yawn_events: 1, nod_events: 1 },
            ],
          },
          buzzer_available: true,
          buzzer_enabled: true,
          buzzer_active: drowsy,
          calibrating: false,
          calibration_progress: 0,
          session: {
            blink_count: 14 + Math.floor(demoClock),
            yawn_count: yawning ? 2 : 1,
            nod_count: drowsy ? 1 : 0,
            drowsy_alert_count: drowsy ? 2 : 1,
            alert_frames: 180,
            warning_frames: 15,
            drowsy_frames: drowsy ? 25 : 10,
            duration_sec: Math.floor(demoClock * 4),
          },
          thresholds: PRESETS.balanced,
          frame_size: { width: 1280, height: 720 },
          ar: buildDemoFaceAr(ear, mar, pitch, yaw),
        });
      }, 120);
    } else {
      if (demoTimer) {
        clearInterval(demoTimer);
        demoTimer = null;
      }
      if (headTwin) headTwin.setDemoMode(false);
      showToast("Demo stopped — back to live Raspberry Pi 5 camera.", "info");
    }
  }

  // --- API CONTROLS ---
  function postJson(url, body) {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    }).then(function (r) {
      return r.json();
    });
  }

  function syncModalSliders(cfg) {
    if (!cfg) return;
    var map = [
      ["cfg-ear-thresh", "val-ear-thresh", cfg.ear_threshold, function (v) { return Number(v).toFixed(2); }],
      ["cfg-eye-sec", "val-eye-sec", cfg.eye_closed_seconds, function (v) { return Number(v).toFixed(1) + "s"; }],
      ["cfg-mar-thresh", "val-mar-thresh", cfg.mar_threshold, function (v) { return Number(v).toFixed(2); }],
      ["cfg-yawn-sec", "val-yawn-sec", cfg.yawn_seconds, function (v) { return Number(v).toFixed(1) + "s"; }],
      ["cfg-pitch-thresh", "val-pitch-thresh", cfg.pitch_threshold, function (v) { return Math.round(v) + "°"; }],
      ["cfg-nod-sec", "val-nod-sec", cfg.nod_seconds, function (v) { return Number(v).toFixed(1) + "s"; }],
      ["cfg-focus-buzz", "val-focus-buzz", cfg.focus_buzzer_threshold, function (v) { return String(Math.round(v)); }],
    ];
    map.forEach(function (item) {
      var input = document.getElementById(item[0]);
      var label = document.getElementById(item[1]);
      if (input && typeof item[2] === "number") input.value = item[2];
      if (label && typeof item[2] === "number") label.textContent = item[3](item[2]);
    });
    var qb = document.getElementById("quick-buzzer-toggle");
    if (qb && typeof cfg.buzzer_enabled === "boolean") qb.checked = cfg.buzzer_enabled;
    if (typeof cfg.camera_rotation === "number") {
      document.querySelectorAll("[data-rot]").forEach(function (b) {
        b.classList.toggle("active", parseInt(b.getAttribute("data-rot"), 10) === cfg.camera_rotation);
      });
    }
  }

  function exportCsv() {
    var rows = [["Time", "Event", "Severity", "Details"]];
    eventLog.forEach(function (ev) {
      rows.push([ev.time, ev.title, ev.badgeText, ev.details]);
    });
    var csv = rows
      .map(function (r) {
        return r.map(function (c) { return '"' + String(c || "").replace(/"/g, '""') + '"'; }).join(",");
      })
      .join("\n");
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "drowsyguard-session-" + new Date().toISOString().slice(0, 19).replace(/:/g, "-") + ".csv";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Session event CSV exported.", "success");
  }

  function exportIntervalsCsv() {
    var rows = [["Seq", "Time", "WindowSec", "FocusScore", "Grade", "AvgEyeOpen_Pct", "AvgEAR", "Droopy_Pct", "PERCLOS_Pct", "YawnEvents", "NodEvents", "EyeShutEvents"]];
    latestIntervalHistory.forEach(function (r) {
      rows.push([r.seq, r.time, r.window_sec, r.focus_score, r.grade, r.avg_eye_open_pct || 100, r.avg_ear, r.droopy_pct || 0, r.perclos, r.yawn_events, r.nod_events, r.eye_events]);
    });
    var csv = rows
      .map(function (r) {
        return r.map(function (c) { return '"' + String(c !== undefined ? c : "").replace(/"/g, '""') + '"'; }).join(",");
      })
      .join("\n");
    var blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "drowsyguard-focus-scores-" + new Date().toISOString().slice(0, 19).replace(/:/g, "-") + ".csv";
    a.click();
    URL.revokeObjectURL(url);
    showToast("Interval focus scores CSV exported.", "success");
  }

  // --- WIRE ALL BUTTONS & LISTENERS ---
  function bindControls() {
    // Nav & Dock view modes
    document.getElementById("nav-camera-btn").addEventListener("click", function () { setViewMode("camera"); });
    document.getElementById("nav-split-btn").addEventListener("click", function () { setViewMode("split"); });
    document.getElementById("nav-twin-btn").addEventListener("click", function () { setViewMode("twin"); });
    document.getElementById("dock-camera-btn").addEventListener("click", function () { setViewMode("camera"); });
    document.getElementById("dock-split-btn").addEventListener("click", function () { setViewMode("split"); });
    document.getElementById("dock-twin-btn").addEventListener("click", function () { setViewMode("twin"); });

    document.getElementById("reset-3d-btn").addEventListener("click", function () {
      if (headTwin) headTwin.resetView();
    });

    // Clean Cinema HUD toggle (hides side bubbles so you get pure fullscreen AR!)
    var cleanBtn = document.getElementById("dock-clean-hud-btn");
    cleanBtn.addEventListener("click", function () {
      cleanHud = !cleanHud;
      document.body.classList.toggle("hud-minimal", cleanHud);
      cleanBtn.classList.toggle("active", cleanHud);
      cleanBtn.textContent = cleanHud ? "Show HUD" : "Clean Cinema";
    });

    // Scroll shortcuts
    var scrollToAnalytics = function () {
      var el = document.getElementById("analytics-sheet");
      if (el) el.scrollIntoView({ behavior: "smooth" });
    };
    document.getElementById("nav-analytics-btn").addEventListener("click", scrollToAnalytics);
    document.getElementById("scroll-to-analytics-btn").addEventListener("click", scrollToAnalytics);
    document.getElementById("scroll-to-top-btn").addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    // Settings Modal
    var modal = document.getElementById("settings-modal");
    var wifiLink = document.getElementById("modal-wifi-portal-link");
    if (wifiLink) {
      wifiLink.href = window.location.protocol + "//" + window.location.hostname + "/wifi";
    }
    document.getElementById("nav-settings-btn").addEventListener("click", function () {
      modal.classList.add("open");
      if (latestData && latestData.thresholds) syncModalSliders(latestData.thresholds);
    });
    document.getElementById("close-settings-modal").addEventListener("click", function () {
      modal.classList.remove("open");
    });
    modal.addEventListener("click", function (e) {
      if (e.target === modal) modal.classList.remove("open");
    });

    // AR Overlay global toggle
    var arBtn = document.getElementById("ar-toggle-btn");
    arBtn.addEventListener("click", function () {
      arEnabled = !arEnabled;
      arBtn.classList.toggle("bio-active", arEnabled);
      arBtn.setAttribute("data-tip", arEnabled ? "AR HUD: On" : "AR HUD: Off");
      showToast(arEnabled ? "AR Face HUD enabled." : "AR Face HUD hidden.", "info");
    });

    // AR Layer sub-toggles
    [
      ["ar-opt-brackets", "brackets"],
      ["ar-opt-mesh", "mesh"],
      ["ar-opt-axes", "axes"],
      ["ar-opt-callouts", "callouts"],
      ["ar-opt-score-bubble", "scoreBubble"],
    ].forEach(function (pair) {
      var el = document.getElementById(pair[0]);
      if (el) {
        el.addEventListener("change", function () {
          arOpts[pair[1]] = el.checked;
        });
      }
    });

    // Audio Alarm toggle
    document.getElementById("audio-toggle-btn").addEventListener("click", function () {
      audioMuted = !audioMuted;
      localStorage.setItem("drowsy_audio_muted", audioMuted ? "1" : "0");
      updateAudioButton();
      if (!audioMuted) playBeep(660, 0.1, "sine");
    });

    // Fullscreen button + F hotkey
    document.getElementById("fullscreen-btn").addEventListener("click", toggleFullscreen);
    document.addEventListener("fullscreenchange", updateFullscreenIcon);
    document.addEventListener("keydown", function (e) {
      if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
      if (e.key === "f" || e.key === "F") toggleFullscreen();
      if (e.key === "Escape") modal.classList.remove("open");
    });

    // Theme toggles
    document.getElementById("theme-toggle-btn").addEventListener("click", function () {
      applyTheme(document.body.classList.contains("dark") ? "light" : "dark");
    });
    document.getElementById("btn-theme-light").addEventListener("click", function () { applyTheme("light"); });
    document.getElementById("btn-theme-dark").addEventListener("click", function () { applyTheme("dark"); });

    // Mirror toggle
    document.getElementById("btn-mirror").addEventListener("click", function () {
      isMirrored = !isMirrored;
      if (videoFeed) videoFeed.classList.toggle("unmirrored", !isMirrored);
      showToast(isMirrored ? "Camera mirrored." : "Camera unmirrored.", "info");
    });

    // Calibrate button
    document.getElementById("btn-calibrate").addEventListener("click", function () {
      postJson("/api/calibrate").then(function () {
        showToast("Hold natural upright gaze for 3 seconds...", "info");
      });
    });

    // Buzzer test buttons
    var testBuzzer = function () {
      playBeep(880, 0.14, "square");
      postJson("/api/buzzer/test").then(function (r) {
        showToast(r.available ? "GPIO 26 buzzer pulse sent (350ms)." : "Browser alert tone played (no GPIO buzzer detected).", "success");
      });
    };
    document.getElementById("btn-test-buzzer").addEventListener("click", testBuzzer);
    document.getElementById("header-buzzer-chip").addEventListener("click", testBuzzer);
    document.getElementById("modal-test-buzzer-btn").addEventListener("click", testBuzzer);

    // Quick GPIO Buzzer arm/mute switch
    document.getElementById("quick-buzzer-toggle").addEventListener("change", function (e) {
      var enabled = e.target.checked;
      postJson("/api/config", { buzzer_enabled: enabled }).then(function () {
        showToast(enabled ? "GPIO 26 Buzzer armed." : "GPIO 26 Buzzer muted.", "info");
      });
    });

    // Demo Mode toggle
    document.getElementById("demo-toggle-btn").addEventListener("click", toggleDemoMode);

    // Camera Rotation selector (0 / 90 / 180 / 270 deg — saved persistently on Pi)
    document.querySelectorAll("[data-rot]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var angle = parseInt(btn.getAttribute("data-rot"), 10);
        document.querySelectorAll("[data-rot]").forEach(function (b) { b.classList.remove("active"); });
        btn.classList.add("active");
        postJson("/api/config", { camera_rotation: angle }).then(function () {
          showToast("Camera rotation set to " + angle + "° (saved).", "success");
        });
      });
    });

    // HUD Evaluation Interval Presets (15s / 30s / 60s)
    document.querySelectorAll("[data-interval]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var sec = parseInt(btn.getAttribute("data-interval"), 10);
        if (!sec) return;
        currentIntervalSec = sec;
        document.querySelectorAll("[data-interval]").forEach(function (b) { b.classList.remove("active"); });
        btn.classList.add("active");
        postJson("/api/config", { interval_seconds: sec }).then(function () {
          showToast("Focus evaluation window set to " + sec + "s.", "success");
        });
      });
    });

    // Sensitivity Presets (Strict / Balanced / Relaxed)
    document.querySelectorAll("[data-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var name = btn.getAttribute("data-preset");
        var preset = PRESETS[name];
        if (!preset) return;
        document.querySelectorAll("[data-preset]").forEach(function (b) { b.classList.remove("active"); });
        btn.classList.add("active");
        postJson("/api/config", preset).then(function (r) {
          syncModalSliders(r.config);
          showToast("Sensitivity set to " + name.charAt(0).toUpperCase() + name.slice(1) + ".", "success");
        });
      });
    });

    // Live slider label updates
    var sliderLabels = [
      ["cfg-ear-thresh", "val-ear-thresh", function (v) { return Number(v).toFixed(2); }],
      ["cfg-eye-sec", "val-eye-sec", function (v) { return Number(v).toFixed(1) + "s"; }],
      ["cfg-mar-thresh", "val-mar-thresh", function (v) { return Number(v).toFixed(2); }],
      ["cfg-yawn-sec", "val-yawn-sec", function (v) { return Number(v).toFixed(1) + "s"; }],
      ["cfg-pitch-thresh", "val-pitch-thresh", function (v) { return Math.round(v) + "°"; }],
      ["cfg-nod-sec", "val-nod-sec", function (v) { return Number(v).toFixed(1) + "s"; }],
      ["cfg-focus-buzz", "val-focus-buzz", function (v) { return String(Math.round(v)); }],
    ];
    sliderLabels.forEach(function (s) {
      var inp = document.getElementById(s[0]);
      var lbl = document.getElementById(s[1]);
      if (inp && lbl) {
        inp.addEventListener("input", function () {
          lbl.textContent = s[2](inp.value);
        });
      }
    });

    document.getElementById("save-thresholds-btn").addEventListener("click", function () {
      var payload = {
        ear_threshold: parseFloat(document.getElementById("cfg-ear-thresh").value),
        eye_closed_seconds: parseFloat(document.getElementById("cfg-eye-sec").value),
        mar_threshold: parseFloat(document.getElementById("cfg-mar-thresh").value),
        yawn_seconds: parseFloat(document.getElementById("cfg-yawn-sec").value),
        pitch_threshold: parseFloat(document.getElementById("cfg-pitch-thresh").value),
        nod_seconds: parseFloat(document.getElementById("cfg-nod-sec").value),
        focus_buzzer_threshold: parseInt(document.getElementById("cfg-focus-buzz").value, 10),
      };
      postJson("/api/config", payload).then(function (r) {
        syncModalSliders(r.config);
        showToast("Thresholds applied live on Raspberry Pi 5!", "success");
      });
    });

    // Analytics Actions
    document.getElementById("export-csv-btn").addEventListener("click", exportCsv);
    var expIvBtn = document.getElementById("export-intervals-csv-btn");
    if (expIvBtn) expIvBtn.addEventListener("click", exportIntervalsCsv);
    document.getElementById("clear-log-btn").addEventListener("click", function () {
      eventLog = [];
      localStorage.removeItem("drowsy_event_log");
      renderEventLog();
      showToast("Event log cleared.", "info");
    });
    document.getElementById("reset-session-btn").addEventListener("click", function () {
      postJson("/api/session/reset").then(function () {
        timelineHistory = [];
        latestIntervalHistory = [];
        lastEvalSeq = 0;
        drawFocusIntervalChart([], 100, currentIntervalSec);
        renderIntervalTable([], currentIntervalSec);
        showToast("Session counters & focus intervals reset.", "info");
      });
    });
  }

  // --- BOOTSTRAP ---
  applyTheme(localStorage.getItem("drowsy_theme") || "dark");
  updateAudioButton();
  updateFullscreenIcon();
  renderEventLog();
  initScrollChoreography();
  bindControls();

  // Fetch initial config snapshot, start SSE & 60fps AR render loop
  fetch("/api/config")
    .then(function (r) { return r.json(); })
    .then(syncModalSliders)
    .catch(function () {});

  connectTelemetryStream();
  requestAnimationFrame(drawArLoop);
})();
