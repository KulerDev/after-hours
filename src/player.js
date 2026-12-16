import * as THREE from 'three';
import { makeCanvas, canvasTexture } from './textures.js';

const SPAWN = { x: 0.4, z: 5.9 };
const PLAYER_RADIUS = 0.3; // gorilla body collider in XZ
const HAND_RADIUS = 0.11; // hand sphere for touching the world
const HAND_OFFSET = new THREE.Vector3(0, -0.065, -0.07); // palm/fingers underside in grip space
const UNSTICK_LIFT = 0.03; // hand lifts this far off a surface -> lets go
const GORILLA_EYE_HEIGHT = 0.9; // head height in game (m): human height is lowered to this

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
/*  Simple gorilla: big furry hands + a head seen when looking down     */
/* ------------------------------------------------------------------ */

function makeGorillaHand(isLeft) {
  const g = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({
    color: 0x57524c,
    roughness: 0.95,
    emissive: 0x15130f,
    emissiveIntensity: 0.4,
  });
  const palm = new THREE.MeshStandardMaterial({
    color: 0x2e2a26,
    roughness: 0.9,
    emissive: 0x0d0b09,
    emissiveIntensity: 0.3,
  });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    g.add(m);
    return m;
  };

  // furry back of the hand + darker palm pad
  add(new THREE.SphereGeometry(0.075, 12, 9), fur, 0, -0.004, -0.045).scale.set(0.95, 0.6, 1.15);
  add(new THREE.SphereGeometry(0.052, 10, 7), palm, 0, -0.035, -0.045).scale.set(0.9, 0.38, 1.05);
  // four thick curled fingers
  for (let i = 0; i < 4; i++) {
    const x = -0.045 + i * 0.03;
    add(new THREE.CapsuleGeometry(0.021, 0.038, 4, 8), fur, x, -0.036, -0.112, 1.15, 0, 0);
    add(new THREE.SphereGeometry(0.022, 8, 6), fur, x, -0.026, -0.14);
  }
  // thumb on the inner side
  const s = isLeft ? 1 : -1;
  add(new THREE.CapsuleGeometry(0.024, 0.04, 4, 8), fur, s * 0.072, -0.022, -0.07, 0.5, 0, s * 0.85);
  // furry forearm
  add(new THREE.CapsuleGeometry(0.058, 0.2, 4, 10), fur, 0, -0.004, 0.17, Math.PI / 2, 0, 0);
  g.scale.setScalar(1.05);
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
    ctx.fillText('ХОДИ НА РУКАХ', w / 2, 55);

    ctx.fillStyle = '#f1ead6';
    ctx.font = '700 26px "PT Mono", "Courier New", monospace';
    ctx.fillText('Опусти руки — длинные лапы сами коснутся пола. Кнопки не нужны.', w / 2, 110);
    ctx.fillStyle = '#d5ccb2';
    ctx.fillText('Рука на полу, стене или предмете идёт назад — ты едешь вперёд.', w / 2, 148);
    ctx.fillStyle = '#e6b43c';
    ctx.font = '25px "PT Mono", "Courier New", monospace';
    ctx.fillText('Левый стик — запасной шаг  ·  Правый стик — поворот на 30°', w / 2, 204);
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
    this._handWorld = new THREE.Vector3();
    this._gripPos = new THREE.Vector3();
    this._gripQuat = new THREE.Quaternion();
    this._gripScale = new THREE.Vector3();
    this._raw = new THREE.Vector3();
    this._off = new THREE.Vector3();
    this._res = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, kind: null, touched: false };
    this._touches = [
      { h: null, cx: 0, cz: 0 },
      { h: null, cx: 0, cz: 0 },
    ];

    this._standHeight = null;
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

      const mesh = makeGorillaHand(i === 0);
      mesh.visible = false;
      // hand meshes live in world space: they are clamped to surfaces
      // independently of the controller, like the Gorilla Tag hand followers
      this.scene.add(mesh);

      const h = {
        index: i,
        controller,
        grip,
        mesh,
        connected: false,
        handedness: null,
        gamepad: null,
        des: new THREE.Vector3(), // desired (arm-extended) touch point, world
        quat: new THREE.Quaternion(),
        prev: new THREE.Vector3(), // touch point after last frame's body move
        stick: new THREE.Vector3(), // current contact point on the surface
        normal: new THREE.Vector3(0, 1, 0),
        world: new THREE.Vector3(), // where the hand is drawn
        touching: false,
        justTouched: false,
        contact: null,
        stepDist: 0,
        stepCooldown: 0,
      };
      this.hands.push(h);

      controller.addEventListener('connected', (event) => {
        h.connected = true;
        h.handedness = event.data?.handedness || null;
        h.gamepad = event.data?.gamepad || null;
        h.touching = false;
        h.justTouched = false;
        h.contact = null;
        h.stepDist = 0;
        h.mesh.visible = this.xrActive;
      });
      controller.addEventListener('disconnected', () => {
        h.connected = false;
        h.gamepad = null;
        h.touching = false;
        h.justTouched = false;
        h.contact = null;
        h.stepDist = 0;
        h.mesh.visible = false;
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

  /** Raw palm/finger touch point + controller orientation in world space. */
  _handRaw(h) {
    h.grip.matrixWorld.decompose(this._gripPos, this._gripQuat, this._gripScale);
    this._off.copy(HAND_OFFSET).applyQuaternion(this._gripQuat);
    this._raw.copy(this._gripPos).add(this._off);
  }

  /** Put the hand mesh so that its touch point is at pos. */
  _setHandMesh(h, pos) {
    this._off.copy(HAND_OFFSET).applyQuaternion(h.quat);
    h.mesh.position.copy(pos).sub(this._off);
    h.mesh.quaternion.copy(h.quat);
    h.world.copy(pos);
  }

  /**
   * Push a hand sphere out of floor, walls and props (3D: props have a top)
   * and report the contact normal. This is what stops hands clipping through
   * the level and what hands push off.
   */
  _resolveHand(p, r, out) {
    let x = p.x;
    let y = p.y;
    let z = p.z;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let kind = null;
    let touched = false;
    let horiz = false;
    const cols = this.colliders;

    for (let pass = 0; pass < 2; pass++) {
      let hit = false;
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        const top = c.top === undefined ? Infinity : c.top;
        if (y - r >= top) continue; // hand is above this prop
        if (c.type === 'circle') {
          const dx = x - c.x;
          const dz = z - c.z;
          const rr = c.r + r;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2);
          const sidePen = rr - d;
          const upPen = top === Infinity ? Infinity : top + r - y;
          if (upPen <= sidePen) {
            y += upPen;
            if (!horiz) { nx = 0; ny = 1; nz = 0; }
            kind = 'prop';
          } else {
            const ux = d > 1e-6 ? dx / d : 1;
            const uz = d > 1e-6 ? dz / d : 0;
            x = c.x + ux * rr;
            z = c.z + uz * rr;
            nx = ux; ny = 0; nz = uz; horiz = true;
            kind = 'prop';
          }
          hit = touched = true;
        } else {
          const minX = c.minX - r;
          const maxX = c.maxX + r;
          const minZ = c.minZ - r;
          const maxZ = c.maxZ + r;
          if (x <= minX || x >= maxX || z <= minZ || z >= maxZ) continue;
          const penL = x - minX;
          const penR = maxX - x;
          const penB = z - minZ;
          const penF = maxZ - z;
          const sidePen = Math.min(penL, penR, penB, penF);
          const upPen = top === Infinity ? Infinity : top + r - y;
          if (upPen <= sidePen) {
            y += upPen;
            if (!horiz) { nx = 0; ny = 1; nz = 0; }
            kind = 'prop';
          } else {
            if (sidePen === penL) { x = minX; nx = -1; ny = 0; nz = 0; }
            else if (sidePen === penR) { x = maxX; nx = 1; ny = 0; nz = 0; }
            else if (sidePen === penB) { z = minZ; nx = 0; ny = 0; nz = -1; }
            else { z = maxZ; nx = 0; ny = 0; nz = 1; }
            horiz = true;
            kind = 'prop';
          }
          hit = touched = true;
        }
      }
      if (!hit) break;
    }

    // walls of the playable area (hall + service corridor)
    const hx1 = -12 + r, hx2 = 12 - r, hz1 = -9 + r, hz2 = 9 - r;
    const cx1 = -26 + r, cx2 = -11.5 - r, cz1 = -2.2 + r, cz2 = 2.2 - r;
    const inHall = x >= hx1 && x <= hx2 && z >= hz1 && z <= hz2;
    const inCorr = x >= cx1 && x <= cx2 && z >= cz1 && z <= cz2;
    if (!inHall && !inCorr) {
      const ax = Math.min(hx2, Math.max(hx1, x));
      const az = Math.min(hz2, Math.max(hz1, z));
      const bx = Math.min(cx2, Math.max(cx1, x));
      const bz = Math.min(cz2, Math.max(cz1, z));
      const da = (x - ax) ** 2 + (z - az) ** 2;
      const db = (x - bx) ** 2 + (z - bz) ** 2;
      const px = da <= db ? ax : bx;
      const pz = da <= db ? az : bz;
      const ddx = px - x;
      const ddz = pz - z;
      const dl = Math.hypot(ddx, ddz) || 1;
      nx = ddx / dl; ny = 0; nz = ddz / dl; horiz = true;
      x = px;
      z = pz;
      kind = 'wall';
      touched = true;
    }

    // floor
    if (y < r) {
      y = r;
      if (!horiz) { nx = 0; ny = 1; nz = 0; kind = 'floor'; }
      touched = true;
    }

    out.x = x; out.y = y; out.z = z;
    out.nx = nx; out.ny = ny; out.nz = nz;
    out.kind = kind;
    out.touched = touched;
    return out;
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

  _resetHands() {
    for (const h of this.hands) {
      h.touching = false;
      h.justTouched = false;
      h.contact = null;
      h.stepDist = 0;
      h.stepCooldown = 0;
      h.turnCooldown = 0;
      h.normal.set(0, 1, 0);
      h.mesh.visible = this.xrActive && h.connected;
    }
    this._turnHeld = false;
  }

  _onSessionStart() {
    this.xrActive = true;
    this.desktop.enabled = false;
    this._standHeight = null;
    this.rig.position.set(SPAWN.x, 0, SPAWN.z);
    this.rig.rotation.set(0, 0, 0);
    this.swingVel.set(0, 0, 0);
    this.stickVel.set(0, 0, 0);
    this.hudTimer = 40;
    this._resetHands();
  }

  _onSessionEnd() {
    this.xrActive = false;
    this._standHeight = null;
    this.rig.position.y = 0;
    this.hud.visible = false;
    this.swingVel.set(0, 0, 0);
    this.stickVel.set(0, 0, 0);
    this._resetHands();
    for (const h of this.hands) h.mesh.visible = false;
  }

  enableDesktop() {
    this.desktop.enabled = true;
    this.hud.visible = false;
    for (const h of this.hands) h.mesh.visible = false;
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

  _inPlayArea(x, z, margin) {
    const inHall = x > -12 + margin && x < 12 - margin && z > -9 + margin && z < 9 - margin;
    const inCorridor = x > -26 + margin && x < -11.5 && z > -2.2 + margin && z < 2.2 - margin;
    return inHall || inCorridor;
  }

  _collides(x, z) {
    const r = PLAYER_RADIUS;
    // the gorilla body must stay inside the hall or the service corridor
    if (!this._inPlayArea(x, z, r)) return true;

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
    // turning in place lifts the hands off whatever they were holding
    for (const h of this.hands) {
      h.touching = false;
      h.justTouched = false;
      h.contact = null;
      h.stepDist = 0;
    }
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
    // Gorilla Tag body: lower the rig under the tracked headset so the camera
    // sits at gorilla eye height (~0.9 m). Lowering by your real height minus
    // 0.9 m makes hanging arms reach the game floor naturally.
    const headY = this.camera.position.y; // real headset height (local-floor)
    if (headY > 0.8) {
      const clamped = Math.min(2.1, Math.max(1.2, headY));
      if (this._standHeight == null) this._standHeight = clamped;
      else if (clamped > this._standHeight) {
        this._standHeight = Math.min(2.1, this._standHeight + (clamped - this._standHeight) * 0.3);
      }
    }
    const standH = this._standHeight ?? 1.65;
    this.rig.position.y = GORILLA_EYE_HEIGHT - standH;

    // pull fresh controller poses into the rig before reading hand positions
    this.rig.updateMatrixWorld(true);
    this._computeBasis();

    const pads = this._pads();
    let touchCount = 0;

    // 1) hands: desired pose -> arm stretch -> collide or keep pushing
    for (const h of this.hands) {
      h.stepCooldown = Math.max(0, h.stepCooldown - dt);
      h.mode = 0;
      if (!h.connected) {
        h.mesh.visible = false;
        h.touching = false;
        h.contact = null;
        h.stepDist = 0;
        continue;
      }
      h.mesh.visible = true;
      this._handRaw(h);
      h.des.set(this._raw.x, this._raw.y, this._raw.z);
      h.quat.copy(this._gripQuat);

      if (h.touching) {
        // let go if the hand is lifted off its surface
        const dx = h.des.x - h.prev.x;
        const dy = h.des.y - h.prev.y;
        const dz = h.des.z - h.prev.z;
        const outN = dx * h.normal.x + dy * h.normal.y + dz * h.normal.z;
        const dl = Math.hypot(dx, dy, dz);
        if (outN > UNSTICK_LIFT + 0.28 * dl) {
          h.touching = false;
          h.contact = null;
          h.stepDist = 0;
        }
      }

      if (h.touching) {
        // Gorilla Tag rule: a touching hand stays planted while the body is
        // pulled to the opposite side of the hand's movement.
        let cx = h.stick.x - h.des.x;
        let cz = h.stick.z - h.des.z;
        const cm = Math.hypot(cx, cz);
        const MAX_STEP = 0.24; // tracking-glitch guard, ~14 m/s at 60 Hz
        if (cm > MAX_STEP) {
          cx *= MAX_STEP / cm;
          cz *= MAX_STEP / cm;
        }
        h.mode = 1;
        const t = this._touches[touchCount++];
        t.h = h;
        t.cx = cx;
        t.cz = cz;
        continue;
      }

      // free hand: clamp it to the world; touching a surface starts a stroke
      const res = this._resolveHand(h.des, HAND_RADIUS, this._res);
      if (res.touched) {
        h.touching = true;
        h.mode = 2;
        h.stick.set(res.x, res.y, res.z);
        h.normal.set(res.nx, res.ny, res.nz);
        h.contact = res.kind;
        h.stepDist = 0;
        h.prev.copy(h.des);
        pulse(h.gamepad, 0.07, 10);
      } else {
        h.contact = null;
        h.prev.copy(h.des);
        this._setHandMesh(h, h.des);
      }
    }

    // 2) move the body: one hand = full stroke, two hands = average
    let moveX = 0;
    let moveZ = 0;
    if (touchCount > 0) {
      let mx = 0;
      let mz = 0;
      for (let i = 0; i < touchCount; i++) {
        mx += this._touches[i].cx;
        mz += this._touches[i].cz;
      }
      if (touchCount > 1) {
        mx /= touchCount;
        mz /= touchCount;
      }
      const moved = this._move(mx, mz);
      moveX = moved.x;
      moveZ = moved.z;
    }

    // 3) keep touching hands on their surfaces after the body moved
    for (const h of this.hands) {
      if (h.mode === 0) continue;
      h.prev.set(h.des.x + moveX, h.des.y, h.des.z + moveZ);
      const sd =
        (h.prev.x - h.stick.x) * h.normal.x +
        (h.prev.y - h.stick.y) * h.normal.y +
        (h.prev.z - h.stick.z) * h.normal.z;
      if (sd > UNSTICK_LIFT) {
        // the body (or the other hand) pulled the surface away: let go
        h.touching = false;
        h.contact = null;
        h.stepDist = 0;
        this._setHandMesh(h, h.prev);
        continue;
      }
      // slide the contact point along the surface, staying under the hand
      h.stick.set(
        h.prev.x - h.normal.x * sd,
        h.prev.y - h.normal.y * sd,
        h.prev.z - h.normal.z * sd
      );
      this._setHandMesh(h, h.stick);
      if (h.mode === 1) {
        h.stepDist += Math.hypot(moveX, moveZ);
        if (h.stepDist > 0.55 && h.stepCooldown <= 0) {
          h.stepDist = 0;
          h.stepCooldown = 0.22;
          const sp = Math.hypot(moveX, moveZ) / Math.max(dt, 1e-3);
          this.audio.step(0.45 + Math.min(0.5, sp * 0.05), h.handedness === 'left' ? 0 : 1);
          pulse(h.gamepad, 0.14, 18);
        }
      }
    }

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
      this.swingVel.addScaledVector(this._fwd, speed * 1.5 * step);
      this.swingVel.multiplyScalar(Math.exp(-1.1 * step));
      const sw = Math.hypot(this.swingVel.x, this.swingVel.z);
      if (sw > 4.4) this.swingVel.multiplyScalar(4.4 / sw);
      this._move(this.swingVel.x * step, this.swingVel.z * step);
      this._computeBasis();
    }
  }

  getState() {
    return {
      x: +this.rig.position.x.toFixed(2),
      z: +this.rig.position.z.toFixed(2),
      yaw: +(this.desktop.enabled ? this.desktop.yaw : this.rig.rotation.y).toFixed(2),
      rigY: +this.rig.position.y.toFixed(2),
      headWorldY: +(this.rig.position.y + this.camera.position.y).toFixed(2),
      standHeight: this._standHeight == null ? null : +this._standHeight.toFixed(2),
      mode: this.xrActive ? 'xr' : this.desktop.enabled ? 'desktop' : 'idle',
      speed: +Math.hypot(this.swingVel.x + this.stickVel.x, this.swingVel.z + this.stickVel.z).toFixed(2),
      swingSpeed: +Math.hypot(this.swingVel.x, this.swingVel.z).toFixed(2),
      stickSpeed: +Math.hypot(this.stickVel.x, this.stickVel.z).toFixed(2),
      hud: this.hud.visible,
      hands: this.hands.map((h) => ({
        connected: h.connected,
        handedness: h.handedness,
        touching: h.touching,
        contact: h.contact,
        touchX: +h.stick.x.toFixed(2),
        touchY: +h.stick.y.toFixed(2),
        touchZ: +h.stick.z.toFixed(2),
        rawY: +h.des.y.toFixed(2),
        drawnY: +h.world.y.toFixed(2),
      })),
    };
  }
}

export { SPAWN };
