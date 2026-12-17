import * as THREE from 'three';
import * as TX from './textures.js';
import { createSignSet, signTexture, labelTexture } from './signs.js';

const PI = Math.PI;

/**
 * Хаб «ТЦ Горизонт»: главный зал + служебный коридор.
 * Никаких других уровней здесь нет — только атмосфера и место для теста ходьбы.
 */
export function buildWorld(scene, renderer) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  scene.background = new THREE.Color(0x080807);
  scene.fog = new THREE.FogExp2(0x14110b, 0.019);

  const signs = createSignSet(aniso);
  const T = {
    floor: TX.makeFloorTexture(aniso),
    carpet: TX.makeCarpetTexture(aniso),
    wall: TX.makeWallTexture(aniso),
    ceiling: TX.makeCeilingTexture(aniso),
    shutter: TX.makeShutterTexture(aniso),
    door: TX.makeDoorTexture(aniso),
  };

  const root = new THREE.Group();
  scene.add(root);
  const colliders = [];
  const flickers = [];
  // top = height of the solid for hand collisions (body collision ignores it)
  const boxCol = (minX, maxX, minZ, maxZ, top = Infinity) => colliders.push({ type: 'box', minX, maxX, minZ, maxZ, top });
  const circleCol = (x, z, r, top = Infinity) => colliders.push({ type: 'circle', x, z, r, top });

  /* ------------------------------ helpers ------------------------------ */

  const std = (color, roughness = 0.85, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });

  const M = {
    trim: std(0x33261c, 0.82),
    metalDark: std(0x2a2f2e, 0.45, 0.6),
    metal: std(0x858b87, 0.36, 0.78),
    stone: std(0xb2a88f, 0.74),
    stoneDark: std(0x837a67, 0.82),
    pillar: std(0xa89d85, 0.84),
    desk: std(0x2b504e, 0.58),
    wood: std(0x62492f, 0.8),
    brass: std(0xb18d49, 0.34, 0.82),
    housing: std(0x4b4a42, 0.65, 0.25),
    soil: std(0x2a2018, 1),
    pot: std(0x4a3930, 0.88),
    red: std(0x8f2b25, 0.6),
    leaf: std(0x334d38, 0.9),
    leaf2: std(0x435b3e, 0.9),
    leafDead: std(0x5e4930, 0.95),
    fabric: std(0x4a3228, 0.95),
  };

  const box = (w, h, d, mat, x, y, z, parent = root) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const plane = (w, h, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = root) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  };
  /** Local wall frame: +Z points into the room, +X runs along the wall. */
  const wallGroup = (x, z, yaw) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    root.add(g);
    return g;
  };

  const paperMat = (tex, glow = 0.13) =>
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.9,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: glow,
    });
  const signMat = (tex, glow = 0.3) =>
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.72,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: glow,
    });
  const screenMat = (tex, glow = 0.86, tint = 0xffffff) =>
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.35,
      emissive: 0xffffff,
      emissiveMap: tex,
      emissiveIntensity: glow,
      color: tint,
    });

  const tileMat = (base, rx, ry, color = 0xffffff) => {
    const map = TX.cloneRepeat(base, rx, ry, aniso);
    return new THREE.MeshStandardMaterial({ map, color, roughness: 0.72 });
  };
  const wallMat = (len, h, color = 0xffffff) => {
    const map = TX.cloneRepeat(T.wall, len / 2, h / 2.1, aniso);
    return new THREE.MeshStandardMaterial({ map, color, roughness: 0.93 });
  };
  const shutterMat = (w, h, color = 0xb9b5a9) => {
    const map = TX.cloneRepeat(T.shutter, w, h, aniso);
    return new THREE.MeshStandardMaterial({
      map,
      color,
      roughness: 0.52,
      metalness: 0.42,
      emissive: 0xffffff,
      emissiveMap: map,
      emissiveIntensity: 0.035,
    });
  };

  /* ------------------------- shell: floors & ceilings ------------------- */

  plane(24, 18, tileMat(T.floor, 12, 9), 0, 0, 0, -PI / 2);
  plane(14.3, 4.4, tileMat(T.carpet, 9.5, 2.93), -19.15, 0.008, 0, -PI / 2);
  box(0.16, 0.022, 4.36, M.brass, -11.99, 0.012, 0); // threshold strip at the arch

  const ceilMain = TX.cloneRepeat(T.ceiling, 10, 7.5, aniso);
  const ceilCorr = TX.cloneRepeat(T.ceiling, 5.95, 1.84, aniso);
  plane(24, 18, new THREE.MeshStandardMaterial({ map: ceilMain, roughness: 1, side: THREE.DoubleSide }), 0, 4.2, 0, PI / 2);
  plane(14.3, 4.4, new THREE.MeshStandardMaterial({ map: ceilCorr, roughness: 1, side: THREE.DoubleSide }), -19.15, 3.0, 0, PI / 2);

  /* ------------------------------- walls ------------------------------- */

  // Each wall: visible box + matching AABB collider.
  box(24.4, 4.2, 0.2, wallMat(24.4, 4.2), 0, 2.1, -9.1);
  boxCol(-12.2, 12.2, -9.2, -9.0);
  box(24.4, 4.2, 0.2, wallMat(24.4, 4.2), 0, 2.1, 9.1);
  boxCol(-12.2, 12.2, 9.0, 9.2);
  box(0.2, 4.2, 18.4, wallMat(18.4, 4.2), 12.1, 2.1, 0);
  boxCol(12.0, 12.2, -9.2, 9.2);
  // west wall with an opening to the corridor (z -2.2..2.2)
  box(0.2, 4.2, 6.8, wallMat(6.8, 4.2), -12.1, 2.1, -5.6);
  boxCol(-12.2, -12.0, -9.0, -2.2);
  box(0.2, 4.2, 6.8, wallMat(6.8, 4.2), -12.1, 2.1, 5.6);
  boxCol(-12.2, -12.0, 2.2, 9.0);
  box(0.2, 1.2, 4.4, wallMat(4.4, 1.2), -12.1, 3.6, 0); // header over the arch
  // corridor walls
  box(14.2, 3.0, 0.2, wallMat(14.2, 3.0), -19.1, 1.5, -2.3);
  boxCol(-26.2, -12.0, -2.4, -2.2);
  box(14.2, 3.0, 0.2, wallMat(14.2, 3.0), -19.1, 1.5, 2.3);
  boxCol(-26.2, -12.0, 2.2, 2.4);
  box(0.2, 3.0, 4.8, wallMat(4.8, 3.0), -26.1, 1.5, 0);
  boxCol(-26.2, -26.0, -2.4, 2.4);

  // arch trim
  box(0.36, 3.0, 0.24, M.trim, -12.02, 1.5, -2.26);
  box(0.36, 3.0, 0.24, M.trim, -12.02, 1.5, 2.26);
  box(0.36, 0.22, 4.8, M.trim, -12.02, 3.02, 0);
  boxCol(-12.24, -11.8, -2.42, -2.1);
  boxCol(-12.24, -11.8, 2.1, 2.42);

  // baseboards
  const base = M.trim;
  box(24, 0.16, 0.07, base, 0, 0.08, -8.965);
  box(24, 0.16, 0.07, base, 0, 0.08, 8.965);
  box(0.07, 0.16, 18, base, 11.965, 0.08, 0);
  box(0.07, 0.16, 6.8, base, -11.965, 0.08, -5.6);
  box(0.07, 0.16, 6.8, base, -11.965, 0.08, 5.6);
  box(14.2, 0.16, 0.07, base, -19.1, 0.08, -2.165);
  box(14.2, 0.16, 0.07, base, -19.1, 0.08, 2.165);
  box(0.07, 0.16, 4.4, base, -25.965, 0.08, 0);

  /* ------------------------------- lights ------------------------------ */

  const hemi = new THREE.HemisphereLight(0xffecc4, 0x4d4030, 0.62);
  scene.add(hemi);

  const fixtureColor = 0xffe1ae;
  function addFixture({ x, z, y = 4.13, w = 1.8, d = 0.66, base = 1, color = fixtureColor, light = 0, lightDist = 17, lightY = null, mode = 'steady', seed = 1 }) {
    box(w + 0.12, 0.05, d + 0.12, M.housing, x, y + 0.03, z);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const p = plane(w, d, mat, x, y, z, PI / 2);
    p.material.side = THREE.DoubleSide;
    const c = new THREE.Color(color);
    mat.color.copy(c).multiplyScalar(base);
    let pl = null;
    if (light > 0) {
      pl = new THREE.PointLight(color, light, lightDist, 2);
      pl.position.set(x, lightY ?? y - 0.38, z);
      root.add(pl);
    }
    const f = { mat, color: c, base, light: pl, baseInt: light, mode, seed, nextBurst: 1.5 + Math.random() * 4, burstUntil: 0 };
    flickers.push(f);
    return f;
  }

  // Main hall fixtures on a 4 x 3 ceiling grid. Five of them carry real lights.
  const gridX = [-7.8, -2.6, 2.6, 7.8];
  const gridZ = [-5.8, 0.2, 6.2];
  const mainSpec = {
    '-7.8,-5.8': { base: 1, light: 46, seed: 1 },
    '-2.6,-5.8': { base: 0.32, seed: 2 },
    '2.6,-5.8': { base: 1, light: 40, seed: 3 },
    '7.8,-5.8': { base: 0.82, mode: 'soft', seed: 4 },
    '-7.8,0.2': { base: 0.04, seed: 5 },
    '-2.6,0.2': { base: 0.72, seed: 6 },
    '2.6,0.2': { base: 0.72, seed: 7 },
    '7.8,0.2': { base: 1, light: 38, seed: 8 },
    '-7.8,6.2': { base: 1, light: 34, seed: 9 },
    '-2.6,6.2': { base: 1, light: 40, mode: 'heavy', seed: 10 },
    '2.6,6.2': { base: 0.8, seed: 11 },
    '7.8,6.2': { base: 0.24, seed: 12 },
  };
  for (const x of gridX) {
    for (const z of gridZ) {
      addFixture({ x, z, ...mainSpec[`${x},${z}`] });
    }
  }

  // Corridor: 4 fixtures, two real lights.
  addFixture({ x: -14.8, z: 0, y: 2.93, w: 1.05, d: 0.4, base: 1, light: 19, lightDist: 11, lightY: 2.55, seed: 21 });
  addFixture({ x: -17.8, z: 0, y: 2.93, w: 1.05, d: 0.4, base: 0.86, mode: 'soft', seed: 22 });
  addFixture({ x: -20.8, z: 0, y: 2.93, w: 1.05, d: 0.4, base: 1, light: 18, lightDist: 11, lightY: 2.55, seed: 23 });
  addFixture({ x: -23.8, z: 0, y: 2.93, w: 1.05, d: 0.4, base: 0.8, mode: 'heavy', seed: 24 });

  // Ceiling vents for a little texture
  const ventMat = std(0x252724, 0.7, 0.4);
  box(0.9, 0.03, 0.45, ventMat, 4.2, 4.185, -7.2);
  box(0.9, 0.03, 0.45, ventMat, -4.5, 4.185, 3.4);

  /* ------------------------ backlit / printed panels -------------------- */

  const panel = (tex, w, h, x, y, z, yaw, opts = {}) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    root.add(g);
    if (opts.frame !== false) {
      box(w + 0.08, h + 0.08, 0.035, opts.frameMat || M.metalDark, 0, 0, -0.02, g);
    }
    const mat = opts.screen ? screenMat(tex, opts.glow ?? 0.9, opts.tint ?? 0xffffff) : opts.emissive ? signMat(tex, opts.glow ?? 0.3) : paperMat(tex, opts.glow ?? 0.13);
    const p = plane(w, h, mat, 0, 0, 0.006, 0, 0, opts.tilt || 0, g);
    return { group: g, mesh: p };
  };

  const hanging = (tex, w, h, x, y, z, yaw = 0, top = 4.2) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    root.add(g);
    box(w + 0.05, h + 0.05, 0.035, M.metalDark, 0, 0, 0, g);
    plane(w, h, screenMat(tex, 0.42, 0xcac6b8), 0, 0, 0.021, 0, 0, 0, g);
    plane(w, h, screenMat(tex, 0.42, 0xcac6b8), 0, 0, -0.021, 0, PI, 0, g);
    const wireLen = top - (y + h / 2);
    for (const dx of [-w * 0.36, w * 0.36]) {
      box(0.012, wireLen, 0.012, M.metalDark, dx, h / 2 + wireLen / 2, 0, g);
    }
  };

  /* -------------------------------- south ------------------------------- */

  // Main entrance: shutter, logo, taped notice, sickly light leaking underneath
  const southMain = wallGroup(0, 8.955, PI);
  plane(5.0, 3.0, shutterMat(5.0, 3.0), 0, 1.5, 0.02, 0, 0, 0, southMain);
  box(0.24, 3.3, 0.2, M.metalDark, -2.62, 1.65, 0.06, southMain);
  box(0.24, 3.3, 0.2, M.metalDark, 2.62, 1.65, 0.06, southMain);
  box(5.5, 0.24, 0.2, M.metalDark, 0, 3.32, 0.06, southMain);
  plane(4.8, 0.05, new THREE.MeshBasicMaterial({ color: 0xa8c27c }), 0, 0.035, 0.035, 0, 0, 0, southMain);
  box(3.46, 0.91, 0.06, M.metalDark, 0, 3.72, -8.955);
  plane(3.4, 0.85, signMat(signs.mallLogo, 0.5), 0, 3.72, -8.922);
  plane(4.4, 1.1, signMat(signs.mallLogo, 0.55), 0, 3.84, 0.03, 0, 0, 0, southMain);
  plane(0.66, 0.825, paperMat(signs.closedPaper, 0.3), 0.3, 1.52, 0.035, 0, 0, 0.035, southMain);

  // Vending machine + extinguisher-ish box on the south wall
  const vending = wallGroup(-4.9, 8.62, PI);
  box(1.0, 1.88, 0.66, std(0x571b1b, 0.5, 0.2), 0, 0.94, 0, vending);
  plane(0.96, 1.84, screenMat(signs.vendingFront, 0.5, 0xbdb6a8), 0, 0.95, 0.336, 0, 0, 0, vending);
  box(0.06, 0.5, 0.06, M.metalDark, -0.42, 4.0, 0.25, vending);
  boxCol(-5.45, -4.35, 8.2, 9.0);

  /* -------------------------------- east -------------------------------- */

  function storefront(centerZ, width, tex, kind, opts = {}) {
    const g = wallGroup(11.955, centerZ, -PI / 2);
    // frame
    box(0.11, 3.15, 0.1, M.metalDark, -width / 2 - 0.05, 1.55, 0.035, g);
    box(0.11, 3.15, 0.1, M.metalDark, width / 2 + 0.05, 1.55, 0.035, g);
    box(width + 0.2, 0.12, 0.1, M.metalDark, 0, 3.06, 0.035, g);
    box(width + 0.2, 0.16, 0.1, M.metalDark, 0, 0.08, 0.035, g);
    // sign fascia
    plane(width - 0.12, (width - 0.12) / 4, signMat(tex, opts.signGlow ?? 0.26), 0, 3.46, 0.07, 0, 0, 0, g);
    if (kind === 'shutter') {
      plane(width, 2.86, shutterMat(width, 2.86), 0, 1.52, 0.02, 0, 0, 0, g);
      if (opts.notice) {
        plane(0.5, 0.625, paperMat(signs.closedPaper, 0.26), opts.noticeX ?? width * 0.24, 1.54, 0.035, 0, 0, opts.noticeTilt ?? 0.04, g);
      }
    } else {
      // dark display window with frame and a few warm fairy lights
      plane(width - 0.28, 2.55, std(0x0c1716, 0.16, 0.65), 0, 1.55, 0.02, 0, 0, 0, g);
      plane(width - 0.4, 0.05, new THREE.MeshBasicMaterial({ color: 0x5c1920 }), 0, 2.62, 0.035, 0, 0, 0, g);
      for (let i = 0; i < 8; i++) {
        const lx = -width / 2 + 0.35 + i * ((width - 0.7) / 7);
        const bulb = plane(0.055, 0.085, new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0xffd28a : 0xe8a15a }), lx, 2.58 + Math.sin(i * 1.7) * 0.06, 0.04, 0, 0, 0, g);
        bulb.material.toneMapped = false;
      }
      box(0.07, 2.6, 0.07, M.metalDark, 0, 1.55, 0.05, g);
      box(width - 0.25, 0.06, 0.07, M.metalDark, 0, 1.18, 0.05, g);
      plane(0.52, 0.65, paperMat(signs.closedPaper, 0.26), width * 0.24, 1.62, 0.055, 0, 0, 0.04, g);
    }
    return g;
  }

  storefront(-6.8, 3.7, signs.stores.detMir, 'shutter', { notice: true, noticeX: 0.9, noticeTilt: -0.04 });
  storefront(-2.95, 3.1, signs.stores.apteka, 'shutter', { notice: true, noticeX: -0.7, noticeTilt: 0.03 });
  storefront(1.15, 4.2, signs.stores.cafe, 'window');
  storefront(6.05, 4.4, signs.stores.odezhda, 'shutter', { notice: true, noticeX: 1.05 });

  /* -------------------------------- west -------------------------------- */

  // "Электроника": flat window display with three dead-channel TVs
  {
    const g = wallGroup(-11.955, -5.45, PI / 2);
    const c = TX.makeCanvas(1024, 560, (ctx, w, h) => {
      ctx.fillStyle = '#07100f';
      ctx.fillRect(0, 0, w, h);
      const g2 = ctx.createLinearGradient(0, 0, 0, h);
      g2.addColorStop(0, 'rgba(70,120,115,0.22)');
      g2.addColorStop(0.6, 'rgba(0,0,0,0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, w, h);
      // shelf
      ctx.fillStyle = '#4d5551';
      ctx.fillRect(70, 468, w - 140, 16);
      // three old TVs
      const rng = TX.mulberry32(2024);
      const tvs = [
        { x: 150, y: 150, w: 290, h: 250, blue: false },
        { x: 500, y: 115, w: 310, h: 265, blue: true },
        { x: 840, y: 190, w: 230, h: 215, blue: false },
      ];
      for (const tv of tvs) {
        ctx.fillStyle = '#8d8778';
        TX.roundRect(ctx, tv.x, tv.y, tv.w, tv.h, 22);
        ctx.fill();
        ctx.fillStyle = '#5d5a50';
        ctx.fillRect(tv.x + tv.w * 0.08, tv.y + tv.h * 0.78, tv.w * 0.84, 14);
        const sx = tv.x + tv.w * 0.08;
        const sy = tv.y + tv.h * 0.09;
        const sw = tv.w * 0.66;
        const sh = tv.h * 0.66;
        ctx.fillStyle = tv.blue ? '#16355f' : '#0a1512';
        ctx.fillRect(sx, sy, sw, sh);
        if (tv.blue) {
          ctx.fillStyle = '#dfe6e3';
          ctx.font = '700 24px "PT Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText('НЕТ СИГНАЛА', sx + sw / 2, sy + sh / 2);
        } else {
          for (let yy = 0; yy < sh; yy += 5) {
            for (let xx = 0; xx < sw; xx += 7) {
              if (rng() < 0.7) {
                const v = 40 + rng() * 170;
                ctx.fillStyle = `rgb(${v * 0.7},${v},${v * 0.9})`;
                ctx.fillRect(sx + xx, sy + yy, 6, 4);
              }
            }
          }
          ctx.fillStyle = 'rgba(0,0,0,0.28)';
          for (let yy = 0; yy < sh; yy += 4) ctx.fillRect(sx, sy + yy, sw, 1.5);
        }
        // knobs
        for (let k = 0; k < 2; k++) {
          ctx.fillStyle = '#2b2b28';
          ctx.beginPath();
          ctx.arc(tv.x + tv.w * 0.83, tv.y + tv.h * 0.32 + k * 46, 13, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // price tags
      ctx.fillStyle = '#d9cfa9';
      ctx.fillRect(160, 486, 96, 32);
      ctx.fillRect(520, 486, 110, 32);
      ctx.fillStyle = '#3b3222';
      ctx.font = '700 20px "PT Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('3 990 ₽', 208, 508);
      ctx.fillText('ВИДЕО', 575, 508);
      // faint glass streaks
      ctx.globalAlpha = 0.07;
      ctx.fillStyle = '#d6efea';
      ctx.beginPath();
      ctx.moveTo(90, 0);
      ctx.lineTo(210, 0);
      ctx.lineTo(20, 560);
      ctx.lineTo(0, 560);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    });
    const tvTex = TX.canvasTexture(c, { wrap: false, anisotropy: aniso });
    plane(3.8, 0.97, signMat(signs.stores.elektronika, 0.26), 0, 3.46, 0.07, 0, 0, 0, g);
    box(0.11, 3.15, 0.1, M.metalDark, -2.0, 1.55, 0.035, g);
    box(0.11, 3.15, 0.1, M.metalDark, 2.0, 1.55, 0.035, g);
    box(4.1, 0.12, 0.1, M.metalDark, 0, 3.06, 0.035, g);
    box(4.1, 0.16, 0.1, M.metalDark, 0, 0.08, 0.035, g);
    const disp = plane(4.0, 2.2, new THREE.MeshStandardMaterial({ map: tvTex, roughness: 0.5, emissive: 0xffffff, emissiveMap: tvTex, emissiveIntensity: 0.72 }), 0, 1.64, 0.03, 0, 0, 0, g);
    disp.renderOrder = 1;
    plane(4.0, 2.2, TX.makeGlassMaterial(0.1), 0, 1.64, 0.085, 0, 0, 0, g);
    box(0.06, 2.2, 0.07, M.metalDark, 0, 1.64, 0.07, g);
    box(4.02, 0.05, 0.07, M.metalDark, 0, 2.14, 0.07, g);
  }

  // "Аренда" shuttered unit
  {
    const g = wallGroup(-11.955, 6.05, PI / 2);
    const rentTex = signTexture({
      bg: '#c9b05a',
      bg2: '#a98f42',
      fg: '#1c3334',
      accent: '#8f3527',
      title: 'АРЕНДА',
      subtitle: 'ПОМЕЩЕНИЯ ОТ 50 м²  ·  ТЕЛ. 22-17-17',
      seed: 67,
      anisotropy: aniso,
      amount: 0.9,
    });
    box(0.11, 3.15, 0.1, M.metalDark, -2.14, 1.55, 0.035, g);
    box(0.11, 3.15, 0.1, M.metalDark, 2.14, 1.55, 0.035, g);
    box(4.4, 0.12, 0.1, M.metalDark, 0, 3.06, 0.035, g);
    box(4.4, 0.16, 0.1, M.metalDark, 0, 0.08, 0.035, g);
    plane(4.2, 2.86, shutterMat(4.2, 2.86, 0xb1aca0), 0, 1.52, 0.02, 0, 0, 0, g);
    plane(4.0, 1.0, signMat(rentTex, 0.22), 0, 3.46, 0.07, 0, 0, 0, g);
  }

  panel(signs.planBoard, 1.0, 0.75, -11.935, 1.72, 3.14, PI / 2, { glow: 0.16 });
  panel(signs.posterMissing, 0.72, 1.08, -11.935, 1.78, -8.2, PI / 2, { glow: 0.12 });

  /* ------------------------- wall posters & signage ---------------------- */

  // north wall, left of the elevators
  panel(signs.posterCinema, 0.8, 1.2, -6.85, 1.86, -8.955, 0, { glow: 0.12 });
  panel(signs.rulesPoster, 0.74, 1.02, 5.3, 1.72, -8.955, 0, { glow: 0.16 });
  panel(signs.posterSale, 0.92, 1.38, -7.15, 1.92, 8.94, PI, { glow: 0.1 });
  panel(signs.posterCinema, 0.82, 1.23, 7.7, 1.9, 8.94, PI, { glow: 0.1 });

  // hanging wayfinding sign in the hall
  hanging(signs.wayLiftAdmin, 1.9, 0.356, 3.2, 3.42, -3.9, 0, 4.2);

  // glowing EXIT above the corridor arch
  panel(signs.exit, 1.15, 0.36, -11.86, 3.42, 0.0, PI / 2, {
    frame: false,
    screen: true,
    glow: 1.0,
    tint: 0xd8ffe2,
  });

  /* ------------------------------ elevators ----------------------------- */

  const elevatorDoorMat = std(0x7f8582, 0.34, 0.82);
  function makeElevator(cx, withNotice = false) {
    const g = new THREE.Group();
    g.position.set(cx, 0, -8.98);
    root.add(g);
    box(1.95, 2.52, 0.08, M.metalDark, 0, 1.31, -0.02, g);
    box(0.8, 2.3, 0.06, elevatorDoorMat, -0.415, 1.22, 0.025, g);
    box(0.8, 2.3, 0.06, elevatorDoorMat, 0.415, 1.22, 0.025, g);
    box(1.8, 0.08, 0.09, M.metal, 0, 2.56, 0.04, g);
    box(0.07, 2.38, 0.08, M.metal, -0.94, 1.28, 0.04, g);
    box(0.07, 2.38, 0.08, M.metal, 0.94, 1.28, 0.04, g);
    plane(0.56, 0.28, screenMat(signs.elevatorDisplay, 1.0, 0xffffff), 0, 2.82, 0.075, 0, 0, 0, g);
    box(0.62, 0.34, 0.06, M.metalDark, 0, 2.82, 0.03, g);
    if (withNotice) {
      plane(0.44, 0.55, paperMat(signs.closedPaper, 0.34), 0.2, 1.5, 0.065, 0, 0, 0.05, g);
    }
    return g;
  }
  makeElevator(-2.6, false);
  makeElevator(1.0, true);
  // call button panel between the doors
  box(0.16, 0.3, 0.03, M.metal, -0.8, 1.16, -8.955);
  for (const [by, col] of [[1.22, 0xff5a3a], [1.1, 0x4d514f]]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), std(col, 0.4, 0.3));
    b.position.set(-0.8, by, -8.935);
    root.add(b);
  }

  /* ------------------------------- escalator ---------------------------- */

  {
    const g = new THREE.Group();
    const rise = 2.3;
    const run = 4.1;
    const len = Math.hypot(rise, run);
    const ang = Math.atan2(rise, run);
    g.position.set(-9.5, 0.12 + rise / 2, -6.6);
    g.rotation.x = ang;
    root.add(g);
    box(1.35, 0.28, len, M.metalDark, 0, 0, 0, g);
    const stepMat = std(0x666b67, 0.48, 0.62);
    for (let i = 0; i < 15; i++) {
      const z = -len / 2 + 0.22 + (i * (len - 0.44)) / 14;
      box(1.27, 0.035, 0.2, stepMat, 0, 0.155, z, g);
    }
    const sideMat = std(0x233b3a, 0.3, 0.5);
    const railMat = std(0x131414, 0.85);
    for (const sx of [-0.72, 0.72]) {
      box(0.07, 0.62, len, sideMat, sx, 0.48, 0, g);
      box(0.11, 0.07, len, railMat, sx, 0.82, 0, g);
    }
    // chain and "out of order" sign at the bottom
    for (const sx of [-10.36, -8.64]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.92, 10), M.brass);
      post.position.set(sx, 0.46, -4.38);
      root.add(post);
    }
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.7, 6), M.red);
    rope.rotation.z = PI / 2;
    rope.position.set(-9.5, 0.88, -4.38);
    root.add(rope);
    const notWorking = labelTexture('ЭСКАЛАТОР НЕ РАБОТАЕТ', aniso, { w: 1024, h: 128, size: 50, bg: '#d7ceb2', fg: '#2b241c', accent: '#8a2c24' });
    plane(1.18, 0.148, paperMat(notWorking, 0.2), -9.5, 0.7, -4.365, 0, 0, 0.02);
    // dark upper portal on the north wall
    const portal = new THREE.Group();
    portal.position.set(-9.5, 3.1, -8.975);
    root.add(portal);
    box(2.15, 1.95, 0.07, M.metalDark, 0, 0, 0, portal);
    plane(1.95, 1.75, new THREE.MeshBasicMaterial({ color: 0x020303 }), 0, 0, 0.045, 0, 0, 0, portal);
    // wall-mounted high up: the north wall collider already blocks the player,
    // no huge floor-level invisible box here.
  }

  /* ------------------------------- fountain ----------------------------- */

  {
    const fx = 0;
    const fz = -1.0;
    const tile = tileMat(T.floor, 5, 1.2, 0xbab4a2);
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(2.12, 2.2, 0.42, 40, 1, true), tile);
    outer.position.set(fx, 0.21, fz);
    root.add(outer);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.12, 0.11, 8, 44), M.stone);
    rim.rotation.x = PI / 2;
    rim.position.set(fx, 0.43, fz);
    root.add(rim);
    const basinFloor = new THREE.Mesh(new THREE.CircleGeometry(2.06, 36), std(0x37332b, 0.95));
    basinFloor.rotation.x = -PI / 2;
    basinFloor.position.set(fx, 0.17, fz);
    root.add(basinFloor);
    // plinth
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.24, 2.27, 0.09, 40), M.stoneDark);
    plinth.position.set(fx, 0.045, fz);
    root.add(plinth);
    // central tiers
    const tiers = [
      [0.42, 0.52, 0.55, 0.52],
      [0.95, 0.78, 0.14, 0.93],
      [0.18, 0.18, 0.72, 1.33],
      [0.5, 0.38, 0.12, 1.74],
    ];
    for (const [rt, rb, h, y] of tiers) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 26), y > 1.2 ? M.stone : tile);
      m.position.set(fx, y, fz);
      root.add(m);
    }
    for (const [r, y] of [[0.93, 1.0], [0.47, 1.8]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.055, 6, 30), M.stone);
      ring.rotation.x = PI / 2;
      ring.position.set(fx, y, fz);
      root.add(ring);
    }
    // dead leaves / litter in the dry basin
    const leafCols = [0x4a3521, 0x5c4024, 0x3b2d1e, 0x6b4f2c];
    const rng = TX.mulberry32(88);
    for (let i = 0; i < 16; i++) {
      const a = rng() * PI * 2;
      const r = 0.75 + rng() * 1.15;
      const leaf = new THREE.Mesh(new THREE.CircleGeometry(0.05 + rng() * 0.06, 6), std(leafCols[i % 4], 1));
      leaf.rotation.x = -PI / 2;
      leaf.rotation.z = rng() * 3;
      leaf.scale.set(1, 0.5 + rng() * 0.5, 1);
      leaf.position.set(fx + Math.cos(a) * r, 0.178 + i * 0.0006, fz + Math.sin(a) * r);
      root.add(leaf);
    }
    // dead branches in the top bowl
    for (let i = 0; i < 7; i++) {
      const len = 0.35 + rng() * 0.55;
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.03, len, 5), std(0x2c2218, 1));
      branch.geometry.translate(0, len / 2, 0);
      branch.position.set(fx + (rng() - 0.5) * 0.18, 1.8, fz + (rng() - 0.5) * 0.18);
      branch.rotation.set((rng() - 0.5) * 0.9, rng() * 6.28, (rng() - 0.5) * 0.9);
      root.add(branch);
    }
    // brass plaque facing the spawn
    plane(1.0, 0.156, new THREE.MeshStandardMaterial({ map: signs.fountainPlaque, roughness: 0.45, metalness: 0.55, emissive: 0xffffff, emissiveMap: signs.fountainPlaque, emissiveIntensity: 0.1 }), fx, 0.43, fz + 2.238);
    circleCol(fx, fz, 2.29, 0.56);
  }

  /* ------------------------------- reception ---------------------------- */

  {
    const g = new THREE.Group();
    g.position.set(8.3, 0, 0);
    root.add(g);
    // front counter
    box(3.4, 1.02, 0.14, M.desk, 0, 0.51, -7.16, g);
    box(3.4, 0.16, 0.15, M.brass, 0, 0.09, -7.14, g);
    box(3.72, 0.07, 0.94, M.stone, 0, 1.055, -7.52, g);
    box(0.12, 1.02, 0.78, M.desk, -1.66, 0.51, -7.53, g);
    box(0.12, 1.02, 0.78, M.desk, 1.66, 0.51, -7.53, g);
    // back cabinet
    box(3.3, 0.92, 0.46, std(0x24413f, 0.62), 0, 0.46, -8.45, g);
    box(3.4, 0.05, 0.5, M.stoneDark, 0, 0.94, -8.45, g);
    // CRT monitor
    box(0.34, 0.07, 0.3, std(0x9e9681, 0.55), 0.5, 1.125, -7.64, g);
    box(0.5, 0.42, 0.4, std(0xa39a84, 0.6), 0.5, 1.37, -7.69, g);
    box(0.42, 0.035, 0.36, std(0xa39a84, 0.6), 0.5, 1.46, -7.7, g);
    plane(0.42, 0.31, screenMat(signs.crtScreen, 1.0, 0xffffff), 0.5, 1.385, -7.486, 0, 0, 0, g);
    // keyboard, bell, brochures, nameplate
    box(0.4, 0.035, 0.15, std(0x958e7b, 0.6), -0.12, 1.107, -7.34, g);
    const bellBase = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.025, 16), M.brass);
    bellBase.position.set(-1.02, 1.102, -7.36);
    g.add(bellBase);
    const bellDome = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 8, 0, PI * 2, 0, PI / 2), M.brass);
    bellDome.position.set(-1.02, 1.112, -7.36);
    g.add(bellDome);
    box(0.24, 0.012, 0.32, paperMat(signs.posterSale, 0.06), -1.4, 1.096, -7.55, g);
    const nameplate = plane(0.36, 0.09, paperMat(labelTexture('АДМИНИСТРАТОР', aniso, { w: 384, h: 96, bg: '#b29b63', fg: '#1f1b14', accent: '#3a2e1a', size: 40 }), 0.15), 1.12, 1.135, -7.28, 0, 0, 0, g);
    nameplate.rotation.x = -0.32;
    boxCol(6.35, 10.25, -9.0, -7.05, 1.12);

    // glowing green CRT accent
    const crtLight = new THREE.PointLight(0x78ffaf, 2.4, 3.4, 2);
    crtLight.position.set(8.72, 1.45, -6.95);
    root.add(crtLight);

    // administration sign + stopped clock behind the desk
    const admin = labelTexture('АДМИНИСТРАЦИЯ', aniso, { w: 1024, h: 128, size: 58, bg: '#193a3d', fg: '#efe6cd', accent: '#c9a34a' });
    plane(2.2, 0.275, paperMat(admin, 0.25), 8.25, 2.72, -8.97);
    plane(0.52, 0.52, paperMat(signs.clock, 0.12), 10.55, 2.72, -8.96);
  }

  /* --------------------- props: tutorial board, plants, etc. ------------ */

  // A-frame memo board right next to the spawn
  {
    const g = new THREE.Group();
    g.position.set(1.85, 0, 4.55);
    g.rotation.y = -0.72;
    root.add(g);
    const front = new THREE.Group();
    front.position.set(0, 0.66, 0.13);
    front.rotation.x = -0.16;
    g.add(front);
    box(0.8, 1.02, 0.035, M.wood, 0, 0, -0.025, front);
    plane(0.72, 0.96, paperMat(signs.tutorialBoard, 0.34), 0, 0, 0.0, 0, 0, 0, front);
    const back = new THREE.Group();
    back.position.set(0, 0.62, -0.11);
    back.rotation.x = 0.17;
    g.add(back);
    box(0.78, 0.94, 0.03, M.wood, 0, 0, -0.02, back);
    box(0.95, 0.06, 0.5, M.woodDark, 0, 0.03, 0, g);
    circleCol(1.85, 4.55, 0.36, 1.27);
  }

  // Columns
  for (const [px, pz] of [[-6.8, -2.8], [6.8, -2.8], [-6.8, 3.2], [6.8, 3.2]]) {
    box(0.64, 4.2, 0.64, M.pillar, px, 2.1, pz);
    box(0.78, 0.24, 0.78, M.stoneDark, px, 0.12, pz);
    box(0.74, 0.12, 0.74, M.stone, px, 4.08, pz);
    box(0.66, 0.3, 0.66, M.metal, px, 0.48, pz);
    boxCol(px - 0.36, px + 0.36, pz - 0.36, pz + 0.36);
  }

  function bench(x, z, rotY, len = 1.6) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    root.add(g);
    for (let i = 0; i < 3; i++) box(len, 0.045, 0.125, M.wood, 0, 0.46, -0.14 + i * 0.14, g);
    for (let i = 0; i < 2; i++) {
      const slat = box(len, 0.12, 0.045, M.wood, 0, 0.68 + i * 0.17, -0.26 - i * 0.025, g);
      slat.rotation.x = -0.12;
    }
    for (const sx of [-len / 2 + 0.1, len / 2 - 0.1]) {
      box(0.06, 0.46, 0.46, M.metalDark, sx, 0.23, 0, g);
      box(0.06, 0.52, 0.06, M.metalDark, sx, 0.68, -0.27, g);
    }
    const c = Math.abs(Math.sin(rotY)) > 0.5 ? { minX: x - 0.36, maxX: x + 0.36, minZ: z - len / 2, maxZ: z + len / 2 } : { minX: x - len / 2, maxX: x + len / 2, minZ: z - 0.36, maxZ: z + 0.36 };
    boxCol(c.minX, c.maxX, c.minZ, c.maxZ, 0.9);
  }
  bench(11.22, 4.6, -PI / 2);
  bench(-8.3, 8.38, PI);
  bench(-18.75, 1.86, PI);

  function plant(x, z, scale = 1, seed = 1) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    root.add(g);
    const rng = TX.mulberry32(seed);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.26 * scale, 0.2 * scale, 0.44 * scale, 12), M.pot);
    pot.position.y = 0.22 * scale;
    g.add(pot);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.285 * scale, 0.285 * scale, 0.06 * scale, 12), M.stoneDark);
    rim.position.y = 0.43 * scale;
    g.add(rim);
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.25 * scale, 0.25 * scale, 0.03 * scale, 12), M.soil);
    soil.position.y = 0.455 * scale;
    g.add(soil);
    const mats = [M.leaf, M.leaf2, M.leafDead];
    for (let i = 0; i < 11; i++) {
      const len = (0.75 + rng() * 0.55) * scale;
      const geo = new THREE.ConeGeometry(0.105 * scale, len, 5);
      geo.translate(0, len / 2, 0);
      geo.scale(1, 1, 0.38);
      const leaf = new THREE.Mesh(geo, mats[i < 8 ? (i % 2) : 2]);
      leaf.position.set((rng() - 0.5) * 0.1 * scale, 0.46 * scale, (rng() - 0.5) * 0.1 * scale);
      leaf.rotation.order = 'YXZ';
      leaf.rotation.y = (i / 11) * PI * 2 + rng() * 0.5;
      leaf.rotation.x = 0.4 + rng() * 0.65;
      g.add(leaf);
    }
    circleCol(x, z, 0.31 * scale, 1.2 * scale);
  }
  plant(-11.25, -8.35, 0.95, 1);
  plant(11.25, 8.3, 1.0, 2);
  plant(6.6, 8.3, 0.9, 3);
  plant(-25.15, 1.55, 0.85, 4);

  // trash bin near the corridor
  {
    const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.21, 0.66, 14), std(0x263d34, 0.6, 0.25));
    bin.position.set(-11.35, 0.33, 2.64);
    root.add(bin);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.07, 14), M.metalDark);
    lid.position.set(-11.35, 0.69, 2.64);
    root.add(lid);
    circleCol(-11.35, 2.64, 0.3, 0.74);
  }

  /* ------------------------------- corridor ----------------------------- */

  function corridorDoor(x, side, label) {
    const g = wallGroup(x, side < 0 ? -2.194 : 2.194, side < 0 ? 0 : PI);
    const dm = new THREE.MeshStandardMaterial({ map: TX.cloneRepeat(T.door, 1, 1, aniso), roughness: 0.76 });
    plane(0.95, 2.05, dm, 0, 1.025, 0.006, 0, 0, 0, g);
    box(0.1, 2.16, 0.07, M.trim, -0.52, 1.08, 0.02, g);
    box(0.1, 2.16, 0.07, M.trim, 0.52, 1.08, 0.02, g);
    box(1.14, 0.1, 0.07, M.trim, 0, 2.13, 0.02, g);
    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), M.brass);
    handle.position.set(-0.36, 1.02, 0.065);
    g.add(handle);
    plane(0.58, 0.145, paperMat(labelTexture(label, aniso, { w: 384, h: 96, bg: '#1c3a3b', fg: '#ede4cb', accent: '#c8a24a', size: 52 }), 0.15), 0, 2.38, 0.02, 0, 0, 0, g);
  }
  corridorDoor(-15.6, -1, 'АРХИВ');
  corridorDoor(-18.1, 1, 'ЩИТОВАЯ');
  corridorDoor(-21.0, -1, '01');
  corridorDoor(-23.6, 1, '02');

  // wet floor sign in the corridor
  {
    const g = new THREE.Group();
    g.position.set(-15.0, 0, -0.65);
    g.rotation.y = 0.3;
    root.add(g);
    for (const s of [1, -1]) {
      const sideG = new THREE.Group();
      sideG.rotation.y = s > 0 ? 0 : PI;
      g.add(sideG);
      const p = plane(0.4, 0.6, paperMat(signs.wetFloor, 0.18), 0, 0.31, 0.095 * s, -0.26, 0, 0, sideG);
      p.position.z = 0.09;
    }
    circleCol(-15.0, -0.65, 0.25, 0.6);
  }

  // corridor end: closed double doors + EXIT sign
  {
    const g = wallGroup(-25.985, 0, PI / 2);
    const dm = new THREE.MeshStandardMaterial({ map: TX.cloneRepeat(T.door, 1, 1, aniso), roughness: 0.78 });
    for (const sx of [-0.49, 0.49]) {
      plane(0.93, 2.1, dm, sx, 1.05, 0.008, 0, 0, 0, g);
      const handle = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), M.brass);
      handle.position.set(sx + (sx < 0 ? 0.32 : -0.32), 1.02, 0.07);
      g.add(handle);
    }
    box(0.12, 2.25, 0.08, M.trim, -1.02, 1.1, 0.03, g);
    box(2.16, 0.12, 0.08, M.trim, 0, 2.2, 0.03, g);
    plane(1.1, 0.344, screenMat(signs.exit, 1.0, 0xd6ffe1), 0, 2.55, 0.05, 0, 0, 0, g);
  }

  // missing person flyer in the corridor
  panel(signs.posterMissing, 0.62, 0.93, -13.35, 1.72, -2.185, 0, { glow: 0.12 });

  /* ----------------------------- flicker update -------------------------- */

  let flickerLevel = 0;
  function update(dt, time) {
    let level = 0;
    for (const f of flickers) {
      const m = f.mode;
      let p = 1;
      if (m === 'steady') {
        p = 0.985 + 0.015 * Math.sin(time * 13 + f.seed);
      } else {
        if (time > f.nextBurst) {
          f.burstUntil = time + (m === 'heavy' ? 0.25 + Math.random() * 0.85 : 0.1 + Math.random() * 0.22);
          f.nextBurst = f.burstUntil + (m === 'heavy' ? 1.4 + Math.random() * 3.6 : 3.5 + Math.random() * 7);
        }
        if (time < f.burstUntil) {
          let q;
          if (m === 'heavy') {
            const n = Math.sin(time * 47 + f.seed) + Math.sin(time * 29.3 + f.seed * 2.7) + Math.sin(time * 9.1 + f.seed);
            q = n > -0.35 ? 0.94 + 0.05 * Math.sin(time * 120 + f.seed) : 0.1;
          } else {
            q = 0.6 + 0.35 * Math.abs(Math.sin(time * 33 + f.seed));
          }
          p = q;
        } else {
          p = 0.975 + 0.025 * Math.sin(time * 17 + f.seed);
        }
      }
      f.mat.color.copy(f.color).multiplyScalar(Math.max(0.02, f.base * p));
      if (f.light) f.light.intensity = f.baseInt * p;
      if (p < 0.97) level = Math.max(level, Math.min(1, 1 - p));
    }
    flickerLevel = level;
  }

  return {
    root,
    colliders,
    flickers,
    update,
    get flickerLevel() {
      return flickerLevel;
    },
  };
}
