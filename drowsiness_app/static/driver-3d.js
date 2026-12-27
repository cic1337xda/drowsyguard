/**
 * ==============================================================================
 * DrowsyGuard AI — Real-Time 3D Driver Head-Pose & Cockpit Digital Twin
 * ==============================================================================
 * Driven live by MediaPipe 478-pt Face Landmarker telemetry:
 *   - Pitch, Yaw, Roll (3D head orientation)
 *   - Left/Right EAR (real-time animated eyelid closure!)
 *   - MAR (real-time animated yawning jaw!)
 *   - Alert state (holographic ADAS threat ring & HUD glow)
 *   - Drag-to-orbit + scroll zoom + clean 2D Canvas holographic fallback
 * ==============================================================================
 */

class DriverHeadRenderer {
  constructor(targetId) {
    this.host = typeof targetId === "string" ? document.getElementById(targetId) : targetId;
    if (!this.host) return;

    this.disposed = false;
    this.demoMode = false;
    this.clock = 0;

    // Target telemetry
    this.targetPitch = 0;
    this.targetYaw = 0;
    this.targetRoll = 0;
    this.targetLeftEar = 0.30;
    this.targetRightEar = 0.30;
    this.targetMar = 0.12;
    this.targetAlert = "normal"; // normal | warning | critical | exceeded

    // Smoothed states
    this.curPitch = 0;
    this.curYaw = 0;
    this.curRoll = 0;
    this.curLeftOpen = 1.0;
    this.curRightOpen = 1.0;
    this.curMouthOpen = 0.0;

    // Orbit camera
    this.defaultYaw = 0.26;
    this.defaultPitch = 0.14;
    this.orbitYaw = this.defaultYaw;
    this.orbitPitch = this.defaultPitch;
    this.targetOrbitYaw = this.defaultYaw;
    this.targetOrbitPitch = this.defaultPitch;
    this.zoom = 3.85;
    this.targetZoom = 3.85;
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;

    this.useWebGL = false;
    if (window.THREE && this._canCreateWebGL()) {
      try {
        this._initThree();
        this._buildEnvironment();
        this._buildDriverHead();
        this._buildRadarRings();
        this._bindEvents();
        this.applyTheme();
        this.useWebGL = true;
      } catch (err) {
        console.warn("[Driver3D] WebGL fallback:", err);
        this.useWebGL = false;
      }
    }

    if (!this.useWebGL) {
      this._initFallback2D();
    }

    this._startLoop();
  }

  _isDark() {
    return document.body.classList.contains("dark");
  }

  _canCreateWebGL() {
    try {
      const c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
    } catch (e) {
      return false;
    }
  }

  _initThree() {
    const w = this.host.clientWidth || 640;
    const h = this.host.clientHeight || 480;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 60);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.host.innerHTML = "";
    this.host.appendChild(this.renderer.domElement);

    this.hemiLight = new THREE.HemisphereLight(0xeef6ff, 0x1e293b, 0.9);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffffff, 1.25);
    this.keyLight.position.set(3.2, 4.4, 4.5);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x3b82f6, 0.95);
    this.rimLight.position.set(-3.8, 2.5, -3.2);
    this.scene.add(this.rimLight);

    this.statusLight = new THREE.PointLight(0x10b981, 0.9, 6.0);
    this.statusLight.position.set(0, 0.2, 2.0);
    this.scene.add(this.statusLight);

    this.rootGroup = new THREE.Group();
    this.rootGroup.position.set(0, -0.15, 0);
    this.scene.add(this.rootGroup);
  }

  _buildEnvironment() {
    // Holographic cabin pedestal & subtle grid
    const grid = new THREE.GridHelper(5.6, 20, 0x3b82f6, 0x334155);
    grid.position.y = -1.12;
    grid.material.transparent = true;
    grid.material.opacity = 0.20;
    this.gridHelper = grid;
    this.rootGroup.add(grid);

    // Steering wheel silhouette in front for automotive context
    const wheelGroup = new THREE.Group();
    wheelGroup.position.set(0, -0.82, 0.95);
    wheelGroup.rotation.x = -0.35;
    const wheelMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.45,
      metalness: 0.6,
      transparent: true,
      opacity: 0.55,
    });
    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.032, 14, 48), wheelMat);
    wheelGroup.add(wheelRim);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 20), wheelMat);
    hub.rotation.x = Math.PI / 2;
    wheelGroup.add(hub);
    const spokeL = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.036, 0.025), wheelMat);
    spokeL.position.x = -0.22;
    wheelGroup.add(spokeL);
    const spokeR = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.036, 0.025), wheelMat);
    spokeR.position.x = 0.22;
    wheelGroup.add(spokeR);
    const spokeB = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.025), wheelMat);
    spokeB.position.y = -0.22;
    wheelGroup.add(spokeB);
    this.rootGroup.add(wheelGroup);
  }

  _buildDriverHead() {
    // Stylized holographic cyber-sculpted driver bust & articulated head
    const neckMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.35 });
    const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.25 });

    // Torso / Shoulders base
    const shoulders = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.58, 0.48, 28), shoulderMat);
    shoulders.scale.set(1.35, 1.0, 0.65);
    shoulders.position.set(0, -0.82, -0.05);
    this.rootGroup.add(shoulders);

    // Neck cylinder
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.185, 0.36, 24), neckMat);
    neck.position.set(0, -0.45, -0.02);
    this.rootGroup.add(neck);

    // Head Pivot (rotates live with Pitch / Yaw / Roll)
    this.headPivot = new THREE.Group();
    this.headPivot.position.set(0, -0.25, 0);
    this.rootGroup.add(this.headPivot);

    // Sculpted Cranium + Holographic Wireframe Shell
    this.headMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.32,
      metalness: 0.48,
    });
    const craniumGeo = new THREE.SphereGeometry(0.44, 32, 28);
    craniumGeo.scale(0.88, 1.12, 0.96);
    const cranium = new THREE.Mesh(craniumGeo, this.headMat);
    cranium.position.set(0, 0.34, 0);
    this.headPivot.add(cranium);

    // Translucent ADAS Wireframe Lattice over the head
    const wireGeo = new THREE.IcosahedronGeometry(0.47, 2);
    wireGeo.scale(0.89, 1.13, 0.97);
    this.wireMat = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      wireframe: true,
      transparent: true,
      opacity: 0.18,
    });
    const wireMesh = new THREE.Mesh(wireGeo, this.wireMat);
    wireMesh.position.set(0, 0.34, 0);
    this.headPivot.add(wireMesh);

    // Sculpted Nose Bridge
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 14), this.headMat);
    nose.rotation.x = Math.PI * 0.44;
    nose.position.set(0, 0.30, 0.44);
    this.headPivot.add(nose);

    // Ears
    const earGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.05, 16);
    earGeo.scale(0.6, 1.0, 1.45);
    const leftEar = new THREE.Mesh(earGeo, neckMat);
    leftEar.rotation.z = Math.PI / 2;
    leftEar.position.set(-0.39, 0.34, -0.02);
    this.headPivot.add(leftEar);

    const rightEar = leftEar.clone();
    rightEar.position.x = 0.39;
    this.headPivot.add(rightEar);

    // Glowing Visor Eye Sockets + Animated Eyelid Shutters
    const socketMat = new THREE.MeshBasicMaterial({ color: 0x090d16 });
    this.irisMat = new THREE.MeshBasicMaterial({ color: 0x10b981 });

    const makeEye = (xPos) => {
      const group = new THREE.Group();
      group.position.set(xPos, 0.40, 0.375);

      const socket = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.068, 0.04), socketMat);
      group.add(socket);

      const iris = new THREE.Mesh(new THREE.PlaneGeometry(0.125, 0.054), this.irisMat);
      iris.position.z = 0.022;
      group.add(iris);

      // Upper & lower shutters that close smoothly as EAR drops
      const lidMat = new THREE.MeshStandardMaterial({ color: 0x263449, roughness: 0.4, metalness: 0.45 });
      const upperLid = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.04, 0.045), lidMat);
      upperLid.position.set(0, 0.042, 0.004);
      group.add(upperLid);

      const lowerLid = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.036, 0.045), lidMat);
      lowerLid.position.set(0, -0.04, 0.004);
      group.add(lowerLid);

      this.headPivot.add(group);
      return { group, iris, upperLid, lowerLid };
    };

    this.leftEyeObj = makeEye(-0.145);
    this.rightEyeObj = makeEye(0.145);

    // Animated Mouth / Yawn Indicator Bar
    this.mouthMat = new THREE.MeshBasicMaterial({ color: 0x3b82f6 });
    this.mouthMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.024, 0.035), this.mouthMat);
    this.mouthMesh.position.set(0, 0.14, 0.395);
    this.headPivot.add(this.mouthMesh);

    // Forward Gaze Beam Vector (projects from forehead/nose)
    const beamGeo = new THREE.CylinderGeometry(0.008, 0.018, 0.78, 12);
    beamGeo.rotateX(Math.PI / 2);
    this.gazeMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.65,
    });
    const gazeBeam = new THREE.Mesh(beamGeo, this.gazeMat);
    gazeBeam.position.set(0, 0.36, 0.80);
    this.headPivot.add(gazeBeam);

    // Gaze tip reticle
    this.gazeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.05, 0.072, 24),
      new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    this.gazeRing.position.set(0, 0.36, 1.20);
    this.headPivot.add(this.gazeRing);
  }

  _buildRadarRings() {
    // ADAS telemetry orbital rings around the driver head
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
    });
    this.outerRing = new THREE.Mesh(new THREE.RingGeometry(0.84, 0.87, 64), this.ringMat);
    this.outerRing.rotation.x = -Math.PI / 2;
    this.outerRing.position.y = -0.95;
    this.rootGroup.add(this.outerRing);

    this.pulseRingMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    });
    this.pulseRing = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.66, 64), this.pulseRingMat);
    this.pulseRing.rotation.x = -Math.PI / 2;
    this.pulseRing.position.y = -0.94;
    this.rootGroup.add(this.pulseRing);
  }

  _bindEvents() {
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => {
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });
    window.addEventListener("pointermove", (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.targetOrbitYaw -= dx * 0.007;
      this.targetOrbitPitch = Math.max(-0.5, Math.min(0.8, this.targetOrbitPitch + dy * 0.006));
    });
    window.addEventListener("pointerup", () => {
      this.dragging = false;
    });
    el.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.targetZoom = Math.max(2.4, Math.min(6.0, this.targetZoom + e.deltaY * 0.002));
      },
      { passive: false }
    );
    window.addEventListener("resize", () => this.resize());
  }

  _initFallback2D() {
    const c = document.createElement("canvas");
    c.style.width = "100%";
    c.style.height = "100%";
    c.style.display = "block";
    this.host.innerHTML = "";
    this.host.appendChild(c);
    this.fallbackCanvas = c;
    this.fallbackCtx = c.getContext("2d");
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  applyTheme() {
    if (!this.useWebGL) return;
    const dark = this._isDark();
    this.headMat.color.setHex(dark ? 0x1e293b : 0x334155);
    this.gridHelper.material.opacity = dark ? 0.20 : 0.14;
  }

  resetView() {
    this.targetOrbitYaw = this.defaultYaw;
    this.targetOrbitPitch = this.defaultPitch;
    this.targetZoom = 3.85;
  }

  setDemoMode(flag) {
    this.demoMode = !!flag;
  }

  setTelemetry(t) {
    if (!t) return;
    this.targetPitch = typeof t.pitch === "number" ? t.pitch : 0;
    this.targetYaw = typeof t.yaw === "number" ? t.yaw : 0;
    this.targetRoll = typeof t.roll === "number" ? t.roll : 0;
    this.targetLeftEar = typeof t.left_ear === "number" ? t.left_ear : (t.ear || 0.30);
    this.targetRightEar = typeof t.right_ear === "number" ? t.right_ear : (t.ear || 0.30);
    this.targetMar = typeof t.mar === "number" ? t.mar : 0.12;
    this.targetAlert = t.alert_level || "normal";
  }

  resize() {
    if (!this.host) return;
    const w = this.host.clientWidth || 640;
    const h = this.host.clientHeight || 480;
    if (this.useWebGL && this.renderer && this.camera) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    } else if (this.fallbackCanvas) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.fallbackCanvas.width = Math.round(w * dpr);
      this.fallbackCanvas.height = Math.round(h * dpr);
    }
  }

  _startLoop() {
    const tick = () => {
      if (this.disposed) return;
      requestAnimationFrame(tick);
      this.clock += 0.016;

      // Smooth telemetry interpolation
      this.curPitch += (this.targetPitch - this.curPitch) * 0.16;
      this.curYaw += (this.targetYaw - this.curYaw) * 0.16;
      this.curRoll += (this.targetRoll - this.curRoll) * 0.16;

      const leftOpenTarget = Math.max(0.05, Math.min(1.0, (this.targetLeftEar - 0.14) / 0.16));
      const rightOpenTarget = Math.max(0.05, Math.min(1.0, (this.targetRightEar - 0.14) / 0.16));
      const mouthTarget = Math.max(0.0, Math.min(1.0, (this.targetMar - 0.25) / 0.55));

      this.curLeftOpen += (leftOpenTarget - this.curLeftOpen) * 0.24;
      this.curRightOpen += (rightOpenTarget - this.curRightOpen) * 0.24;
      this.curMouthOpen += (mouthTarget - this.curMouthOpen) * 0.22;

      if (this.useWebGL) {
        this._renderThree();
      } else {
        this._renderFallback2D();
      }
    };
    requestAnimationFrame(tick);
  }

  _renderThree() {
    this.orbitYaw += (this.targetOrbitYaw - this.orbitYaw) * 0.1;
    this.orbitPitch += (this.targetOrbitPitch - this.orbitPitch) * 0.1;
    this.zoom += (this.targetZoom - this.zoom) * 0.1;

    const r = this.zoom;
    this.camera.position.set(
      Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * r,
      Math.sin(this.orbitPitch) * r + 0.15,
      Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * r
    );
    this.camera.lookAt(0, 0.05, 0);

    // Apply live head orientation (degrees -> radians, clamped safely)
    const clampDeg = (v, lim) => Math.max(-lim, Math.min(lim, v)) * (Math.PI / 180);
    this.headPivot.rotation.x = clampDeg(this.curPitch, 42);
    this.headPivot.rotation.y = clampDeg(-this.curYaw, 48);
    this.headPivot.rotation.z = clampDeg(this.curRoll, 32);

    // Animate eyelids based on EAR
    const updateEye = (eyeObj, openAmt) => {
      eyeObj.iris.scale.y = Math.max(0.06, openAmt);
      eyeObj.upperLid.position.y = 0.015 + openAmt * 0.028;
      eyeObj.lowerLid.position.y = -0.015 - openAmt * 0.026;
    };
    updateEye(this.leftEyeObj, this.curLeftOpen);
    updateEye(this.rightEyeObj, this.curRightOpen);

    // Animate mouth height based on MAR
    this.mouthMesh.scale.y = 1.0 + this.curMouthOpen * 4.2;
    this.mouthMesh.scale.x = 1.0 - this.curMouthOpen * 0.22;

    // Status color theming
    const colorHex =
      this.targetAlert === "exceeded" || this.targetAlert === "critical"
        ? 0xef4444
        : this.targetAlert === "warning"
        ? 0xf59e0b
        : 0x10b981;

    this.irisMat.color.setHex(colorHex);
    this.gazeMat.color.setHex(colorHex);
    this.gazeRing.material.color.setHex(colorHex);
    this.statusLight.color.setHex(colorHex);
    this.pulseRingMat.color.setHex(colorHex);
    this.wireMat.color.setHex(this.targetAlert === "exceeded" ? 0xef4444 : 0x3b82f6);
    this.mouthMat.color.setHex(this.curMouthOpen > 0.55 ? 0xf59e0b : 0x3b82f6);

    // Subtle radar pulse animation
    const pulse = (this.clock * 0.7) % 1;
    const sc = 0.85 + pulse * 0.65;
    this.pulseRing.scale.set(sc, sc, 1);
    this.pulseRingMat.opacity = (1 - pulse) * (this.targetAlert === "exceeded" ? 0.72 : 0.35);

    this.renderer.render(this.scene, this.camera);
  }

  _renderFallback2D() {
    const c = this.fallbackCanvas;
    const ctx = this.fallbackCtx;
    if (!c || !ctx) return;
    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const r = Math.min(w, h) * 0.24;
    const col =
      this.targetAlert === "exceeded" || this.targetAlert === "critical"
        ? "#ef4444"
        : this.targetAlert === "warning"
        ? "#f59e0b"
        : "#10b981";

    // Radar rings
    ctx.strokeStyle = "rgba(59,130,246,0.22)";
    ctx.lineWidth = 2;
    [1.15, 1.45, 1.75].forEach((m) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r * m, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Head outline shifted by yaw/pitch
    const ox = (-this.curYaw / 45) * r * 0.35;
    const oy = (this.curPitch / 45) * r * 0.35;

    ctx.save();
    ctx.translate(cx + ox, cy + oy);
    ctx.rotate((this.curRoll * Math.PI) / 180);

    ctx.strokeStyle = col;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.78, r * 1.0, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Eyes
    const drawEye = (ex, open) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(ex, -r * 0.14, r * 0.17, Math.max(3, r * 0.1 * open), 0, 0, Math.PI * 2);
      ctx.fill();
    };
    drawEye(-r * 0.28, this.curLeftOpen);
    drawEye(r * 0.28, this.curRightOpen);

    // Mouth
    ctx.strokeStyle = this.curMouthOpen > 0.5 ? "#f59e0b" : "#3b82f6";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, r * 0.38, r * 0.22, Math.max(3, r * 0.22 * this.curMouthOpen), 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }
}

window.DriverHeadRenderer = DriverHeadRenderer;
