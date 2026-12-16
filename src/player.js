import * as THREE from 'three';
import { makeCanvas, canvasTexture } from './textures.js';

const SPAWN = { x: 0.4, z: 5.9 };
const PLAYER_RADIUS = 0.28;

const UP = new THREE.Vector3(0, 1, 0);

function deadzone(v, dz = 0.18) {
  if (Math.abs(v) < dz) return 0;
  return Math.sign(v) * ((Math.abs(v) - dz) / (1 - dz));
}

function pulse(gamepad, intensity = 0.25, ms = 30) {
  try {
    gamepad?.hapticActuators?.[0]?.pulse?.(intensity, ms);
  } catch (e) {
    /* haptics are optional */
  }
}

/* ------------------------------------------------------------------ */
/*  Stylised pale hands (visible in VR)                                */
/* ------------------------------------------------------------------ */

function makeHandMesh(isLeft) {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({
    color: 0xcfc7b4,
    roughness: 0.88,
    metalness: 0.0,
    emissive: 0x1b150f,
    emissiveIntensity: 0.3,
  });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x35261f, roughness: 0.95 });
  const cuff = new THREE.MeshStandardMaterial({ color: 0x6b5638, roughness: 0.9 });

  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    g.add(m);
    return m;
  };

  // palm (grip space: -Z forward, +Y up)
  add(new THREE.BoxGeometry(0.088, 0.036, 0.1), skin, 0, -0.008, -0.038);

  // curled fingers — four knuckles
  for (let i = 0; i < 4; i++) {
    const x = -0.033 + i * 0.022;
    add(new THREE.SphereGeometry(0.02, 8, 6), skin, x, -0.024, -0.096);
    add(new THREE.CapsuleGeometry(0.0135, 0.038, 3, 6), skin, x, -0.038, -0.078, 1.05, 0, 0);
  }

  // thumb on the inner side
  const s = isLeft ? 1 : -1;
  add(new THREE.CapsuleGeometry(0.0165, 0.04, 3, 6), skin, s * 0.052, -0.014, -0.055, 0.35, 0, s * 0.75);

  // wrist + forearm + old jacket sleeve
  add(new THREE.CylinderGeometry(0.031, 0.036, 0.055, 10), skin, 0, -0.004, 0.028, Math.PI / 2, 0, 0);
  add(new THREE.CapsuleGeometry(0.041, 0.2, 4, 10), skin, 0, -0.004, 0.16, Math.PI / 2, 0, 0);
  add(new THREE.CylinderGeometry(0.055, 0.062, 0.17, 12), sleeve, 0, -0.004, 0.25, Math.PI / 2, 0, 0);
  add(new THREE.CylinderGeometry(0.061, 0.061, 0.028, 12), cuff, 0, -0.004, 0.166, Math.PI / 2, 0, 0);

  g.scale.setScalar(1.18);
  return g;
}

/* ------------------------------------------------------------------ */
/*  In-headset instruction card                                        */
/* ------------------------------------------------------------------ */

function makeHud() {
  const canvas = makeCanvas(1024, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(6,22,24,0.92)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(4, 4, w - 8, h - 8, 22) : ctx.rect(4, 4, w - 8, h - 8);
    ctx.fill();
    ctx.strokeStyle = '#e6b43c';
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.fillStyle = '#e6b43c';
    ctx.font = '46px "Russo One", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('GRIP + МАХИ РУКАМИ', w / 2, 55);

    ctx.fillStyle = '#f1ead6';
    ctx.font = '700 27px "PT Mono", "Courier New", monospace';
    ctx.fillText('Зажмите боковые кнопки на обоих контроллерах и машите поочерёдно.', w / 2, 112);
    ctx.fillStyle = '#d5ccb2';
    ctx.font = '700 25px "PT Mono", "Courier New", monospace';
    ctx.fillText('Левый стик — запасной шаг  ·  Правый стик — поворот на 30°', w / 2, 158);
    ctx.fillStyle = '#e6b43c';
    ctx.font = '26px "PT Mono", "Courier New", monospace';
    ctx.fillText('Отпустите GRIP — остановитесь. Двери откроются позже.', w / 2, 206);
  });
  const tex = canvasTexture(canvas, { wrap: false, anisotropy: 4 });
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.96,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.225), mat);
  mesh.position.set(0, -0.285, -1.05);
  mesh.renderOrder = 999;
  mesh.visible = false;
  return mesh;
}

/* ------------------------------------------------------------------ */
/*  Player: XR + desktop preview, Gorilla-style arm-swing locomotion   */
/* ------------------------------------------------------------------ */

export class Player {
  constructor({ scene, camera, renderer, world, audio }) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.world = world;
    this.audio = audio;
    this.colliders = world.colliders;

    this.rig = new THREE.Group();
    this.rig.name = 'player-rig';
    scene.add(this.rig);
    this.rig.add(camera);
    camera.position.set(0, 1.65, 0);
    camera.rotation.order = 'YXZ';

    // velocity in m/s (world XZ)
    this.swingVel = new THREE.Vector3();
    this.stickVel = new THREE.Vector3();
    this.snapped = { x: 0, z: 0, yaw: 0 };

    // desktop preview state
    this.desktop = {
      enabled: false,
      yaw: 0,
      pitch: 0,
      keys: new Set(),
      stepDist: 0,
      stepSide: 0,
    };
    this._bindDesktop();

    // XR controllers / hands
    this.hands = [];
    this._buildControllers();

    // HUD attached to the camera
    this.hud = makeHud();
    camera.add(this.hud);
    this.hudTimer = 0;

    // scratch objects (avoid per-frame allocation)
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._pos = new THREE.Vector3();
    this._pivot = new THREE.Vector3();
    this._after = new THREE.Vector3();
    this._target = new THREE.Vector3();

    this.xrActive = false;
    this.resetPosition();
    this._onFrame = this._onFrame.bind(this);
    renderer.xr.addEventListener('sessionstart', () => this._onSessionStart());
    renderer.xr.addEventListener('sessionend', () => this._onSessionEnd());
  }

  /* --------------------------- controllers --------------------------- */

  _buildControllers() {
    for (let i = 0; i < 2; i++) {
      const controller = this.renderer.xr.getController(i);
      const grip = this.renderer.xr.getControllerGrip(i);
      this.rig.add(controller);
      this.rig.add(grip);

      const mesh = makeHandMesh(i === 0);
      mesh.visible = false;
      grip.add(mesh);

      const h = {
        index: i,
        controller,
        grip,
        mesh,
        connected: false,
        handedness: null,
        gamepad: null,
        hasPrev: false,
        prev: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        drive: 0,
        gripHeld: false,
        stepCooldown: 0,
        turnLatch: false,
        turnCooldown: 0,
      };
      this.hands.push(h);

      controller.addEventListener('connected', (event) => {
        h.connected = true;
        h.handedness = event.data?.handedness || null;
        h.gamepad = event.data?.gamepad || null;
        h.hasPrev = false;
        h.vel.set(0, 0, 0);
        h.mesh.visible = true;
      });
      controller.addEventListener('disconnected', () => {
        h.connected = false;
        h.gamepad = null;
        h.hasPrev = false;
        h.vel.set(0, 0, 0);
        h.mesh.visible = false;
        h.drive = 0;
        h.gripHeld = false;
      });
    }
  }

  _pads() {
    let left = null;
    let right = null;
    for (const h of this.hands) {
      if (!h.connected || !h.gamepad) continue;
      if (h.handedness === 'left') left = h.gamepad;
      else if (h.handedness === 'right') right = h.gamepad;
      else if (h.index === 0) left = h.gamepad;
      else right = h.gamepad;
    }
    return { left, right };
  }

  static readStick(pad) {
    if (!pad) return { x: 0, y: 0 };
    const a = pad.axes || [];
    if (a.length >= 4) return { x: a[2] || 0, y: a[3] || 0 };
    return { x: a[0] || 0, y: a[1] || 0 };
  }

  _updateHands(dt) {
    for (const h of this.hands) {
      if (!h.connected) continue;
      h.grip.getWorldPosition(this._pos);
      if (!h.hasPrev) {
        h.prev.copy(this._pos);
        h.hasPrev = true;
        h.vel.set(0, 0, 0);
        continue;
      }
      // raw world-space velocity (NOT relative to the rig, otherwise
      // coasting would feed back into the swing input)
      const vx = (this._pos.x - h.prev.x) / dt;
      const vy = (this._pos.y - h.prev.y) / dt;
      const vz = (this._pos.z - h.prev.z) / dt;
      h.prev.copy(this._pos);
      let mag = Math.hypot(vx, vy, vz);
      const maxV = 7;
      const k = mag > maxV ? maxV / mag : 1;
      const alpha = 1 - Math.exp(-dt / 0.035);
      h.vel.x += (vx * k - h.vel.x) * alpha;
      h.vel.y += (vy * k - h.vel.y) * alpha;
      h.vel.z += (vz * k - h.vel.z) * alpha;
    }
  }

  /* ----------------------------- lifecycle ---------------------------- */

  resetPosition() {
    this.rig.position.set(SPAWN.x, 0, SPAWN.z);
    this.rig.rotation.set(0, 0, 0);
    this.swingVel.set(0, 0, 0);
    this.stickVel.set(0, 0, 0);
    this.desktop.yaw = 0;
    this.desktop.pitch = 0;
    this.desktop.stepDist = 0;
    this._syncDesktopCamera();
    this.hud.visible = false;
    this.hudTimer = 0;
  }

  _onSessionStart() {
    this.xrActive = true;
    this.desktop.enabled = false;
    this.rig.position.set(SPAWN.x, 0, SPAWN.z);
    this.rig.rotation.set(0, 0, 0);
    this.swingVel.set(0, 0, 0);
    this.stickVel.set(0, 0, 0);
    this.hudTimer = 34;
    for (const h of this.hands) {
      h.hasPrev = false;
      h.vel.set(0, 0, 0);
      h.stepCooldown = 0;
      h.turnLatch = false;
      h.turnCooldown = 0;
    }
  }

  _onSessionEnd() {
    this.xrActive = false;
    this.hud.visible = false;
    this.swingVel.set(0, 0, 0);
    this.stickVel.set(0, 0, 0);
  }

  enableDesktop() {
    this.desktop.enabled = true;
    this.hud.visible = false;
    this.resetPosition();
    this._requestPointerLock();
    window.focus?.();
  }

  disableDesktop() {
    this.desktop.enabled = false;
    this.desktop.keys.clear();
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock?.();
  }

  _syncDesktopCamera() {
    this.camera.position.set(0, 1.65, 0);
    this.camera.rotation.set(this.desktop.pitch, this.desktop.yaw, 0, 'YXZ');
  }

  _requestPointerLock() {
    try {
      const result = this.renderer.domElement.requestPointerLock?.();
      // Chrome returns a promise and reports refusals asynchronously.
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch (e) {
      /* pointer lock is optional */
    }
  }

  _bindDesktop() {
    const keyCodes = new Set([
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
      'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ShiftLeft', 'ShiftRight',
    ]);
    window.addEventListener('keydown', (e) => {
      if (!this.desktop.enabled) return;
      if (keyCodes.has(e.code)) {
        this.desktop.keys.add(e.code);
        if (e.code.startsWith('Arrow') || e.code === 'KeyQ' || e.code === 'KeyE') e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.desktop.keys.delete(e.code);
    });
    window.addEventListener('blur', () => this.desktop.keys.clear());

    const canvas = this.renderer.domElement;
    canvas.addEventListener('click', () => {
      if (this.desktop.enabled && document.pointerLockElement !== canvas) {
        this._requestPointerLock();
      }
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.desktop.enabled || document.pointerLockElement !== canvas) return;
      this.desktop.yaw -= e.movementX * 0.0022;
      this.desktop.pitch = Math.max(-1.15, Math.min(1.15, this.desktop.pitch - e.movementY * 0.0022));
      this._syncDesktopCamera();
    });
  }

  /* ---------------------------- collisions ---------------------------- */

  _collides(x, z) {
    const r = PLAYER_RADIUS;
    // must stay inside the hall or the service corridor
    const inHall = x > -11.98 && x < 11.98 && z > -8.98 && z < 8.98;
    const inCorridor = x > -25.98 && x < -11.6 && z > -2.18 && z < 2.18;
    if (!inHall && !inCorridor) return true;

    const cols = this.colliders;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.type === 'circle') {
        const dx = x - c.x;
        const dz = z - c.z;
        const rr = c.r + r;
        if (dx * dx + dz * dz < rr * rr) return true;
      } else {
        if (x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r) return true;
      }
    }
    return false;
  }

  /** Move with axis-separated sliding collision. Returns actual displacement. */
  _move(dx, dz) {
    const startX = this.rig.position.x;
    const startZ = this.rig.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-6) return { x: 0, z: 0, hitX: false, hitZ: false };
    const steps = Math.max(1, Math.ceil(dist / 0.06));
    const sx = dx / steps;
    const sz = dz / steps;
    let hitX = false;
    let hitZ = false;
    for (let i = 0; i < steps; i++) {
      const nx = this.rig.position.x + sx;
      if (!this._collides(nx, this.rig.position.z)) this.rig.position.x = nx;
      else hitX = true;
      const nz = this.rig.position.z + sz;
      if (!this._collides(this.rig.position.x, nz)) this.rig.position.z = nz;
      else hitZ = true;
    }
    const out = {
      x: this.rig.position.x - startX,
      z: this.rig.position.z - startZ,
      hitX,
      hitZ,
    };
    this.snapped.x += out.x;
    this.snapped.z += out.z;
    return out;
  }

  /* ------------------------------ turning ----------------------------- */

  _applyYaw(delta) {
    // Rotate around the head so the view turns in place.
    this.camera.getWorldPosition(this._pivot);
    this.rig.rotation.y += delta;
    this.rig.updateMatrixWorld(true);
    this.camera.getWorldPosition(this._after);
    this.rig.position.x += this._pivot.x - this._after.x;
    this.rig.position.z += this._pivot.z - this._after.z;
    this.snapped.yaw += delta;
  }

  snapTurn(delta, pad = null) {
    this._applyYaw(delta);
    pulse(pad, 0.32, 35);
  }

  /* ------------------------------- frame ------------------------------ */

  _computeBasis() {
    this.camera.getWorldDirection(this._dir);
    this._fwd.set(this._dir.x, 0, this._dir.z);
    if (this._fwd.lengthSq() < 1e-5) this._fwd.set(0, 0, -1);
    this._fwd.normalize();
    this._right.crossVectors(this._fwd, UP).normalize();
  }

  _frameXR(dt) {
    this._computeBasis();
    this._updateHands(dt);

    const pads = this._pads();
    let driveSum = 0;
    let latSum = 0;
    let anyGrip = false;

    for (const h of this.hands) {
      h.stepCooldown = Math.max(0, h.stepCooldown - dt);
      const gripHeld = !!h.connected && !!h.gamepad?.buttons?.[1]?.pressed;
      h.gripHeld = gripHeld;
      h.drive = 0;
      if (!gripHeld) continue;
      anyGrip = true;
      const back = -(h.vel.x * this._fwd.x + h.vel.z * this._fwd.z);
      const lat = h.vel.x * this._right.x + h.vel.z * this._right.z;
      const d = Math.max(0, back - 0.14);
      h.drive = d;
      driveSum += d;
      latSum += Math.max(-2.5, Math.min(2.5, lat));

      // one footstep + a tiny haptic tick per strong stroke
      if (d > 0.5 && h.stepCooldown <= 0) {
        h.stepCooldown = 0.3;
        const strength = 0.55 + Math.min(1, d * 0.24);
        this.audio.step(strength, h.handedness === 'left' ? 0 : 1);
        pulse(h.gamepad, 0.16, 22);
      }
    }

    // --- arm swing -----------------------------------------------------
    const SWING_ACCEL = 8.8;
    const MAX_SWING = 3.65;
    if (driveSum > 0) {
      this.swingVel.addScaledVector(this._fwd, Math.min(driveSum, 4.2) * SWING_ACCEL * dt);
      // slight sideways steer when both hands pull sideways
      const side = Math.max(-1, Math.min(1, latSum * 0.55));
      this.swingVel.addScaledVector(this._right, side * 1.6 * dt);
    }
    // little friction while gripping, more when you let go
    const drag = anyGrip ? 0.82 : 2.9;
    this.swingVel.multiplyScalar(Math.exp(-drag * dt));
    const sw = Math.hypot(this.swingVel.x, this.swingVel.z);
    if (sw > MAX_SWING) this.swingVel.multiplyScalar(MAX_SWING / sw);

    // --- thumbsticks ---------------------------------------------------
    const sl = Player.readStick(pads.left);
    const sr = Player.readStick(pads.right);
    const mx = deadzone(sl.x);
    const my = deadzone(sl.y);
    const moveMag = Math.hypot(mx, my);
    if (moveMag > 0) {
      const k = Math.min(1, moveMag) / moveMag;
      this._target
        .set(0, 0, 0)
        .addScaledVector(this._right, mx * k * 2.1)
        .addScaledVector(this._fwd, -my * k * 2.1);
      this.stickVel.lerp(this._target, 1 - Math.exp(-dt * 9));
    } else {
      this.stickVel.multiplyScalar(Math.exp(-dt * 10));
    }

    // snap turn on the right stick
    const tx = deadzone(sr.x, 0.55) / (1 - 0.55);
    for (const h of this.hands) h.turnCooldown = Math.max(0, h.turnCooldown - dt);
    if (Math.abs(tx) > 0.01) {
      const mainH = this.hands.find((h) => h.connected && (h.handedness === 'right' || (!h.handedness && h.index === 1)));
      const cd = mainH ? mainH.turnCooldown : 0;
      if (!this._turnHeld && cd <= 0) {
        this._turnHeld = true;
        this._applyYaw(-Math.sign(tx) * (Math.PI / 6));
        if (mainH) mainH.turnCooldown = 0.32;
        pulse(pads.right, 0.32, 35);
      }
    } else {
      this._turnHeld = false;
    }

    // --- HUD -----------------------------------------------------------
    if (this.xrActive) {
      if (this.hudTimer > 0) {
        this.hudTimer -= dt;
        const fade = Math.min(1, this.hudTimer / 2.2);
        this.hud.visible = true;
        this.hud.material.opacity = 0.96 * Math.max(0, fade);
      } else {
        this.hud.visible = false;
      }
    } else {
      this.hud.visible = false;
    }
  }

  _frameDesktop(dt) {
    const d = this.desktop;
    const keys = d.keys;

    // turn the preview camera
    let turn = 0;
    if (keys.has('ArrowLeft') || keys.has('KeyQ')) turn += 1;
    if (keys.has('ArrowRight') || keys.has('KeyE')) turn -= 1;
    if (turn !== 0) {
      d.yaw += turn * 1.75 * dt;
      this._syncDesktopCamera();
    }

    this._computeBasis();

    // WASD
    let f = 0;
    let r = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
    if (keys.has('KeyD')) r += 1;
    if (keys.has('KeyA')) r -= 1;
    const len = Math.hypot(f, r);
    const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3.1 : 2.1;
    if (len > 0) {
      this._target
        .set(0, 0, 0)
        .addScaledVector(this._fwd, (f / len) * speed)
        .addScaledVector(this._right, (r / len) * speed);
      this.stickVel.lerp(this._target, 1 - Math.exp(-dt * 9));
    } else {
      this.stickVel.multiplyScalar(Math.exp(-dt * 10));
    }

    // preview footsteps
    const sp = Math.hypot(this.stickVel.x, this.stickVel.z);
    if (sp > 0.3) {
      d.stepDist += sp * dt;
      if (d.stepDist > 0.74) {
        d.stepDist = 0;
        d.stepSide = 1 - d.stepSide;
        this.audio.step(0.6 + sp * 0.12, d.stepSide);
      }
    }
    this.swingVel.multiplyScalar(Math.exp(-dt * 8));
    if (this.hud) this.hud.visible = false;
  }

  _onFrame(dt) {
    if (this.xrActive) {
      this._frameXR(dt);
    } else if (this.desktop.enabled) {
      this._frameDesktop(dt);
    } else {
      return;
    }

    // combine velocities and move
    let vx = this.swingVel.x + this.stickVel.x;
    let vz = this.swingVel.z + this.stickVel.z;
    const speed = Math.hypot(vx, vz);
    const MAX_TOTAL = 4.0;
    if (speed > MAX_TOTAL) {
      vx *= MAX_TOTAL / speed;
      vz *= MAX_TOTAL / speed;
    }
    const moved = this._move(vx * dt, vz * dt);
    if (moved.hitX) {
      this.swingVel.x = 0;
      this.stickVel.x = 0;
    }
    if (moved.hitZ) {
      this.swingVel.z = 0;
      this.stickVel.z = 0;
    }

    // corridor footsteps for smooth stick motion (XR fallback)
    if (this.xrActive) {
      const stickSpeed = Math.hypot(this.stickVel.x, this.stickVel.z);
      if (stickSpeed > 0.35) {
        this._stickStepDist = (this._stickStepDist || 0) + stickSpeed * dt;
        if (this._stickStepDist > 0.74) {
          this._stickStepDist = 0;
          this.desktop.stepSide = 1 - this.desktop.stepSide;
          this.audio.step(0.5 + stickSpeed * 0.1, this.desktop.stepSide);
        }
      } else {
        this._stickStepDist = 0;
      }
    }
  }

  /* ------------------------------ debug ------------------------------- */

  debugSetPose(x, z, yaw = null) {
    this.rig.position.set(x, 0, z);
    if (yaw !== null) {
      if (this.desktop.enabled) {
        this.desktop.yaw = yaw;
        this._syncDesktopCamera();
      } else {
        this.rig.rotation.y = yaw;
      }
    }
  }

  debugSwing(seconds = 1.0, speed = 2.2) {
    // Purely for automated tests: push the player forward through the
    // same swingVel path that real hand motion uses.
    this._computeBasis();
    const step = 1 / 60;
    for (let t = 0; t < seconds; t += step) {
      this.swingVel.addScaledVector(this._fwd, speed * 8.8 * step);
      this.swingVel.multiplyScalar(Math.exp(-0.82 * step));
      const sw = Math.hypot(this.swingVel.x, this.swingVel.z);
      if (sw > 3.65) this.swingVel.multiplyScalar(3.65 / sw);
      this._move(this.swingVel.x * step, this.swingVel.z * step);
      this._computeBasis();
    }
  }

  getState() {
    return {
      x: +this.rig.position.x.toFixed(2),
      z: +this.rig.position.z.toFixed(2),
      yaw: +(this.desktop.enabled ? this.desktop.yaw : this.rig.rotation.y).toFixed(2),
      mode: this.xrActive ? 'xr' : this.desktop.enabled ? 'desktop' : 'idle',
      speed: +Math.hypot(this.swingVel.x + this.stickVel.x, this.swingVel.z + this.stickVel.z).toFixed(2),
      swingSpeed: +Math.hypot(this.swingVel.x, this.swingVel.z).toFixed(2),
      stickSpeed: +Math.hypot(this.stickVel.x, this.stickVel.z).toFixed(2),
      hud: this.hud.visible,
      hands: this.hands.map((h) => ({
        connected: h.connected,
        handedness: h.handedness,
        grip: h.gripHeld,
        drive: +h.drive.toFixed(2),
        speed: +h.vel.length().toFixed(2),
      })),
    };
  }
}

export { SPAWN };
