import * as THREE from 'three';
import { makeCanvas, canvasTexture } from './textures.js';

const SPAWN = { x: 0.4, z: 5.9 };
const PLAYER_RADIUS = 0.3; // gorilla body collider in XZ
const HAND_RADIUS = 0.11; // hand sphere for touching the world
const HAND_OFFSET = new THREE.Vector3(0, -0.065, -0.07); // palm/fingers underside in grip space
const UNSTICK_LIFT = 0.03; // hand lifts this far off a surface -> lets go
const GORILLA_EYE_HEIGHT = 0.9; // head height in game (m): human height is lowered to this

// Gorilla Tag arms: hands are fingerless palm spheres on long arms, and the
// body follows the palm 1:1 while it pushes a surface.
const MAX_HAND_STEP = 0.35; // tracking-glitch guard per frame (m)
const HAND_DEAD_SPEED = 0.15; // slower palm motion is tracking jitter (m/s)
const DOWN_PUSH_ARM_SPEED = 0.6; // downward palm push that arms a floor jump (m/s)
const JUMP_PUSH_GAIN = 2.0; // temporary release-jump gain (part 2 replaces with velocity history)

// Gorilla Tag push-off/jump feel (calibrated from gtag_1st_fan_game gorilla-locomotion.js)
const ONE_HAND_LAUNCH_MULTIPLIER = 1.45; // release jump with one hand
const TWO_HAND_LAUNCH_MULTIPLIER = 1.8; // release jump with both hands on the floor
const UPWARD_BOUNCE_BOOST = 1.7; // pushing hands down -> jump height
const FLOOR_LAUNCH_UPWARD_FACTOR = 0.45; // pushing hands along floor -> upward hop
const MAX_LAUNCH_SPEED = 8.5; // m/s cap on release jump
const MAX_VELOCITY = 8.5; // m/s cap on momentum
const VELOCITY_LIMIT = 0.9; // minimum push speed that turns into a jump
const AIR_DRAG = 2.2; // slow-down per second in the air
const GROUND_DRAG = 16; // slow-down per second on the floor (keeps landing slide)
const GRAVITY = -18; // m/s^2
const MAX_FRAME_MOVE = 0.5; // max body movement per frame from hand push (m)
const PUSH_HISTORY_FRAMES = 6; // recent push velocities used for the release jump

const UP = new THREE.Vector3(0, 1, 0);
// shoulders in avatar-local space: facing -Z, -X is the left side
const SHOULDER_LEFT = new THREE.Vector3(-0.235, 0.61, -0.015);
const SHOULDER_RIGHT = new THREE.Vector3(0.235, 0.61, -0.015);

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

  // Fingerless gorilla palm: a smooth furry mitten/stump + darker palm pad.
  add(new THREE.SphereGeometry(0.078, 14, 10), fur, 0, -0.008, -0.055).scale.set(1.0, 0.82, 1.16);
  add(new THREE.SphereGeometry(0.056, 12, 8), palm, 0, -0.042, -0.06).scale.set(0.95, 0.42, 1.05);
  // furry forearm
  add(new THREE.CapsuleGeometry(0.058, 0.2, 4, 10), fur, 0, -0.004, 0.17, Math.PI / 2, 0, 0);
  g.scale.setScalar(1.05);
  return g;
}

/** First-person gorilla body: torso, short legs/feet and shoulders. */
function makeGorillaBody() {
  const g = new THREE.Group();
  g.name = 'gorilla-body';
  const fur = new THREE.MeshStandardMaterial({
    color: 0x57524c,
    roughness: 0.95,
    emissive: 0x15130f,
    emissiveIntensity: 0.4,
  });
  const belly = new THREE.MeshStandardMaterial({
    color: 0x6b655c,
    roughness: 0.9,
    emissive: 0x1b1813,
    emissiveIntensity: 0.35,
  });
  const dark = new THREE.MeshStandardMaterial({
    color: 0x2e2a26,
    roughness: 0.9,
    emissive: 0x0d0b09,
    emissiveIntensity: 0.3,
  });
  const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    g.add(m);
    return m;
  };
  // torso, chest and hips (kept low enough that the camera at 0.9 m never
  // clips into the gorilla's own shoulders when looking down)
  add(new THREE.SphereGeometry(0.24, 18, 14), fur, 0, 0.45, 0.01, 1.0, 1.08, 0.82);
  add(new THREE.SphereGeometry(0.18, 16, 12), belly, 0, 0.46, -0.12, 0.86, 0.95, 0.5);
  add(new THREE.SphereGeometry(0.19, 16, 12), fur, 0, 0.25, 0.02, 1.06, 0.88, 0.94);
  // shoulders and neck scruff (the head itself is the VR camera)
  add(new THREE.SphereGeometry(0.1, 14, 10), fur, -0.235, 0.61, -0.01);
  add(new THREE.SphereGeometry(0.1, 14, 10), fur, 0.235, 0.61, -0.01);
  add(new THREE.SphereGeometry(0.14, 14, 10), fur, 0, 0.695, 0.015, 1.05, 0.48, 0.9);
  add(new THREE.SphereGeometry(0.075, 12, 8), fur, 0, 0.62, 0.0, 1.3, 0.6, 0.9);
  // short legs and big gorilla feet resting on the floor
  add(new THREE.CapsuleGeometry(0.075, 0.11, 4, 10), fur, -0.12, 0.17, 0.02);
  add(new THREE.CapsuleGeometry(0.075, 0.11, 4, 10), fur, 0.12, 0.17, 0.02);
  add(new THREE.SphereGeometry(0.078, 12, 9), dark, -0.125, 0.05, -0.05, 1.05, 0.6, 1.55);
  add(new THREE.SphereGeometry(0.078, 12, 9), dark, 0.125, 0.05, -0.05, 1.05, 0.6, 1.55);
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
    ctx.fillText('Рука идёт назад — ты едешь вперёд. Резко толкни пол вниз и оторви руки — прыжок.', w / 2, 148);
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
    this._shoulder = new THREE.Vector3();
    this._wrist = new THREE.Vector3();
    this._armDir = new THREE.Vector3();
    this._quatZ = new THREE.Vector3();
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._res = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, kind: null, touched: false };

    // visible gorilla: body + stretchy furry arms from shoulders to palms
    this.avatar = makeGorillaBody();
    this.avatar.visible = false;
    this.rig.add(this.avatar);
    const armMat = new THREE.MeshStandardMaterial({
      color: 0x57524c,
      roughness: 0.95,
      emissive: 0x15130f,
      emissiveIntensity: 0.4,
    });
    this.arms = [0, 1].map(() => {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.072, 1, 12), armMat);
      arm.visible = false;
      arm.frustumCulled = false;
      scene.add(arm);
      return arm;
    });

    // Gorilla Tag jump/launch physics
    this.vel = new THREE.Vector3(0, 0, 0); // m/s: x/z momentum, y = jump speed
    this.jumpY = 0; // body height above the gorilla ground
    this.grounded = true;
    this.wasTouchingSurface = false;
    this.wasTouchingFloor = false;
    this.wasTwoHandsFloor = false;
    this.pushHistory = [];
    this._downArmed = false; // last palm push was downward -> stopping it jumps
    this._push = new THREE.Vector3();
    this._avg = new THREE.Vector3();
    this._launch = new THREE.Vector3();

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
        prevRaw: new THREE.Vector3(), // raw controller palm after last frame's body move
        hasPrev: false,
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

  /**
   * Raw palm touch point + controller orientation in world space.
   * No short-arm clamp here: hands go wherever the player reaches (with the
   * lowered gorilla body the real hands are far below the game floor plane)
   * and the avatar's arms stretch from the shoulders to the palms.
   */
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

  _resetPhysics() {
    this.vel.set(0, 0, 0);
    this.jumpY = 0;
    this.grounded = true;
    this.wasTouchingSurface = false;
    this.wasTouchingFloor = false;
    this.wasTwoHandsFloor = false;
    this.pushHistory.length = 0;
    this._downArmed = false;
    for (const h of this.hands) h.hasPrev = false;
  }

  _showGorilla(visible) {
    this.avatar.visible = visible;
    if (!visible) for (const arm of this.arms) arm.visible = false;
  }

  resetPosition() {
    this.rig.position.set(SPAWN.x, 0, SPAWN.z);
    this.rig.rotation.set(0, 0, 0);
    this.swingVel.set(0, 0, 0);
    this.stickVel.set(0, 0, 0);
    this._resetPhysics();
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
      h.hasPrev = false;
      h.mesh.visible = this.xrActive && h.connected;
    }
    for (const arm of this.arms) arm.visible = false;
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
    this._resetPhysics();
    this.hudTimer = 40;
    this._showGorilla(true);
    this._resetHands();
  }

  _onSessionEnd() {
    this.xrActive = false;
    this._standHeight = null;
    this.rig.position.y = 0;
    this.hud.visible = false;
    this.swingVel.set(0, 0, 0);
    this.stickVel.set(0, 0, 0);
    this._resetPhysics();
    this._resetHands();
    this._showGorilla(false);
    for (const h of this.hands) h.mesh.visible = false;
  }

  enableDesktop() {
    this.desktop.enabled = true;
    this.hud.visible = false;
    this._showGorilla(false);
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

  /**
   * Push the body circle out of every solid it overlaps, along the nearest
   * face/radial direction. This gives smooth sliding instead of snagging on
   * corners and circles. Solids lower than the feet are skipped while jumping.
   */
  _resolveBody(x, z, feetY) {
    const r = PLAYER_RADIUS;
    const cols = this.colliders;
    for (let pass = 0; pass < 3; pass++) {
      let hit = false;
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        const top = c.top === undefined ? Infinity : c.top;
        if (feetY >= top - 0.02) continue; // jumped above this prop
        if (c.type === 'circle') {
          const dx = x - c.x;
          const dz = z - c.z;
          const rr = c.r + r;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          const d = Math.sqrt(d2);
          if (d > 1e-6) {
            x = c.x + (dx / d) * rr;
            z = c.z + (dz / d) * rr;
          } else {
            x = c.x + rr;
          }
          hit = true;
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
          const m = Math.min(penL, penR, penB, penF);
          if (m === penL) x = minX;
          else if (m === penR) x = maxX;
          else if (m === penB) z = minZ;
          else z = maxZ;
          hit = true;
        }
      }
      if (!hit) break;
    }
    return { x, z };
  }

  /** Move with smooth sliding collision. Returns actual displacement. */
  _move(dx, dz) {
    const startX = this.rig.position.x;
    const startZ = this.rig.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-6) return { x: 0, z: 0, hitX: false, hitZ: false };
    const steps = Math.max(1, Math.ceil(dist / 0.05));
    const sx = dx / steps;
    const sz = dz / steps;
    const feetY = this.xrActive ? this.jumpY : 0;
    let hitX = false;
    let hitZ = false;
    for (let i = 0; i < steps; i++) {
      const beforeX = this.rig.position.x;
      const beforeZ = this.rig.position.z;
      const res = this._resolveBody(beforeX + sx, beforeZ + sz, feetY);
      this.rig.position.x = res.x;
      this.rig.position.z = res.z;
      if (Math.abs(res.x - beforeX - sx) > 1e-4) hitX = true;
      if (Math.abs(res.z - beforeZ - sz) > 1e-4) hitZ = true;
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

  _averagePushVelocity() {
    this._avg.set(0, 0, 0);
    const hist = this.pushHistory;
    if (!hist.length) return this._avg;
    for (const s of hist) {
      this._avg.x += s.x;
      this._avg.y += s.y;
      this._avg.z += s.z;
    }
    this._avg.multiplyScalar(1 / hist.length);
    return this._avg;
  }

  /** Release jump: recent push speed becomes launch momentum + upward hop. */
  _applyLaunchVelocity() {
    const avg = this._averagePushVelocity();
    const avgSpeed = avg.length();
    this._launch.set(0, 0, 0);
    if (!this.pushHistory.length || avgSpeed < VELOCITY_LIMIT) {
      this.pushHistory.length = 0;
      return;
    }
    const both = this.wasTouchingFloor && this.wasTwoHandsFloor;
    const mult = both ? TWO_HAND_LAUNCH_MULTIPLIER : ONE_HAND_LAUNCH_MULTIPLIER;
    this._launch.copy(avg).multiplyScalar(mult);
    if (this.wasTouchingFloor) {
      const planar = Math.hypot(avg.x, avg.z);
      const upPlanar = planar * FLOOR_LAUNCH_UPWARD_FACTOR;
      const upDown = Math.max(0, avg.y) * UPWARD_BOUNCE_BOOST;
      this._launch.y = Math.max(this._launch.y, upPlanar, upDown);
    }
    if (this._launch.lengthSq() > MAX_LAUNCH_SPEED * MAX_LAUNCH_SPEED) {
      this._launch.setLength(MAX_LAUNCH_SPEED);
    }
    this.vel.copy(this._launch);
    this.pushHistory.length = 0;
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
    // turning in place is not a hand push: forget tracking history this frame
    this.pushHistory.length = 0;
    this._downArmed = false;
    this.wasTouchingSurface = false;
    for (const h of this.hands) {
      h.hasPrev = false;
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

  /** Stretch the visible furry arms from the shoulders to the palms. */
  _updateGorilla() {
    if (!this.xrActive) {
      this._showGorilla(false);
      return;
    }
    this.avatar.visible = true;
    this.avatar.updateMatrixWorld(true);
    for (let i = 0; i < this.arms.length; i++) {
      const arm = this.arms[i];
      const h = this.hands[i];
      if (!h || !h.connected || !h.mesh.visible) {
        arm.visible = false;
        continue;
      }
      // attach by controller handedness (controller index order varies in XR)
      const isLeft = h.handedness === 'left' || (!h.handedness && i === 0);
      this._shoulder.copy(isLeft ? SHOULDER_LEFT : SHOULDER_RIGHT).applyMatrix4(this.avatar.matrixWorld);
      // the palm mesh sits at the controller grip; join at its wrist end
      this._quatZ.set(0, 0, 1).applyQuaternion(h.quat);
      this._wrist.copy(h.mesh.position).addScaledVector(this._quatZ, 0.12);
      this._armDir.copy(this._wrist).sub(this._shoulder);
      const len = this._armDir.length();
      if (len < 0.03) {
        arm.visible = false;
        continue;
      }
      arm.visible = true;
      arm.position.copy(this._shoulder).addScaledVector(this._armDir, 0.5);
      arm.quaternion.setFromUnitVectors(UP, this._armDir.divideScalar(len));
      arm.scale.set(1, len, 1);
    }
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
    const baseY = GORILLA_EYE_HEIGHT - standH;
    this.rig.position.y = baseY + this.jumpY;

    // pull fresh controller poses into the rig before reading hand positions
    this.rig.updateMatrixWorld(true);
    this._computeBasis();

    // Attach the gorilla to the headset: the XR camera moves around the room
    // in rig space, so the body follows the head's xz and yaw (never walks
    // away from the camera). Vertically the body is rigidly hung below the
    // eyes (always 0.9 m under the camera), so ducking/lowering the headset
    // moves the whole gorilla down instead of letting the camera get inside
    // its own torso.
    this.avatar.position.set(
      this.camera.position.x,
      this.camera.position.y - GORILLA_EYE_HEIGHT,
      this.camera.position.z
    );
    this._euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.avatar.rotation.y = this._euler.y;

    const pads = this._pads();

    // 1) hands: raw controller palm -> clamp to world -> push off surfaces
    //    (same flow as gtag_1st_fan_game gorilla-locomotion.js)
    this._push.set(0, 0, 0);
    let touchingHands = 0;
    let touchingSurface = false;
    let touchingFloor = false;
    let floorHands = 0;
    let twoHandsFloor = false;
    for (const h of this.hands) {
      h.mode = 0;
      h.touching = false;
      if (!h.connected) {
        h.mesh.visible = false;
        h.contact = null;
        h.hasPrev = false;
        h.stepDist = 0;
        continue;
      }
      h.mesh.visible = true;
      this._handRaw(h);
      const rx = this._raw.x;
      const ry = this._raw.y;
      const rz = this._raw.z;
      h.des.set(rx, ry, rz);
      h.quat.copy(this._gripQuat);

      let dx = 0;
      let dy = 0;
      let dz = 0;
      if (h.hasPrev) {
        dx = rx - h.prevRaw.x;
        dy = ry - h.prevRaw.y;
        dz = rz - h.prevRaw.z;
        // Ignore tracking glitches and tiny hand jitter: otherwise resting
        // palms keep "pushing" and the gorilla clings to the floor.
        const step = Math.hypot(dx, dy, dz);
        if (step > MAX_HAND_STEP || step < HAND_DEAD_SPEED * dt) {
          dx = dy = dz = 0;
        }
      }

      const res = this._resolveHand(h.des, HAND_RADIUS, this._res);
      h.world.set(res.x, res.y, res.z);
      h.contact = res.touched ? res.kind : null;
      if (res.touched) {
        h.touching = true;
        h.normal.set(res.nx, res.ny, res.nz);
        touchingHands++;
        touchingSurface = true;
        h.mode = 1;
        // opposite of the hand movement pushes the body (GorillaLocomotion Player.cs)
        this._push.x -= dx;
        this._push.y -= dy;
        this._push.z -= dz;
        if (res.kind === 'floor') {
          touchingFloor = true;
          floorHands++;
        }
        // contact-point footsteps while dragging a palm over a surface
        const hd = Math.hypot(dx, dy, dz);
        if (h.hasPrev) h.stepDist += hd;
        if (h.stepDist > 0.42) {
          h.stepDist = 0;
          this.audio.step(
            0.45 + Math.min(0.5, (hd / Math.max(dt, 1e-3)) * 0.06),
            h.handedness === 'left' ? 0 : 1
          );
          pulse(h.gamepad, 0.06, 12);
        }
      } else {
        h.stepDist = 0;
      }
      h.hasPrev = true;
      h.prevRaw.set(rx, ry, rz);
    }
    if (touchingHands > 1) this._push.multiplyScalar(0.5);
    // Direct push is 1:1 with the hand stroke (Player.cs): the body moves
    // exactly opposite the palm, so the palm stays anchored on the surface.
    if (this._push.lengthSq() > MAX_FRAME_MOVE * MAX_FRAME_MOVE) this._push.setLength(MAX_FRAME_MOVE);
    twoHandsFloor = touchingFloor && floorHands >= 2;

    // 2) body: push-off, release jump, gravity and drag
    const pushActive = touchingHands > 0 && this._push.lengthSq() > 1e-10;
    if (pushActive) {
      // hand strokes move the body right now (sliding collision).
      // 1:1 with the palm stroke: the palm stays anchored on the surface.
      const moved = this._move(this._push.x, this._push.z);
      // pushing down against the floor lifts the body
      this.jumpY += this._push.y;

      this.vel.set(moved.x / dt, this._push.y / dt, moved.z / dt);

      // remember recent push velocities for the release jump
      const jumpGain = JUMP_PUSH_GAIN / dt;
      this.pushHistory.push({
        x: this._push.x * jumpGain,
        y: this._push.y * jumpGain,
        z: this._push.z * jumpGain,
      });
      if (this.pushHistory.length > PUSH_HISTORY_FRAMES) this.pushHistory.shift();

      // a downward palm push arms the floor jump; a sideways stroke cancels it
      this._downArmed = this._push.y / dt > DOWN_PUSH_ARM_SPEED;

      if (this.jumpY > 0.03) {
        this.vel.y = Math.min(this.vel.y, 0) + GRAVITY * dt;
        this.jumpY += this.vel.y * dt;
      }
    } else {
      // A downward push ends either when the palms leave the surface or when
      // the stroke stops / slows to jitter (with 1:1 anchoring the palm cannot
      // push through the floor, so stopping the stroke releases the jump).
      const releaseFromSurface = this.wasTouchingSurface && !touchingSurface;
      const jumpFromPushDown = touchingSurface && this._downArmed;
      if (releaseFromSurface || jumpFromPushDown) {
        this._applyLaunchVelocity();
      } else if (!touchingSurface) {
        this.pushHistory.length = 0;
      }
      this._downArmed = false;

      // gravity + coasting (air momentum or ground drag)
      this.vel.y += GRAVITY * dt;
      this._move(this.vel.x * dt, this.vel.z * dt);
      this.jumpY += this.vel.y * dt;
    }

    // floor clamp (jumpY = body height above the gorilla ground)
    if (this.jumpY < 0) {
      this.jumpY = 0;
      if (this.vel.y < 0) this.vel.y = 0;
    }
    this.grounded = this.jumpY <= 0.01 && this.vel.y <= 0.05;

    // drag: stops fast on the floor, keeps jump speed in the air
    const drag = this.grounded ? GROUND_DRAG : AIR_DRAG;
    const dragK = Math.max(0, 1 - drag * dt);
    this.vel.x *= dragK;
    this.vel.y *= dragK;
    this.vel.z *= dragK;
    if (this.vel.lengthSq() > MAX_VELOCITY * MAX_VELOCITY) this.vel.setLength(MAX_VELOCITY);

    this.rig.position.y = baseY + this.jumpY;

    this.wasTouchingSurface = touchingSurface;
    this.wasTouchingFloor = touchingFloor;
    this.wasTwoHandsFloor = twoHandsFloor;

    // Re-read controller palms after moving the rig: next frame's deltas are
    // real hand motion only, not the body translation.
    this.rig.updateMatrixWorld(true);
    for (const h of this.hands) {
      if (!h.connected) continue;
      this._handRaw(h);
      h.prevRaw.set(this._raw.x, this._raw.y, this._raw.z);
      const res = this._resolveHand(this._raw, HAND_RADIUS, this._res);
      h.world.set(res.x, res.y, res.z);
      this._setHandMesh(h, h.world);
    }
    this._updateGorilla();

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
      jumpY: +this.jumpY.toFixed(2),
      velX: +this.vel.x.toFixed(2),
      velY: +this.vel.y.toFixed(2),
      velZ: +this.vel.z.toFixed(2),
      velSpeed: +this.vel.length().toFixed(2),
      grounded: this.grounded,
      pushSamples: this.pushHistory.length,
      hud: this.hud.visible,
      hands: this.hands.map((h) => ({
        connected: h.connected,
        handedness: h.handedness,
        touching: h.touching,
        contact: h.contact,
        touchX: +h.world.x.toFixed(2),
        touchY: +h.world.y.toFixed(2),
        touchZ: +h.world.z.toFixed(2),
        rawY: +h.des.y.toFixed(2),
        drawnY: +h.world.y.toFixed(2),
      })),
    };
  }
}

export { SPAWN };
