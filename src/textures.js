import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/*  Small deterministic helpers                                        */
/* ------------------------------------------------------------------ */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCanvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  return c;
}

export function canvasTexture(canvas, opts = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  const {
    repeatX = 1,
    repeatY = 1,
    srgb = true,
    anisotropy = 4,
    wrap = true,
  } = opts;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function cloneRepeat(tex, repeatX, repeatY, anisotropy = tex.anisotropy) {
  const t = tex.clone();
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

export function addNoise(ctx, w, h, amount = 14, rng = Math.random) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * 2 * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
}

export function blotch(ctx, x, y, r, rgb, alpha = 0.25) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(0.55, `rgba(${rgb},${alpha * 0.55})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/* ------------------------------------------------------------------ */
/*  PBR-ish surface textures                                           */
/* ------------------------------------------------------------------ */

/** 2m x 2m, four 1m linoleum tiles. */
export function makeFloorTexture(anisotropy) {
  const rng = mulberry32(1337);
  return canvasTexture(
    makeCanvas(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#b5ae9a';
      ctx.fillRect(0, 0, w, h);

      // big soft discolouration
      for (let i = 0; i < 26; i++) {
        const c = ['122,106,80', '90,84,70', '190,180,156', '74,68,55'][i % 4];
        blotch(ctx, rng() * w, rng() * h, 40 + rng() * 110, c, 0.1 + rng() * 0.12);
      }

      // terrazzo-like speckles
      const palette = ['#807866', '#d4ccb6', '#6a6252', '#9d927c', '#c4b89e', '#575246'];
      for (let i = 0; i < 5200; i++) {
        ctx.fillStyle = palette[(rng() * palette.length) | 0];
        ctx.globalAlpha = 0.22 + rng() * 0.35;
        const r = 0.5 + rng() * 1.7;
        ctx.fillRect(rng() * w, rng() * h, r, r * (0.6 + rng()));
      }
      ctx.globalAlpha = 1;

      // scuffs and old heel marks
      for (let i = 0; i < 18; i++) {
        ctx.strokeStyle = `rgba(30,28,22,${0.05 + rng() * 0.1})`;
        ctx.lineWidth = 1 + rng() * 2;
        ctx.beginPath();
        const x = rng() * w;
        const y = rng() * h;
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + 10 + rng() * 25, y + (rng() - 0.5) * 10, x + 20 + rng() * 50, y + (rng() - 0.5) * 14);
        ctx.stroke();
      }

      // grout joints (2x2 tiles); duplicated at the edges so the
      // pattern stays seamless when repeated
      ctx.strokeStyle = 'rgba(58,54,45,0.85)';
      ctx.lineWidth = 5;
      for (const p of [0, 256, 512]) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(w, p);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(225,216,192,0.35)';
      ctx.lineWidth = 1.5;
      for (const p of [3, 259]) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(w, p);
        ctx.stroke();
      }

      // dirt gathering next to joints
      for (let i = 0; i < 70; i++) {
        const alongX = rng() < 0.5;
        const p = rng() < 0.5 ? 256 : 0;
        const t = rng() * 512;
        const x = alongX ? p + (rng() - 0.5) * 16 : t;
        const y = alongX ? t : p + (rng() - 0.5) * 16;
        blotch(ctx, x, y, 8 + rng() * 16, '52,46,35', 0.16);
      }

      addNoise(ctx, w, h, 9, rng);
      // subtle vignette/uneven polish
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, 'rgba(255,244,210,0.07)');
      g.addColorStop(0.5, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(30,24,15,0.12)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }),
    { anisotropy, repeatX: 1, repeatY: 1 }
  );
}

/** 1.5m x 1.5m, damp burgundy carpet for the service corridor. */
export function makeCarpetTexture(anisotropy) {
  const rng = mulberry32(4242);
  return canvasTexture(
    makeCanvas(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#48262a';
      ctx.fillRect(0, 0, w, h);

      // woven pattern: small diamonds and stripes
      ctx.strokeStyle = 'rgba(112,62,64,0.5)';
      ctx.lineWidth = 3;
      const step = 128;
      for (let y = -step; y < h + step; y += step) {
        for (let x = -step; x < w + step; x += step) {
          ctx.beginPath();
          ctx.moveTo(x + step / 2, y);
          ctx.lineTo(x + step, y + step / 2);
          ctx.lineTo(x + step / 2, y + step);
          ctx.lineTo(x, y + step / 2);
          ctx.closePath();
          ctx.stroke();

          ctx.strokeStyle = 'rgba(31,14,16,0.45)';
          ctx.beginPath();
          ctx.moveTo(x + step / 2, y + 16);
          ctx.lineTo(x + step - 16, y + step / 2);
          ctx.lineTo(x + step / 2, y + step - 16);
          ctx.lineTo(x + 16, y + step / 2);
          ctx.closePath();
          ctx.stroke();
          ctx.strokeStyle = 'rgba(112,62,64,0.5)';
        }
      }

      // thread texture
      ctx.globalAlpha = 0.18;
      for (let i = 0; i < 9000; i++) {
        const x = rng() * w;
        const y = rng() * h;
        ctx.fillStyle = rng() < 0.5 ? '#9b6a68' : '#1d0c0d';
        ctx.fillRect(x, y, 1 + rng() * 3, 1);
      }
      ctx.globalAlpha = 1;

      // dark damp patches
      for (let i = 0; i < 14; i++) {
        blotch(ctx, rng() * w, rng() * h, 35 + rng() * 95, '18,10,10', 0.22 + rng() * 0.2);
      }
      for (let i = 0; i < 5; i++) {
        blotch(ctx, rng() * w, rng() * h, 20 + rng() * 40, '110,84,52', 0.1);
      }
      addNoise(ctx, w, h, 15, rng);
    }),
    { anisotropy }
  );
}

/** 2m x 2.1m strip of yellowed striped wallpaper. */
export function makeWallTexture(anisotropy) {
  const rng = mulberry32(909);
  return canvasTexture(
    makeCanvas(512, 512, (ctx, w, h) => {
      const base = ctx.createLinearGradient(0, 0, 0, h);
      base.addColorStop(0, '#b8ab82');
      base.addColorStop(0.55, '#b2a377');
      base.addColorStop(1, '#9f9069');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);

      // vertical striped wallpaper
      for (let x = 0; x < w; x += 32) {
        ctx.fillStyle = 'rgba(255,244,205,0.055)';
        ctx.fillRect(x, 0, 15, h);
        ctx.fillStyle = 'rgba(60,46,25,0.06)';
        ctx.fillRect(x + 15, 0, 2, h);
        ctx.fillStyle = 'rgba(255,244,205,0.035)';
        ctx.fillRect(x + 17, 0, 5, h);
      }

      // panel seams every 1m
      ctx.fillStyle = 'rgba(60,48,30,0.3)';
      ctx.fillRect(0, 0, 3, h);
      ctx.fillRect(256, 0, 2, h);
      ctx.fillStyle = 'rgba(235,220,180,0.2)';
      ctx.fillRect(3, 0, 1, h);
      ctx.fillRect(258, 0, 1, h);

      // small wallpaper motif
      ctx.strokeStyle = 'rgba(92,70,36,0.14)';
      ctx.lineWidth = 1.5;
      const s = 64;
      for (let y = -s; y < h + s; y += s) {
        for (let x = -s / 2; x < w + s; x += s) {
          const cx = x + s / 2;
          ctx.beginPath();
          ctx.ellipse(cx, y + s / 2, 7, 15, Math.PI / 4, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.ellipse(cx, y + s / 2, 7, 15, -Math.PI / 4, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // water damage
      for (let i = 0; i < 5; i++) {
        const x = rng() * w;
        const y = rng() * h * 0.35;
        blotch(ctx, x, y, 45 + rng() * 80, '92,66,32', 0.2 + rng() * 0.16);
        for (let k = 0; k < 4; k++) {
          const dx = (rng() - 0.5) * 60;
          const len = 60 + rng() * 170;
          const grad = ctx.createLinearGradient(0, y, 0, y + len);
          grad.addColorStop(0, 'rgba(84,58,28,0.24)');
          grad.addColorStop(1, 'rgba(84,58,28,0)');
          ctx.fillStyle = grad;
          ctx.fillRect(x + dx, y, 3 + rng() * 9, len);
        }
      }

      // mould spots
      for (let i = 0; i < 75; i++) {
        ctx.fillStyle = `rgba(53,46,28,${0.1 + rng() * 0.22})`;
        ctx.beginPath();
        ctx.arc(rng() * w, rng() * h, 1 + rng() * 5, 0, Math.PI * 2);
        ctx.fill();
      }

      // peeling / scuffs
      for (let i = 0; i < 12; i++) {
        ctx.fillStyle = 'rgba(215,200,162,0.2)';
        ctx.beginPath();
        const x = rng() * w;
        const y = rng() * h;
        ctx.ellipse(x, y, 4 + rng() * 15, 2 + rng() * 6, rng() * 3, 0, Math.PI * 2);
        ctx.fill();
      }

      addNoise(ctx, w, h, 10, rng);
    }),
    { anisotropy }
  );
}

/** 2.4m x 2.4m: 4x4 suspended ceiling tiles (0.6m each). */
export function makeCeilingTexture(anisotropy) {
  const rng = mulberry32(5150);
  return canvasTexture(
    makeCanvas(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#b9b59f';
      ctx.fillRect(0, 0, w, h);

      const tile = 128;
      for (let ty = 0; ty < 4; ty++) {
        for (let tx = 0; tx < 4; tx++) {
          const x = tx * tile;
          const y = ty * tile;
          const v = 168 + ((rng() * 18) | 0);
          ctx.fillStyle = `rgb(${v + 14},${v + 10},${v - 12})`;
          ctx.fillRect(x + 5, y + 5, tile - 10, tile - 10);

          // pin holes
          for (let i = 0; i < 170; i++) {
            ctx.fillStyle = `rgba(45,43,36,${0.12 + rng() * 0.2})`;
            ctx.fillRect(x + 8 + rng() * (tile - 16), y + 8 + rng() * (tile - 16), 1.5, 1.5);
          }
          // soft shading inside each tile
          const g = ctx.createLinearGradient(x, y, x + tile, y + tile);
          g.addColorStop(0, 'rgba(255,250,225,0.08)');
          g.addColorStop(0.5, 'rgba(0,0,0,0)');
          g.addColorStop(1, 'rgba(40,36,24,0.14)');
          ctx.fillStyle = g;
          ctx.fillRect(x + 5, y + 5, tile - 10, tile - 10);
        }
      }

      // obvious leak stain in one tile (wraps rarely)
      blotch(ctx, 3 * tile + 58, 1 * tile + 54, 62, '112,82,38', 0.42);
      blotch(ctx, 3 * tile + 42, 1 * tile + 36, 26, '83,55,23', 0.35);

      // grid
      ctx.strokeStyle = '#6e6c60';
      ctx.lineWidth = 7;
      for (let p = 0; p <= 512; p += tile) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(w, p);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(228,223,200,0.55)';
      ctx.lineWidth = 2;
      for (let p = 4; p <= 512; p += tile) {
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(w, p);
        ctx.stroke();
      }

      // general yellowing
      for (let i = 0; i < 8; i++) {
        blotch(ctx, rng() * w, rng() * h, 50 + rng() * 80, '120,95,45', 0.13);
      }
      addNoise(ctx, w, h, 7, rng);
    }),
    { anisotropy }
  );
}

/** Corrugated roller shutter, 1m x 1m. */
export function makeShutterTexture(anisotropy) {
  const rng = mulberry32(808);
  return canvasTexture(
    makeCanvas(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#5e615d';
      ctx.fillRect(0, 0, w, h);
      const slat = 16;
      for (let y = 0; y < h; y += slat) {
        const g = ctx.createLinearGradient(0, y, 0, y + slat);
        g.addColorStop(0, '#82857f');
        g.addColorStop(0.12, '#737670');
        g.addColorStop(0.55, '#5a5d58');
        g.addColorStop(0.86, '#3d403c');
        g.addColorStop(0.94, '#232522');
        g.addColorStop(1, '#666964');
        ctx.fillStyle = g;
        ctx.fillRect(0, y, w, slat);
      }
      // vertical grime streaks
      for (let i = 0; i < 20; i++) {
        const x = rng() * w;
        const len = 40 + rng() * 160;
        const g = ctx.createLinearGradient(x, 0, x, len);
        g.addColorStop(0, 'rgba(46,34,20,0.3)');
        g.addColorStop(1, 'rgba(46,34,20,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, 2 + rng() * 8, len);
      }
      for (let i = 0; i < 12; i++) {
        blotch(ctx, rng() * w, rng() * h, 18 + rng() * 40, '108,66,30', 0.14 + rng() * 0.16);
      }
      addNoise(ctx, w, h, 9, rng);
    }),
    { anisotropy }
  );
}

/** 1m x 2m wooden door. */
export function makeDoorTexture(anisotropy) {
  const rng = mulberry32(717);
  return canvasTexture(
    makeCanvas(256, 512, (ctx, w, h) => {
      ctx.fillStyle = '#594636';
      ctx.fillRect(0, 0, w, h);

      // wood grain
      for (let i = 0; i < 180; i++) {
        const x = rng() * w;
        ctx.strokeStyle = `rgba(${rng() < 0.5 ? '30,20,12' : '150,124,92'},${0.06 + rng() * 0.12})`;
        ctx.lineWidth = 1 + rng() * 2;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + (rng() - 0.5) * 16, h * 0.33, x + (rng() - 0.5) * 16, h * 0.66, x + (rng() - 0.5) * 10, h);
        ctx.stroke();
      }

      // panels
      const panel = (x, y, pw, ph) => {
        ctx.fillStyle = 'rgba(38,27,18,0.55)';
        ctx.fillRect(x, y, pw, ph);
        ctx.fillStyle = 'rgba(112,90,66,0.6)';
        ctx.fillRect(x + 7, y + 7, pw - 14, ph - 14);
        ctx.strokeStyle = 'rgba(28,18,10,0.7)';
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 1.5, y + 1.5, pw - 3, ph - 3);
        ctx.strokeStyle = 'rgba(170,140,100,0.28)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 8, y + 8, pw - 16, ph - 16);
      };
      panel(26, 32, 204, 196);
      panel(26, 276, 204, 200);

      // scuffs around the handle
      blotch(ctx, 214, 262, 34, '30,20,10', 0.35);
      for (let i = 0; i < 9; i++) {
        blotch(ctx, rng() * w, rng() * h, 18 + rng() * 40, '40,28,16', 0.14 + rng() * 0.12);
      }
      // kick plate dirt
      const g = ctx.createLinearGradient(0, h - 80, 0, h);
      g.addColorStop(0, 'rgba(25,18,10,0)');
      g.addColorStop(1, 'rgba(25,18,10,0.5)');
      ctx.fillStyle = g;
      ctx.fillRect(0, h - 80, w, 80);
      addNoise(ctx, w, h, 7, rng);
    }),
    { anisotropy }
  );
}

/** TV static noise. */
export function makeStaticTexture() {
  const rng = mulberry32(999);
  return canvasTexture(
    makeCanvas(128, 128, (ctx, w, h) => {
      const img = ctx.createImageData(w, h);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = 30 + rng() * 225;
        img.data[i] = v * 0.72;
        img.data[i + 1] = v;
        img.data[i + 2] = v * 0.9;
        img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      // rolling brighter band
      const g = ctx.createLinearGradient(0, 30, 0, 75);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(220,255,235,0.2)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 30, w, 45);
    }),
    { wrap: true, anisotropy: 1 }
  );
}

/** Handy transparent glass material. */
export function makeGlassMaterial(opacity = 0.18) {
  return new THREE.MeshStandardMaterial({
    color: 0x9fb6ad,
    roughness: 0.08,
    metalness: 0.55,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}
