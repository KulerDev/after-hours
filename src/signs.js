import * as THREE from 'three';
import { makeCanvas, canvasTexture, mulberry32, blotch, roundRect, addNoise } from './textures.js';

const RUSSO = '"Russo One", "Arial Black", Impact, sans-serif';
const MONO = '"PT Mono", "Courier New", monospace';

/* ------------------------------------------------------------------ */
/*  Canvas drawing helpers                                             */
/* ------------------------------------------------------------------ */

function setFont(ctx, size, family = RUSSO, weight = '') {
  ctx.font = `${weight} ${size}px ${family}`.trim();
}

function fitFont(ctx, text, maxW, startSize, family = RUSSO, weight = '') {
  let size = startSize;
  for (;;) {
    setFont(ctx, size, family, weight);
    if (ctx.measureText(text).width <= maxW || size <= 8) return size;
    size -= 2;
  }
}

function textCenter(ctx, text, cx, y, size, family, color, weight = '', maxW = null, baseline = 'middle') {
  const s = maxW ? fitFont(ctx, text, maxW, size, family, weight) : size;
  setFont(ctx, s, family, weight);
  ctx.textAlign = 'center';
  ctx.textBaseline = baseline;
  ctx.fillStyle = color;
  ctx.fillText(text, cx, y);
  return s;
}

function textLeft(ctx, text, x, y, size, family, color, weight = '', maxW = null, baseline = 'middle') {
  const s = maxW ? fitFont(ctx, text, maxW, size, family, weight) : size;
  setFont(ctx, s, family, weight);
  ctx.textAlign = 'left';
  ctx.textBaseline = baseline;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  return s;
}

function wrapLines(ctx, text, x, y, maxW, lineH, opts = {}) {
  const { size = 26, family = MONO, weight = '', color = '#f0e8d0', align = 'left', maxLines = 20 } = opts;
  setFont(ctx, size, family, weight);
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  ctx.fillStyle = color;
  let line = '';
  let lines = 0;
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(' ');
    line = '';
    for (const word of words) {
      const test = line ? line + ' ' + word : word;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, y + lines * lineH);
        lines++;
        line = word;
        if (lines >= maxLines) return y + lines * lineH;
      } else {
        line = test;
      }
    }
    if (line) {
      ctx.fillText(line, x, y + lines * lineH);
      lines++;
    }
    if (lines >= maxLines) return y + lines * lineH;
  }
  return y + lines * lineH;
}

function drawArrow(ctx, cx, cy, size, dir, color) {
  ctx.save();
  ctx.translate(cx, cy);
  if (dir === 'left') ctx.rotate(Math.PI);
  else if (dir === 'up') ctx.rotate(-Math.PI / 2);
  else if (dir === 'down') ctx.rotate(Math.PI / 2);
  ctx.fillStyle = color;
  const h = size * 0.5;
  const s = size * 0.21;
  ctx.beginPath();
  ctx.moveTo(size * 0.55, 0);
  ctx.lineTo(size * 0.08, -h);
  ctx.lineTo(size * 0.08, -s);
  ctx.lineTo(-size * 0.55, -s);
  ctx.lineTo(-size * 0.55, s);
  ctx.lineTo(size * 0.08, s);
  ctx.lineTo(size * 0.08, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function aged(ctx, w, h, seed = 1, amount = 1) {
  const rng = mulberry32(seed);
  // grime clouds
  for (let i = 0; i < 16; i++) {
    blotch(ctx, rng() * w, rng() * h, 25 + rng() * 90, '30,24,14', (0.06 + rng() * 0.12) * amount);
  }
  // corner dirt
  for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) {
    blotch(ctx, x, y, Math.min(w, h) * 0.35, '20,16,10', 0.25 * amount);
  }
  // scratches
  ctx.lineWidth = 1;
  for (let i = 0; i < 14; i++) {
    ctx.strokeStyle = `rgba(235,225,200,${(0.04 + rng() * 0.08) * amount})`;
    ctx.beginPath();
    const x = rng() * w;
    const y = rng() * h;
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 80, y + (rng() - 0.5) * 30);
    ctx.stroke();
  }
  // vignette
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(0,0,0,0.12)');
  g.addColorStop(0.25, 'rgba(0,0,0,0)');
  g.addColorStop(0.8, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.2)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  addNoise(ctx, w, h, 6 * amount, rng);
}

function makeTex(canvas, anisotropy) {
  return canvasTexture(canvas, { wrap: false, anisotropy, srgb: true });
}

/* ------------------------------------------------------------------ */
/*  Generic sign                                                       */
/* ------------------------------------------------------------------ */

function signTexture({
  w = 1024,
  h = 256,
  bg = '#163a41',
  bg2 = null,
  fg = '#f1ead4',
  accent = '#e6b43c',
  title = '',
  subtitle = '',
  arrow = null,
  border = true,
  seed = 1,
  anisotropy = 8,
  amount = 0.8,
}) {
  const c = makeCanvas(w, h, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, bg);
    g.addColorStop(1, bg2 || bg);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // faint horizontal scan bands (old backlit plastic)
    for (let y = 0; y < h; y += 8) {
      ctx.fillStyle = 'rgba(255,255,255,0.025)';
      ctx.fillRect(0, y, w, 2);
    }

    if (border) {
      ctx.strokeStyle = accent;
      ctx.lineWidth = Math.max(4, h * 0.028);
      ctx.strokeRect(h * 0.055, h * 0.075, w - h * 0.11, h - h * 0.15);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(h * 0.03, h * 0.04, w - h * 0.06, h - h * 0.08);
    }

    // bottom accent strip
    ctx.fillStyle = accent;
    ctx.fillRect(w * 0.07, h * 0.86, w * 0.16, Math.max(3, h * 0.018));
    ctx.fillRect(w * 0.77, h * 0.86, w * 0.16, Math.max(3, h * 0.018));

    const hasSub = Boolean(subtitle);
    const titleY = hasSub ? h * 0.44 : h * 0.5;
    let left = w * 0.07;
    let right = w * 0.93;
    if (arrow) {
      if (arrow === 'left' || arrow === 'up') {
        drawArrow(ctx, w * 0.105, h * 0.5, h * 0.48, arrow, accent);
        left = w * 0.17;
      } else {
        drawArrow(ctx, w * 0.895, h * 0.5, h * 0.48, arrow, accent);
        right = w * 0.83;
      }
    }
    const cx = (left + right) / 2;
    textCenter(ctx, title, cx, titleY, h * 0.5, RUSSO, fg, '', right - left);
    if (hasSub) {
      textCenter(ctx, subtitle, cx, h * 0.73, h * 0.145, MONO, accent, '700', (right - left) * 0.95);
    }
    aged(ctx, w, h, seed, amount);
  });
  return makeTex(c, anisotropy);
}

/* ------------------------------------------------------------------ */
/*  Individual signs                                                   */
/* ------------------------------------------------------------------ */

function mallLogoTex(anisotropy) {
  const w = 1024;
  const h = 256;
  const c = makeCanvas(w, h, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#164752');
    g.addColorStop(1, '#0b2b34');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // decorative diagonal bands
    ctx.save();
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = '#f6d267';
    for (let x = -200; x < w + 100; x += 140) {
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x + 70, h);
      ctx.lineTo(x + 220, 0);
      ctx.lineTo(x + 150, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // logo roundel
    ctx.strokeStyle = '#e9b63a';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(112, 128, 66, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#e9b63a';
    ctx.beginPath();
    ctx.arc(112, 128, 49, 0, Math.PI * 2);
    ctx.fill();
    textCenter(ctx, 'Г', 112, 132, 76, RUSSO, '#123b46');

    // title
    textLeft(ctx, 'ТЦ ГОРИЗОНТ', 208, 112, 106, RUSSO, '#f4edd7', '', 770);
    ctx.fillStyle = '#e9b63a';
    ctx.fillRect(212, 168, 86, 6);
    textLeft(ctx, 'ТОРГОВО-РАЗВЛЕКАТЕЛЬНЫЙ ЦЕНТР  ·  ОСН. 1997', 318, 171, 25, MONO, '#e6cf9a', '700', 640);

    ctx.strokeStyle = '#e9b63a';
    ctx.lineWidth = 6;
    ctx.strokeRect(24, 20, w - 48, h - 40);
    aged(ctx, w, h, 11, 0.7);
  });
  return makeTex(c, anisotropy);
}

function storeSigns(anisotropy) {
  const common = { anisotropy, amount: 0.75, border: true };
  return {
    detMir: makeTex(
      makeCanvas(1024, 256, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#1f4d85');
        g.addColorStop(1, '#16365e');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        // toy blocks
        const blocks = [
          [62, 128, '#e9503f', 'А'],
          [132, 100, '#f2bd3b', 'Б'],
          [198, 148, '#59b36b', 'В'],
        ];
        for (const [x, y, col, ch] of blocks) {
          ctx.fillStyle = col;
          roundRect(ctx, x, y - 36, 64, 64, 10);
          ctx.fill();
          textCenter(ctx, ch, x + 32, y - 3, 38, RUSSO, '#fff7e4');
        }
        textCenter(ctx, 'ДЕТСКИЙ МИР', 610, 106, 108, RUSSO, '#f5efd9', '', 650);
        textCenter(ctx, 'ИГРУШКИ  ·  ОДЕЖДА  ·  ТВОРЧЕСТВО', 610, 201, 30, MONO, '#f2bd3b', '700', 660);
        ctx.strokeStyle = '#f2bd3b';
        ctx.lineWidth = 7;
        ctx.strokeRect(22, 20, w - 44, h - 40);
        aged(ctx, w, h, 31, 0.8);
      }),
      anisotropy
    ),
    apteka: makeTex(
      makeCanvas(1024, 256, (ctx, w, h) => {
        ctx.fillStyle = '#0f4a32';
        ctx.fillRect(0, 0, w, h);
        // green cross
        ctx.fillStyle = '#8fe3a4';
        roundRect(ctx, 64, 58, 140, 140, 16);
        ctx.fill();
        ctx.fillStyle = '#0f4a32';
        ctx.fillRect(120, 78, 28, 100);
        ctx.fillRect(84, 114, 100, 28);
        textCenter(ctx, 'АПТЕКА 24', 590, 108, 116, RUSSO, '#eef5df', '', 640);
        textCenter(ctx, 'ЛЕКАРСТВА  ·  ВИТАМИНЫ  ·  ПАТЕНТЫ', 590, 202, 30, MONO, '#a8e3b8', '700', 660);
        ctx.strokeStyle = '#8fe3a4';
        ctx.lineWidth = 7;
        ctx.strokeRect(22, 20, w - 44, h - 40);
        aged(ctx, w, h, 47, 0.8);
      }),
      anisotropy
    ),
    cafe: signTexture({
      ...common,
      bg: '#551b1c',
      bg2: '#371012',
      fg: '#f4dfb4',
      accent: '#e9a13a',
      title: 'КАФЕ «УЮТ»',
      subtitle: 'ГОРЯЧИЕ ОБЕДЫ  ·  КОФЕ  ·  ВЫПЕЧКА',
      seed: 53,
    }),
    elektronika: signTexture({
      ...common,
      bg: '#15294b',
      bg2: '#0c1a31',
      fg: '#e8eff6',
      accent: '#5ac4e8',
      title: 'ЭЛЕКТРОНИКА',
      subtitle: 'ТЕЛЕВИЗОРЫ  ·  ВИДЕО  ·  АУДИОТЕХНИКА',
      seed: 59,
    }),
    odezhda: signTexture({
      ...common,
      bg: '#3b2946',
      bg2: '#261a2e',
      fg: '#f2e8db',
      accent: '#d99a5b',
      title: 'ОДЕЖДА · ОБУВЬ',
      subtitle: 'НОВАЯ КОЛЛЕКЦИЯ  ·  ОСЕНЬ–ЗИМА',
      seed: 61,
    }),
  };
}

function wayfindingTex(items, { w = 1024, h = 192, bg = '#123239', accent = '#e9b63a', fg = '#f2ecd8', seed = 71, anisotropy } = {}) {
  const c = makeCanvas(w, h, (ctx) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 5;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    const segW = w / items.length;
    items.forEach((it, i) => {
      const x0 = i * segW;
      if (i > 0) {
        ctx.fillStyle = 'rgba(233,182,58,0.45)';
        ctx.fillRect(x0 - 2, 34, 4, h - 68);
      }
      drawArrow(ctx, x0 + 78, h / 2, 84, it.arrow, accent);
      textLeft(ctx, it.text, x0 + 142, h / 2 + 2, 58, RUSSO, fg, '', segW - 170);
    });
    aged(ctx, w, h, seed, 0.7);
  });
  return makeTex(c, anisotropy);
}

function exitTex(anisotropy) {
  const w = 512;
  const h = 160;
  const c = makeCanvas(w, h, (ctx) => {
    ctx.fillStyle = '#0c7c40';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#eafff0';
    ctx.lineWidth = 7;
    ctx.strokeRect(11, 11, w - 22, h - 22);
    textCenter(ctx, 'ВЫХОД', w / 2, 74, 88, RUSSO, '#f2fff5', '', 380);
    textCenter(ctx, 'EXIT', w / 2, 130, 22, MONO, '#d2ffe0', '700');
    // bright spots
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,255,255,0.15)');
    g.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,20,8,0.25)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    addNoise(ctx, w, h, 3, mulberry32(77));
  });
  return makeTex(c, anisotropy);
}

function elevatorDisplayTex(anisotropy) {
  const c = makeCanvas(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#0b0806';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#2a2622';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    // LED glow
    ctx.save();
    ctx.shadowColor = '#ff4e2e';
    ctx.shadowBlur = 22;
    drawArrow(ctx, 66, 68, 48, 'down', '#ff5a3a');
    textLeft(ctx, '−1', 104, 66, 86, RUSSO, '#ff6a4b', '', 140);
    ctx.restore();
    // LED scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1.4);
  });
  return makeTex(c, anisotropy);
}

function closedPaperTex(anisotropy) {
  const w = 512;
  const h = 640;
  const c = makeCanvas(w, h, (ctx) => {
    ctx.fillStyle = '#e6dfca';
    ctx.fillRect(0, 0, w, h);
    // fold creases
    ctx.fillStyle = 'rgba(80,70,50,0.12)';
    ctx.fillRect(0, 208, w, 2);
    ctx.fillRect(0, 416, w, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(0, 210, w, 2);
    ctx.fillStyle = '#f0ebdc';
    ctx.fillRect(w / 2 - 2, 0, 3, h);
    // tape
    ctx.save();
    ctx.translate(46, 34);
    ctx.rotate(-0.6);
    ctx.fillStyle = 'rgba(205,196,160,0.75)';
    ctx.fillRect(-55, -17, 110, 34);
    ctx.restore();
    ctx.save();
    ctx.translate(w - 46, 34);
    ctx.rotate(0.6);
    ctx.fillStyle = 'rgba(205,196,160,0.75)';
    ctx.fillRect(-55, -17, 110, 34);
    ctx.restore();

    textCenter(ctx, 'ЗАКРЫТО', w / 2, 210, 112, RUSSO, '#a52d24', '', w - 70);
    ctx.fillStyle = '#7d2a22';
    ctx.fillRect(90, 282, w - 180, 5);
    textCenter(ctx, 'ПРИНОСИМ ИЗВИНЕНИЯ', w / 2, 360, 34, MONO, '#3c352c', '700');
    textCenter(ctx, 'ЗА ВРЕМЕННЫЕ НЕУДОБСТВА', w / 2, 404, 28, MONO, '#3c352c', '700', w - 80);
    textCenter(ctx, 'АДМИНИСТРАЦИЯ', w / 2, 520, 30, MONO, '#5a5144', '700');
    aged(ctx, w, h, 83, 0.9);
  });
  return makeTex(c, anisotropy);
}

function posterSaleTex(anisotropy) {
  const c = makeCanvas(512, 768, (ctx, w, h) => {
    ctx.fillStyle = '#b63a29';
    ctx.fillRect(0, 0, w, h);
    // sunburst
    ctx.save();
    ctx.translate(w / 2, 350);
    for (let i = 0; i < 24; i++) {
      ctx.rotate(Math.PI / 12);
      ctx.fillStyle = i % 2 ? 'rgba(247,196,68,0.2)' : 'rgba(247,196,68,0)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(600, -58);
      ctx.lineTo(600, 58);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    ctx.fillStyle = '#f2c23e';
    ctx.fillRect(26, 26, w - 52, 64);
    textCenter(ctx, 'ТЦ «ГОРИЗОНТ» · ГИПЕРМАРКЕТ', w / 2, 59, 27, MONO, '#42220f', '700', w - 90);
    textCenter(ctx, 'НОВЫЙ ГОД', w / 2, 156, 66, RUSSO, '#f8e7ba', '', w - 70);
    textCenter(ctx, 'РАСПРОДАЖА', w / 2, 258, 92, RUSSO, '#fff6dd', '', w - 50);
    // big percent
    ctx.save();
    ctx.translate(w / 2, 438);
    ctx.rotate(-0.06);
    textCenter(ctx, '−50%', 0, 0, 190, RUSSO, '#f7ca45', '', w - 20);
    ctx.fillStyle = '#42220f';
    ctx.fillRect(-160, 82, 320, 5);
    ctx.restore();
    textCenter(ctx, 'ТОЛЬКО СЕГОДНЯ', w / 2, 622, 48, RUSSO, '#fff6dd', '', w - 70);
    textCenter(ctx, 'НА ВЕСЬ АССОРТИМЕНТ ДЕТСКОГО МИРА', w / 2, 676, 21, MONO, '#f3d681', '700', w - 70);
    ctx.fillStyle = '#f2c23e';
    ctx.fillRect(26, h - 58, w - 52, 34);
    textCenter(ctx, 'ПРЕДЛОЖЕНИЕ ДЕЙСТВУЕТ БЕССРОЧНО', w / 2, h - 40, 20, MONO, '#42220f', '700', w - 80);
    aged(ctx, w, h, 91, 1.0);
  });
  return makeTex(c, anisotropy);
}

function posterCinemaTex(anisotropy) {
  const c = makeCanvas(512, 768, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#0d1c2a');
    g.addColorStop(0.55, '#1d3444');
    g.addColorStop(1, '#081018');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // moon
    ctx.save();
    ctx.shadowColor = '#f7e9bd';
    ctx.shadowBlur = 40;
    ctx.fillStyle = '#e9dfbd';
    ctx.beginPath();
    ctx.arc(370, 160, 63, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#1a3040';
    ctx.beginPath();
    ctx.arc(347, 142, 57, 0, Math.PI * 2);
    ctx.fill();

    // lone corridor perspective
    ctx.strokeStyle = 'rgba(210,220,205,0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(40, 650); ctx.lineTo(226, 430); ctx.lineTo(286, 430); ctx.lineTo(472, 650);
    ctx.moveTo(100, 650); ctx.lineTo(236, 430);
    ctx.moveTo(412, 650); ctx.lineTo(276, 430);
    ctx.moveTo(190, 620); ctx.lineTo(238, 430);
    ctx.moveTo(322, 620); ctx.lineTo(274, 430);
    ctx.stroke();
    ctx.fillStyle = '#f0e6b0';
    ctx.fillRect(248, 438, 16, 22);

    textCenter(ctx, 'КИНОЗАЛ «ГОРИЗОНТ»', w / 2, 56, 31, MONO, '#e9b63a', '700', w - 70);
    textCenter(ctx, 'НОЧНОЙ СЕАНС', w / 2, 244, 44, RUSSO, '#e8edf0', '', w - 90);
    textCenter(ctx, 'ТИШИНА', w / 2, 338, 126, RUSSO, '#f2efe3', '', w - 40);
    ctx.fillStyle = '#e9b63a';
    ctx.fillRect(120, 416, w - 240, 4);
    textCenter(ctx, 'ПРЕМЬЕРА · 03:17', w / 2, 456, 38, RUSSO, '#e9b63a', '', w - 90);
    textCenter(ctx, 'НЕ ОБОРАЧИВАЙТЕСЬ НА ШАГИ ПОЗАДИ', w / 2, 700, 21, MONO, '#b7c4c9', '700', w - 60);
    ctx.strokeStyle = '#e9b63a';
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    aged(ctx, w, h, 97, 0.9);
  });
  return makeTex(c, anisotropy);
}

function posterMissingTex(anisotropy) {
  const c = makeCanvas(512, 768, (ctx, w, h) => {
    ctx.fillStyle = '#ddd7c7';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#7a2420';
    ctx.fillRect(0, 0, w, 96);
    textCenter(ctx, 'ПРОПАЛ ЧЕЛОВЕК', w / 2, 50, 60, RUSSO, '#f5ecd8', '', w - 40);
    // pixelated portrait
    ctx.fillStyle = '#b9b3a4';
    ctx.fillRect(148, 122, 216, 244);
    ctx.fillStyle = '#6e6a62';
    // head
    ctx.beginPath();
    ctx.ellipse(256, 212, 52, 64, 0, 0, Math.PI * 2);
    ctx.fill();
    // shoulders
    ctx.beginPath();
    ctx.moveTo(160, 366);
    ctx.quadraticCurveTo(162, 286, 256, 280);
    ctx.quadraticCurveTo(350, 286, 352, 366);
    ctx.closePath();
    ctx.fill();
    // face features smudged
    ctx.fillStyle = '#2e2c2a';
    ctx.fillRect(232, 202, 14, 7);
    ctx.fillRect(266, 202, 14, 7);
    ctx.fillRect(245, 242, 22, 5);
    ctx.strokeStyle = '#2a2826';
    ctx.lineWidth = 4;
    ctx.strokeRect(150, 124, 212, 240);
    // glitch strips
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = `rgba(20,18,16,${0.22 + (i % 3) * 0.15})`;
      ctx.fillRect(150, 130 + i * 29 + (i % 2) * 5, 212, 5 + (i % 3) * 2);
    }

    textCenter(ctx, 'КРАВЦОВ АНДРЕЙ, 34 ГОДА', w / 2, 404, 27, MONO, '#1e1c1a', '700', w - 60);
    textLeft(ctx, 'Последний раз видели 17 октября около 22:00', 50, 448, 22, MONO, '#2e2b27', '700', w - 100);
    textLeft(ctx, 'в ТЦ «ГОРИЗОНТ», у служебного коридора.', 50, 480, 22, MONO, '#2e2b27', '700', w - 100);
    textLeft(ctx, 'Был одет: тёмная куртка, серые брюки.', 50, 512, 22, MONO, '#2e2b27', '700', w - 100);
    textCenter(ctx, 'ПРОСЬБА СООБЩИТЬ ЛЮБУЮ ИНФОРМАЦИЮ', w / 2, 566, 22, MONO, '#7a2420', '700', w - 60);
    // tear-off tabs
    const tabs = 8;
    const tabW = (w - 40) / tabs;
    for (let i = 0; i < tabs; i++) {
      const x = 20 + i * tabW;
      ctx.fillStyle = i % 2 ? '#e8e2d2' : '#d5cebb';
      ctx.fillRect(x, 620, tabW - 4, 130);
      ctx.strokeStyle = 'rgba(50,45,38,0.35)';
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(x, 620);
      ctx.lineTo(x, 750);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.save();
      ctx.translate(x + tabW / 2 - 2, 680);
      ctx.rotate(-Math.PI / 2);
      textCenter(ctx, '22-17-17', 0, 0, 23, MONO, '#3a352d', '700');
      ctx.restore();
      if (i === 2 || i === 5) ctx.fillStyle = '#d8d2c0', ctx.fillRect(x, 620, tabW - 4, 130);
    }
    aged(ctx, w, h, 101, 1.0);
  });
  return makeTex(c, anisotropy);
}

function rulesPosterTex(anisotropy) {
  const c = makeCanvas(512, 704, (ctx, w, h) => {
    ctx.fillStyle = '#dcd6c6';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#2c3a3a';
    ctx.lineWidth = 5;
    ctx.strokeRect(16, 16, w - 32, h - 32);
    textCenter(ctx, 'ТЦ «ГОРИЗОНТ»', w / 2, 54, 26, MONO, '#4b463b', '700');
    textCenter(ctx, 'ПРАВИЛА ПОСЕЩЕНИЯ', w / 2, 104, 44, RUSSO, '#1f3336', '', w - 80);
    ctx.fillStyle = '#2c3a3a';
    ctx.fillRect(52, 138, w - 104, 3);

    const rules = [
      '1. Торговый центр работает ежедневно с 10:00 до 22:00.',
      '2. После 22:00 просим посетителей оставаться на месте и ожидать администратора.',
      '3. Не пользуйтесь лифтом без сопровождения сотрудника.',
      '4. Служебный коридор не является частью торгового центра.',
      '5. Если вы слышите свой голос из коридора — не отвечайте.',
      '6. Администрация не несёт ответственности за время, проведённое вне торгового центра.',
      '7. Убедительная просьба не считать этажи.',
    ];
    let y = 170;
    for (const r of rules) {
      y = wrapLines(ctx, r, 50, y, w - 100, 29, { size: 21, weight: '700', color: '#282721' }) + 14;
    }
    ctx.fillStyle = '#7a2420';
    ctx.fillRect(50, y + 6, 56, 4);
    textLeft(ctx, 'АДМИНИСТРАЦИЯ', 50, y + 38, 25, MONO, '#3b362e', '700');
    textCenter(ctx, 'БЕРЕГИТЕ СЕБЯ', w / 2, h - 58, 30, RUSSO, '#7a2420', '', w - 100);
    aged(ctx, w, h, 113, 0.9);
  });
  return makeTex(c, anisotropy);
}

function planBoardTex(anisotropy) {
  const c = makeCanvas(768, 576, (ctx, w, h) => {
    ctx.fillStyle = '#d3ccb5';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#203b3e';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#173c43';
    ctx.fillRect(16, 16, w - 32, 74);
    textCenter(ctx, 'ПЛАН 1 ЭТАЖА', w / 2, 54, 46, RUSSO, '#f1ead4', '', w - 80);
    textCenter(ctx, 'ТЦ «ГОРИЗОНТ»', w - 160, 112, 24, MONO, '#4d4638', '700');

    // map coordinates: hall x 300..700, y 150..500; corridor x 40..300, y 290..360
    const st = '#1f3a3d';
    ctx.strokeStyle = st;
    ctx.lineWidth = 6;
    ctx.fillStyle = 'rgba(176,168,145,0.35)';
    ctx.fillRect(300, 150, 400, 350);
    ctx.strokeRect(300, 150, 400, 350);
    // corridor
    ctx.fillStyle = '#b7a17b';
    ctx.fillRect(150, 290, 150, 70);
    ctx.strokeRect(150, 290, 150, 70);
    // corridor extension left
    ctx.strokeStyle = 'rgba(31,58,61,0.4)';
    ctx.setLineDash([8, 8]);
    ctx.strokeRect(46, 290, 104, 70);
    ctx.setLineDash([]);
    ctx.strokeStyle = st;
    // fountain
    ctx.beginPath();
    ctx.arc(470, 320, 54, 0, Math.PI * 2);
    ctx.fillStyle = '#9eb3ad';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(470, 320, 20, 0, Math.PI * 2);
    ctx.stroke();

    // shop labels
    setFont(ctx, 18, MONO, '700');
    ctx.fillStyle = '#253638';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ДЕТСКИЙ МИР', 612, 205);
    ctx.fillText('АПТЕКА', 660, 320);
    ctx.fillText('КАФЕ', 655, 440);
    ctx.fillText('ЭЛЕКТРОНИКА', 372, 200);
    ctx.fillText('ОДЕЖДА', 372, 460);
    ctx.fillText('ЛИФТ', 430, 180);
    ctx.fillText('ЭСКАЛАТОР', 335, 435);
    ctx.fillText('АДМИНИСТРАЦИЯ', 600, 480);
    ctx.fillText('ВХОД', 500, 536);
    ctx.fillText('КОРИДОР', 92, 278);

    // you are here
    ctx.fillStyle = '#b1271f';
    ctx.beginPath();
    ctx.arc(505, 430, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#b1271f';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(505, 430, 20, 0, Math.PI * 2);
    ctx.stroke();
    textLeft(ctx, 'ВЫ ЗДЕСЬ', 532, 430, 20, MONO, '#b1271f', '700');

    ctx.fillStyle = '#5c5547';
    ctx.fillRect(16, 512, w - 32, 48);
    textCenter(ctx, 'АДМИНИСТРАЦИЯ  ·  КАССА  ·  ОХРАНА  →  ПРАВОЕ КРЫЛО', w / 2, 536, 22, MONO, '#e6dfc9', '700', w - 60);
    aged(ctx, w, h, 127, 0.9);
  });
  return makeTex(c, anisotropy);
}

function tutorialBoardTex(anisotropy) {
  const c = makeCanvas(768, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#143b3d';
    ctx.fillRect(0, 0, w, h);
    // outer border
    ctx.strokeStyle = '#e6b43c';
    ctx.lineWidth = 10;
    ctx.strokeRect(22, 22, w - 44, h - 44);
    ctx.strokeStyle = 'rgba(230,180,60,0.35)';
    ctx.lineWidth = 3;
    ctx.strokeRect(38, 38, w - 76, h - 76);
    // subtle pattern
    ctx.strokeStyle = 'rgba(255,255,255,0.03)';
    ctx.lineWidth = 2;
    for (let y = 50; y < h; y += 34) {
      ctx.beginPath();
      ctx.moveTo(40, y);
      ctx.lineTo(w - 40, y);
      ctx.stroke();
    }

    textCenter(ctx, 'ПАМЯТКА ПОСЕТИТЕЛЮ', w / 2, 92, 28, MONO, '#e6b43c', '700');
    textCenter(ctx, 'КАК ДВИГАТЬСЯ', w / 2, 152, 66, RUSSO, '#f4eedb', '', w - 110);
    ctx.fillStyle = '#e6b43c';
    ctx.fillRect(150, 196, w - 300, 5);

    const cards = [
      {
        y: 236,
        h: 196,
        num: '1',
        title: 'БЕЗ КНОПОК',
        body: 'Просто касайся ладонями пола, стен и предметов. GRIP не нужен. Толкни ладонями пол вниз и оторви — прыжок; резко назад — полёт вперёд.',
        icon: (ctx, cx, cy) => {
          for (const [dx, col] of [[-52, '#d7cfbb'], [30, '#d7cfbb']]) {
            ctx.save();
            ctx.translate(cx + dx, cy);
            ctx.rotate(dx < 0 ? -0.2 : 0.2);
            ctx.fillStyle = col;
            roundRect(ctx, -26, -62, 52, 124, 24);
            ctx.fill();
            ctx.fillStyle = '#2a2e2d';
            roundRect(ctx, -18, 6, 36, 30, 9);
            ctx.fill();
            ctx.fillStyle = '#e6b43c';
            roundRect(ctx, -20, 14, 40, 8, 4);
            ctx.fill();
            ctx.restore();
          }
        },
      },
      {
        y: 456,
        h: 196,
        num: '2',
        title: 'ТЯНИ РУКУ К СЕБЕ',
        body: 'Ладонь касается пола, стены или предмета и идёт назад — тело едет вперёд. Резко проведи по полу и подними руки — прыжок и скорость.',
        icon: (ctx, cx, cy) => {
          ctx.strokeStyle = '#f4eedb';
          ctx.lineWidth = 8;
          ctx.lineCap = 'round';
          for (const off of [-44, 0, 44]) {
            ctx.beginPath();
            ctx.arc(cx + off, cy, 28, Math.PI * 0.15, Math.PI * 2 * 0.85);
            ctx.stroke();
          }
          drawArrow(ctx, cx - 4, cy - 58, 64, 'left', '#e6b43c');
          drawArrow(ctx, cx - 4, cy + 58, 64, 'left', '#e6b43c');
        },
      },
      {
        y: 676,
        h: 176,
        num: '3',
        title: 'СТИКИ — ЗАПАСНОЙ ВАРИАНТ',
        body: 'Левый стик — плавный шаг. Правый стик — поворот на 30°.',
        icon: (ctx, cx, cy) => {
          for (const [dx, lab] of [[-46, 'L'], [46, 'R']]) {
            ctx.fillStyle = '#222a2a';
            ctx.beginPath();
            ctx.arc(cx + dx, cy, 45, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#e6b43c';
            ctx.lineWidth = 5;
            ctx.stroke();
            ctx.fillStyle = '#e6b43c';
            ctx.fillRect(cx + dx - 7, cy - 22, 14, 44);
            ctx.fillRect(cx + dx - 22, cy - 7, 44, 14);
            textCenter(ctx, lab, cx + dx, cy + 1, 23, RUSSO, '#143b3d');
          }
        },
      },
    ];

    for (const card of cards) {
      ctx.fillStyle = 'rgba(255,248,224,0.055)';
      roundRect(ctx, 56, card.y, w - 112, card.h, 18);
      ctx.fill();
      ctx.strokeStyle = 'rgba(230,180,60,0.28)';
      ctx.lineWidth = 2;
      roundRect(ctx, 56, card.y, w - 112, card.h, 18);
      ctx.stroke();

      // number badge
      ctx.fillStyle = '#e6b43c';
      ctx.beginPath();
      ctx.arc(98, card.y + 42, 24, 0, Math.PI * 2);
      ctx.fill();
      textCenter(ctx, card.num, 98, card.y + 44, 30, RUSSO, '#143b3d');

      // icon
      card.icon(ctx, 172, card.y + card.h / 2 + 10);

      // text
      textLeft(ctx, card.title, 292, card.y + 48, 36, RUSSO, '#f4eedb', '', 412);
      wrapLines(ctx, card.body, 292, card.y + 82, 404, 29, { size: 22, weight: '700', color: '#d9d1b8' });
    }

    // footer
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    roundRect(ctx, 56, 876, w - 112, 104, 14);
    ctx.fill();
    textCenter(ctx, 'ДВЕРИ ОТКРОЮТСЯ ПОЗЖЕ.', w / 2, 910, 27, RUSSO, '#e6b43c', '', w - 120);
    textCenter(ctx, 'Сейчас просто осмотритесь. ТЦ «ГОРИЗОНТ» ждёт.', w / 2, 948, 21, MONO, '#cfc6ab', '700', w - 120);

    aged(ctx, w, h, 131, 0.65);
  });
  return makeTex(c, anisotropy);
}

function fountainPlaqueTex(anisotropy) {
  const c = makeCanvas(1024, 160, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#a98a4f');
    g.addColorStop(0.5, '#7d6233');
    g.addColorStop(1, '#5c4724');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#332614';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.strokeStyle = 'rgba(245,225,170,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    textCenter(ctx, 'ФОНТАН ЖЕЛАНИЙ', w / 2, 62, 60, RUSSO, '#2b1f10', '', w - 90);
    textCenter(ctx, 'ТЦ «ГОРИЗОНТ» · 1997 · ЖЕЛАНИЯ НЕ ВОЗВРАЩАЮТСЯ', w / 2, 118, 22, MONO, '#2b1f10', '700', w - 90);
    aged(ctx, w, h, 137, 0.8);
  });
  return makeTex(c, anisotropy);
}

function crtScreenTex(anisotropy) {
  const c = makeCanvas(512, 384, (ctx, w, h) => {
    ctx.fillStyle = '#031209';
    ctx.fillRect(0, 0, w, h);
    // faint phosphor glow
    const g = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, 320);
    g.addColorStop(0, 'rgba(50,120,76,0.2)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    const lines = [
      'ТЦ "ГОРИЗОНТ"',
      'ИНФОРМАЦИОННАЯ СИСТЕМА v1.97',
      '--------------------------------',
      '> СМЕНА: НЕ ЗАВЕРШЕНА',
      '> ВРЕМЯ: 03:17',
      '> ЛИФТ: НЕ ОТВЕЧАЕТ',
      '> ВЫХОД: ЗАКРЫТ',
      '> ПОСЕТИТЕЛЕЙ В ЗДАНИИ: 1',
      '> ОЖИДАЙТЕ АДМИНИСТРАТОРА_',
    ];
    ctx.save();
    ctx.shadowColor = '#42ff8a';
    ctx.shadowBlur = 9;
    setFont(ctx, 24, MONO, '700');
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach((line, i) => {
      ctx.fillStyle = i === 0 ? '#c8ffd8' : i === 8 ? '#9dffbf' : '#6bf099';
      ctx.fillText(line, 28, 42 + i * 36);
    });
    ctx.restore();

    // scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1.5);
    // rounded bezel corners darkening
    const v = ctx.createRadialGradient(w / 2, h / 2, 100, w / 2, h / 2, 340);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.7)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
  });
  return makeTex(c, anisotropy);
}

function vendingFrontTex(anisotropy) {
  const rng = mulberry32(151);
  const c = makeCanvas(512, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#6d2020';
    ctx.fillRect(0, 0, w, h);
    // header
    const g = ctx.createLinearGradient(0, 0, 0, 150);
    g.addColorStop(0, '#b23a2f');
    g.addColorStop(1, '#7c2321');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, 150);
    textCenter(ctx, 'ГАЗИРОВКА', w / 2, 66, 76, RUSSO, '#f5d56b', '', w - 80);
    textCenter(ctx, 'ХОЛОДНЫЕ НАПИТКИ · 1997', w / 2, 122, 24, MONO, '#f3dca0', '700');
    // glass display
    ctx.fillStyle = '#0b1716';
    ctx.fillRect(34, 170, w - 68, 580);
    const cols = ['#d94c38', '#e8b43c', '#4f9d68', '#4a86c2', '#d47a3a', '#b9b6a8', '#8d4fa0'];
    for (let row = 0; row < 5; row++) {
      const y = 204 + row * 108;
      // shelf
      ctx.fillStyle = '#5f6862';
      ctx.fillRect(34, y + 76, w - 68, 7);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(34, y + 76, w - 68, 2);
      for (let k = 0; k < 6; k++) {
        const x = 56 + k * 68;
        ctx.fillStyle = cols[(row * 2 + k * 3 + ((rng() * 2) | 0)) % cols.length];
        roundRect(ctx, x, y + 8, 42, 70, 8);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(x + 6, y + 16, 6, 54);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(x + 4, y + 38, 34, 14);
      }
    }
    // glass reflection
    ctx.save();
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = '#d8f2ea';
    ctx.beginPath();
    ctx.moveTo(80, 170);
    ctx.lineTo(190, 170);
    ctx.lineTo(80, 560);
    ctx.lineTo(80, 420);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(250, 170);
    ctx.lineTo(300, 170);
    ctx.lineTo(140, 750);
    ctx.lineTo(100, 750);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // control panel
    ctx.fillStyle = '#2a2c2b';
    ctx.fillRect(34, 776, w - 68, 150);
    ctx.fillStyle = '#7fe0c1';
    ctx.fillRect(58, 800, 170, 42);
    textCenter(ctx, '00:00', 143, 822, 30, MONO, '#082018', '700');
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i === 2 ? '#e8b43c' : '#555b58';
      ctx.beginPath();
      ctx.arc(286 + (i % 3) * 54, 820 + ((i / 3) | 0) * 50, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1b1d1c';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    // coin slot
    ctx.fillStyle = '#0e0f0f';
    ctx.fillRect(62, 868, 96, 12);
    ctx.fillStyle = '#9a9e99';
    ctx.fillRect(108, 856, 4, 36);
    textCenter(ctx, 'МОНЕТЫ 5 · 10 · 50 КОП.', 150, 904, 16, MONO, '#c7c4b8', '700');
    // footer
    ctx.fillStyle = '#3a1313';
    ctx.fillRect(0, 926, w, 98);
    textCenter(ctx, 'АО «ГОРИЗОНТ-СЕРВИС»', w / 2, 972, 24, MONO, '#b9a787', '700');
    // taped note
    ctx.save();
    ctx.translate(w / 2, 528);
    ctx.rotate(-0.13);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-158, -74, 324, 154);
    ctx.fillStyle = '#e8e1cd';
    ctx.fillRect(-164, -80, 324, 154);
    ctx.fillStyle = 'rgba(205,196,160,0.8)';
    ctx.fillRect(-130, -98, 74, 28);
    ctx.fillRect(62, -98, 74, 28);
    textCenter(ctx, 'НЕ РАБОТАЕТ', 0, -8, 52, RUSSO, '#9f2c24', '', 290);
    textCenter(ctx, 'ПРОСЬБА НЕ СТУЧАТЬ', 0, 44, 21, MONO, '#403a31', '700');
    ctx.restore();
    aged(ctx, w, h, 157, 0.9);
  });
  return makeTex(c, anisotropy);
}

function clockTex(anisotropy) {
  const c = makeCanvas(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#d9d2bc';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#2e2c27';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(128, 128, 112, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const r1 = i % 5 === 0 ? 92 : 100;
      ctx.lineWidth = i % 5 === 0 ? 5 : 2;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(a) * r1, 128 + Math.sin(a) * r1);
      ctx.lineTo(128 + Math.cos(a) * 106, 128 + Math.sin(a) * 106);
      ctx.stroke();
    }
    const nums = [['12', 128, 42], ['3', 214, 130], ['6', 128, 216], ['9', 42, 130]];
    for (const [t, x, y] of nums) textCenter(ctx, t, x, y, 28, RUSSO, '#2e2c27');
    // 3:17
    const hourA = ((3 + 17 / 60) / 12) * Math.PI * 2 - Math.PI / 2;
    const minA = (17 / 60) * Math.PI * 2 - Math.PI / 2;
    ctx.strokeStyle = '#252320';
    ctx.lineCap = 'round';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 + Math.cos(hourA) * 56, 128 + Math.sin(hourA) * 56);
    ctx.stroke();
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 + Math.cos(minA) * 86, 128 + Math.sin(minA) * 86);
    ctx.stroke();
    ctx.fillStyle = '#8e2b23';
    ctx.beginPath();
    ctx.arc(128, 128, 8, 0, Math.PI * 2);
    ctx.fill();
    // cracked glass
    ctx.strokeStyle = 'rgba(240,236,220,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(212, 58);
    ctx.lineTo(182, 92);
    ctx.lineTo(194, 114);
    ctx.lineTo(166, 142);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(182, 92);
    ctx.lineTo(156, 84);
    ctx.stroke();
    // grime
    blotch(ctx, 80, 190, 60, '44,38,24', 0.25);
    addNoise(ctx, w, h, 7, mulberry32(163));
  });
  return makeTex(c, anisotropy);
}

function wetFloorTex(anisotropy) {
  const c = makeCanvas(512, 768, (ctx, w, h) => {
    ctx.fillStyle = '#e3b42f';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#17150f';
    ctx.lineWidth = 16;
    ctx.strokeRect(16, 16, w - 32, h - 32);
    // warning triangle
    ctx.lineWidth = 18;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(w / 2, 74);
    ctx.lineTo(w - 86, 388);
    ctx.lineTo(86, 388);
    ctx.closePath();
    ctx.stroke();
    // falling figure
    ctx.lineCap = 'round';
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(300, 194, 26, 0, Math.PI * 2);
    ctx.fillStyle = '#17150f';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(276, 232);
    ctx.lineTo(224, 304);
    ctx.lineTo(278, 338);
    ctx.moveTo(224, 304);
    ctx.lineTo(154, 286);
    ctx.moveTo(272, 252);
    ctx.lineTo(336, 262);
    ctx.lineTo(356, 214);
    ctx.stroke();
    // floor line
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(110, 356);
    ctx.lineTo(400, 356);
    ctx.stroke();

    textCenter(ctx, 'ОСТОРОЖНО', w / 2, 470, 76, RUSSO, '#17150f', '', w - 90);
    textCenter(ctx, 'МОКРЫЙ ПОЛ', w / 2, 572, 64, RUSSO, '#17150f', '', w - 110);
    textCenter(ctx, 'СКОЛЬЗКО · ПРОСЬБА ОБХОДИТЬ', w / 2, 668, 24, MONO, '#17150f', '700', w - 100);
    aged(ctx, w, h, 173, 0.8);
  });
  return makeTex(c, anisotropy);
}

export function labelTexture(text, anisotropy = 8, opts = {}) {
  const w = opts.w || 256;
  const h = opts.h || 96;
  const c = makeCanvas(w, h, (ctx) => {
    ctx.fillStyle = opts.bg || '#17393e';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = opts.accent || '#c9b98f';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    textCenter(ctx, text, w / 2, h / 2 + 2, opts.size || 46, opts.family || RUSSO, opts.fg || '#efe7cf', '', w - 34);
    aged(ctx, w, h, 181, 0.5);
  });
  return makeTex(c, anisotropy);
}

/* ------------------------------------------------------------------ */
/*  Public factory                                                     */
/* ------------------------------------------------------------------ */

export function createSignSet(anisotropy = 8) {
  return {
    mallLogo: mallLogoTex(anisotropy),
    stores: storeSigns(anisotropy),
    wayLiftAdmin: wayfindingTex(
      [
        { text: 'ЛИФТЫ', arrow: 'up' },
        { text: 'АДМИНИСТРАЦИЯ', arrow: 'right' },
      ],
      { anisotropy, seed: 71 }
    ),
    wayCorridor: wayfindingTex(
      [
        { text: 'СЛУЖЕБНЫЙ КОРИДОР', arrow: 'left' },
        { text: 'АРХИВ · ЩИТОВАЯ', arrow: 'up' },
      ],
      { anisotropy, seed: 73, bg: '#1c3e35' }
    ),
    exit: exitTex(anisotropy),
    elevatorDisplay: elevatorDisplayTex(anisotropy),
    closedPaper: closedPaperTex(anisotropy),
    posterSale: posterSaleTex(anisotropy),
    posterCinema: posterCinemaTex(anisotropy),
    posterMissing: posterMissingTex(anisotropy),
    rulesPoster: rulesPosterTex(anisotropy),
    planBoard: planBoardTex(anisotropy),
    tutorialBoard: tutorialBoardTex(anisotropy),
    fountainPlaque: fountainPlaqueTex(anisotropy),
    crtScreen: crtScreenTex(anisotropy),
    vendingFront: vendingFrontTex(anisotropy),
    clock: clockTex(anisotropy),
    wetFloor: wetFloorTex(anisotropy),
  };
}

export { signTexture };
