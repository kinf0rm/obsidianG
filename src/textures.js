import * as THREE from 'three';
import { clamp, lerp, smoothstep, mulberry32 } from './utils.js';

const ANISO = 8;

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function canvasTexture(canvas, { srgb = true, repeat = true, aniso = ANISO } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

/* ------------------------------------------------------------------ */
/*  Tileable fractal noise                                             */
/* ------------------------------------------------------------------ */

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function tileNoise(x, y, period, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const xa = ((x0 % period) + period) % period, xb = (xa + 1) % period;
  const ya = ((y0 % period) + period) % period, yb = (ya + 1) % period;
  const a = hash2(xa, ya, seed), b = hash2(xb, ya, seed);
  const c = hash2(xa, yb, seed), d = hash2(xb, yb, seed);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}

function fbm(u, v, freq, octaves, seed, gain = 0.5) {
  let sum = 0, amp = 1, norm = 0, f = freq;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileNoise(u * f, v * f, f, seed + i * 131);
    norm += amp;
    amp *= gain;
    f *= 2;
  }
  return sum / norm;
}

function strokeWrapped(ctx, size, draw) {
  for (let ox = -size; ox <= size; ox += size) {
    for (let oy = -size; oy <= size; oy += size) {
      ctx.save();
      ctx.translate(ox, oy);
      draw(ctx);
      ctx.restore();
    }
  }
}

function drawCracks(ctx, size, rnd, count, { color = 'rgba(14,12,10,', width = 1.4, maxLen = 200, alpha = 0.55 } = {}) {
  for (let i = 0; i < count; i++) {
    const startX = rnd() * size, startY = rnd() * size;
    const segments = 4 + Math.floor(rnd() * 8);
    let angle = rnd() * Math.PI * 2;
    const pts = [[startX, startY]];
    let x = startX, y = startY;
    for (let s = 0; s < segments; s++) {
      angle += (rnd() - 0.5) * 1.3;
      const len = (maxLen / segments) * (0.5 + rnd());
      x += Math.cos(angle) * len;
      y += Math.sin(angle) * len;
      pts.push([x, y]);
    }
    const a = alpha * (0.55 + rnd() * 0.45);
    strokeWrapped(ctx, size, (c) => {
      c.strokeStyle = color + a.toFixed(3) + ')';
      c.lineWidth = width * (0.6 + rnd() * 0.7);
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(pts[0][0], pts[0][1]);
      for (let p = 1; p < pts.length; p++) c.lineTo(pts[p][0], pts[p][1]);
      c.stroke();
    });
  }
}

function makeSurfaceSet(opts) {
  const {
    seed = 1, size = 512, base = [120, 122, 124], variance = 34, freq = 4,
    blockLines = 0, horizontalLines = 0, tieHoles = false, cracks = 8,
    stains = 10, streaks = 0, grain = 1, roughnessBase = 0.78,
  } = opts;
  const rnd = mulberry32(seed * 7919 + 13);
  const colorC = makeCanvas(size, size);
  const bumpC = makeCanvas(size, size);
  const roughC = makeCanvas(size, size);
  const cctx = colorC.getContext('2d');
  const bctx = bumpC.getContext('2d');
  const rctx = roughC.getContext('2d');
  const cimg = cctx.createImageData(size, size);
  const bimg = bctx.createImageData(size, size);
  const rimg = rctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = fbm(u, v, freq, 5, seed);
      const n2 = fbm(u, v, freq * 4, 3, seed + 101);
      const n3 = tileNoise(u * 96, v * 96, 96, seed + 55);
      const blot = fbm(u, v, 2, 2, seed + 211);
      const val = (n1 - 0.5) * 1.15 + (n2 - 0.5) * 0.55 + (n3 - 0.5) * 0.24 * grain + (blot - 0.5) * 0.7;
      const shade = 1 + val * (variance / 128);
      const i = (y * size + x) * 4;
      cimg.data[i] = clamp(base[0] * shade + (n1 - 0.5) * 9, 0, 255);
      cimg.data[i + 1] = clamp(base[1] * shade + (n2 - 0.5) * 7, 0, 255);
      cimg.data[i + 2] = clamp(base[2] * shade + (blot - 0.5) * 9, 0, 255);
      cimg.data[i + 3] = 255;
      const h = clamp(0.5 + (n1 - 0.5) * 0.55 + (n2 - 0.5) * 0.35 + (n3 - 0.5) * 0.28 - Math.max(0, blot - 0.58) * 0.5, 0, 1);
      const hv = h * 255;
      bimg.data[i] = bimg.data[i + 1] = bimg.data[i + 2] = hv;
      bimg.data[i + 3] = 255;
      const r = clamp(roughnessBase + (n2 - 0.5) * 0.28 + (n3 - 0.5) * 0.1 + (blot - 0.5) * 0.3 - (h - 0.5) * 0.18, 0.05, 1) * 255;
      rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = r;
      rimg.data[i + 3] = 255;
    }
  }
  cctx.putImageData(cimg, 0, 0);
  bctx.putImageData(bimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);

  // Large tonal blotches / damp stains.
  for (let i = 0; i < stains; i++) {
    const sx = rnd() * size, sy = rnd() * size, rad = size * (0.045 + rnd() * 0.13);
    const dark = rnd() > 0.35;
    const alpha = (dark ? 0.1 + rnd() * 0.13 : 0.035 + rnd() * 0.05) * (dark ? 1 : 1);
    strokeWrapped(cctx, size, (c) => {
      const g = c.createRadialGradient(sx, sy, rad * 0.1, sx, sy, rad);
      g.addColorStop(0, dark ? `rgba(18,17,16,${alpha})` : `rgba(205,200,185,${alpha * 0.8})`);
      g.addColorStop(0.7, dark ? `rgba(18,17,16,${alpha * 0.55})` : `rgba(205,200,185,${alpha * 0.3})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(sx, sy, rad, 0, Math.PI * 2);
      c.fill();
    });
  }

  // Water / grime streaks running down.
  for (let i = 0; i < streaks; i++) {
    const sx = rnd() * size, top = rnd() * size * 0.45, len = size * (0.25 + rnd() * 0.6), w = 1 + rnd() * 5;
    const alpha = 0.05 + rnd() * 0.1;
    strokeWrapped(cctx, size, (c) => {
      const g = c.createLinearGradient(0, top, 0, top + len);
      g.addColorStop(0, `rgba(12,14,13,${alpha})`);
      g.addColorStop(0.6, `rgba(12,14,13,${alpha * 0.6})`);
      g.addColorStop(1, 'rgba(12,14,13,0)');
      c.fillStyle = g;
      c.fillRect(sx - w / 2, top, w, len);
    });
  }

  // Expansion / panel seams.
  if (blockLines > 0) {
    const step = size / blockLines;
    for (let k = 0; k < blockLines; k++) {
      const p = k * step;
      const lw = Math.max(2, size / 256);
      strokeWrapped(cctx, size, (c) => {
        c.strokeStyle = 'rgba(10,11,11,0.62)';
        c.lineWidth = lw;
        c.beginPath(); c.moveTo(p, 0); c.lineTo(p, size); c.stroke();
        c.beginPath(); c.moveTo(0, p); c.lineTo(size, p); c.stroke();
        c.strokeStyle = 'rgba(235,235,225,0.09)';
        c.lineWidth = 1;
        c.beginPath(); c.moveTo(p + lw, 0); c.lineTo(p + lw, size); c.stroke();
        c.beginPath(); c.moveTo(0, p + lw); c.lineTo(size, p + lw); c.stroke();
      });
      strokeWrapped(bctx, size, (c) => {
        c.strokeStyle = 'rgba(0,0,0,0.85)';
        c.lineWidth = lw + 1;
        c.beginPath(); c.moveTo(p, 0); c.lineTo(p, size); c.stroke();
        c.beginPath(); c.moveTo(0, p); c.lineTo(size, p); c.stroke();
      });
      strokeWrapped(rctx, size, (c) => {
        c.strokeStyle = 'rgba(255,255,255,0.35)';
        c.lineWidth = lw + 2;
        c.beginPath(); c.moveTo(p, 0); c.lineTo(p, size); c.stroke();
        c.beginPath(); c.moveTo(0, p); c.lineTo(size, p); c.stroke();
      });
    }
  }
  if (horizontalLines > 0) {
    const step = size / horizontalLines;
    for (let k = 0; k < horizontalLines; k++) {
      const p = (k + 0.5) * step;
      strokeWrapped(cctx, size, (c) => {
        c.strokeStyle = 'rgba(8,9,10,0.36)';
        c.lineWidth = 3;
        c.beginPath(); c.moveTo(0, p); c.lineTo(size, p); c.stroke();
        c.strokeStyle = 'rgba(230,232,230,0.07)';
        c.lineWidth = 1;
        c.beginPath(); c.moveTo(0, p + 2.5); c.lineTo(size, p + 2.5); c.stroke();
      });
      strokeWrapped(bctx, size, (c) => {
        c.strokeStyle = 'rgba(0,0,0,0.6)';
        c.lineWidth = 4;
        c.beginPath(); c.moveTo(0, p); c.lineTo(size, p); c.stroke();
      });
    }
  }
  if (tieHoles) {
    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        const cx = (gx + 0.5) * size / 4, cy = (gy + 0.5) * size / 4;
        strokeWrapped(cctx, size, (c) => {
          const g = c.createRadialGradient(cx, cy, 0, cx, cy, 6);
          g.addColorStop(0, 'rgba(8,8,8,0.85)');
          g.addColorStop(0.65, 'rgba(10,10,10,0.5)');
          g.addColorStop(1, 'rgba(10,10,10,0)');
          c.fillStyle = g;
          c.beginPath(); c.arc(cx, cy, 7, 0, Math.PI * 2); c.fill();
          if (rnd() > 0.45) {
            c.strokeStyle = 'rgba(30,24,18,0.22)';
            c.lineWidth = 2 + rnd() * 3;
            c.beginPath(); c.moveTo(cx, cy + 4); c.lineTo(cx + (rnd() - 0.5) * 5, cy + 24 + rnd() * 70); c.stroke();
          }
        });
      }
    }
  }

  drawCracks(cctx, size, rnd, cracks, { maxLen: size * 0.4 });
  drawCracks(bctx, size, rnd, Math.ceil(cracks / 2), { color: 'rgba(0,0,0,', maxLen: size * 0.36, alpha: 0.8, width: 1.1 });

  // Fine grit speckles.
  for (let i = 0; i < size * 5; i++) {
    const x = rnd() * size, y = rnd() * size;
    const c = cctx;
    c.fillStyle = rnd() > 0.5 ? `rgba(230,225,210,${0.03 + rnd() * 0.06})` : `rgba(10,10,10,${0.05 + rnd() * 0.09})`;
    c.fillRect(x, y, 1 + rnd() * 1.6, 1 + rnd() * 1.6);
  }

  return {
    map: canvasTexture(colorC, { srgb: true }),
    bumpMap: canvasTexture(bumpC, { srgb: false }),
    roughnessMap: canvasTexture(roughC, { srgb: false }),
  };
}

/* ------------------------------------------------------------------ */
/*  Public procedural texture builders                                 */
/* ------------------------------------------------------------------ */

export function makeFloorTextures() {
  return makeSurfaceSet({
    seed: 11, size: 512, base: [104, 105, 103], variance: 30, freq: 4,
    blockLines: 2, cracks: 11, stains: 15, streaks: 0, grain: 1.2, roughnessBase: 0.7,
  });
}

export function makeWallTextures() {
  return makeSurfaceSet({
    seed: 27, size: 512, base: [116, 120, 124], variance: 27, freq: 4,
    blockLines: 0, horizontalLines: 4, tieHoles: true, cracks: 6, stains: 12,
    streaks: 16, grain: 0.9, roughnessBase: 0.84,
  });
}

export function makeMetalTextures() {
  const size = 512, seed = 43;
  const rnd = mulberry32(seed);
  const colorC = makeCanvas(size, size), bumpC = makeCanvas(size, size), roughC = makeCanvas(size, size);
  const cctx = colorC.getContext('2d'), bctx = bumpC.getContext('2d'), rctx = roughC.getContext('2d');
  const cimg = cctx.createImageData(size, size), bimg = bctx.createImageData(size, size), rimg = rctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const brushed = fbm(u, v, 4, 3, seed) * 0.4 + tileNoise(u * 8, v * 128, 1024, seed + 9) * 0.25 + fbm(u, v, 16, 2, seed + 51) * 0.35;
      const blot = fbm(u, v, 2, 2, seed + 19);
      const sh = 0.82 + (brushed - 0.5) * 0.5 + (blot - 0.5) * 0.3;
      const i = (y * size + x) * 4;
      cimg.data[i] = clamp(62 * sh, 0, 255);
      cimg.data[i + 1] = clamp(68 * sh, 0, 255);
      cimg.data[i + 2] = clamp(74 * sh, 0, 255);
      cimg.data[i + 3] = 255;
      const hv = clamp(0.5 + (brushed - 0.5) * 0.45 + (blot - 0.5) * 0.2, 0, 1) * 255;
      bimg.data[i] = bimg.data[i + 1] = bimg.data[i + 2] = hv; bimg.data[i + 3] = 255;
      const rv = clamp(0.44 + (blot - 0.5) * 0.4 + (brushed - 0.5) * 0.22, 0.12, 0.9) * 255;
      rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = rv; rimg.data[i + 3] = 255;
    }
  }
  cctx.putImageData(cimg, 0, 0); bctx.putImageData(bimg, 0, 0); rctx.putImageData(rimg, 0, 0);
  // scratches
  for (let i = 0; i < 90; i++) {
    const x = rnd() * size, y = rnd() * size, len = 8 + rnd() * 90, a = (rnd() - 0.5) * 0.35 + (rnd() > 0.7 ? Math.PI / 2 : 0);
    const light = rnd() > 0.35;
    strokeWrapped(cctx, size, (c) => {
      c.strokeStyle = light ? `rgba(200,208,214,${0.06 + rnd() * 0.14})` : `rgba(10,10,10,${0.1 + rnd() * 0.16})`;
      c.lineWidth = 0.6 + rnd() * 0.8;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); c.stroke();
    });
  }
  // plate seams + rivets
  for (const p of [0, size / 2]) {
    strokeWrapped(cctx, size, (c) => {
      c.strokeStyle = 'rgba(6,7,8,0.65)'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(p, 0); c.lineTo(p, size); c.stroke();
      c.beginPath(); c.moveTo(0, p); c.lineTo(size, p); c.stroke();
      c.strokeStyle = 'rgba(180,190,200,0.1)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(p + 2, 0); c.lineTo(p + 2, size); c.stroke();
      c.beginPath(); c.moveTo(0, p + 2); c.lineTo(size, p + 2); c.stroke();
    });
    strokeWrapped(bctx, size, (c) => {
      c.strokeStyle = 'rgba(0,0,0,0.9)'; c.lineWidth = 4;
      c.beginPath(); c.moveTo(p, 0); c.lineTo(p, size); c.stroke();
      c.beginPath(); c.moveTo(0, p); c.lineTo(size, p); c.stroke();
    });
  }
  for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) {
    for (const [ox, oy] of [[0, 0], [0.5, 0.5]]) {
      const cx = (gx + 0.5 + ox * 0.5) * size / 4, cy = (gy + 0.5 + oy * 0.5) * size / 4;
      if (ox === 0.5) continue;
      strokeWrapped(cctx, size, (c) => {
        c.fillStyle = 'rgba(15,18,20,0.85)'; c.beginPath(); c.arc(cx, cy, 3.4, 0, 7); c.fill();
        c.fillStyle = 'rgba(160,170,178,0.45)'; c.beginPath(); c.arc(cx - 0.7, cy - 0.8, 1.8, 0, 7); c.fill();
      });
      strokeWrapped(bctx, size, (c) => {
        c.fillStyle = 'rgba(255,255,255,0.7)'; c.beginPath(); c.arc(cx, cy, 3, 0, 7); c.fill();
      });
    }
  }
  return {
    map: canvasTexture(colorC, { srgb: true }),
    bumpMap: canvasTexture(bumpC, { srgb: false }),
    roughnessMap: canvasTexture(roughC, { srgb: false }),
  };
}

export function makeHazardTexture() {
  const w = 512, h = 128;
  const c = makeCanvas(w, h), ctx = c.getContext('2d');
  ctx.fillStyle = '#d3a21c'; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#131313';
  const stripe = 58;
  for (let x = -h; x < w + h; x += stripe * 2) {
    ctx.beginPath();
    ctx.moveTo(x, h); ctx.lineTo(x + stripe, h); ctx.lineTo(x + stripe + h, 0); ctx.lineTo(x + h, 0); ctx.closePath();
    ctx.fill();
  }
  const rnd = mulberry32(99);
  for (let i = 0; i < 420; i++) {
    const x = rnd() * w, y = rnd() * h, s = 1 + rnd() * 5;
    ctx.fillStyle = rnd() > 0.4 ? `rgba(22,20,16,${0.2 + rnd() * 0.45})` : `rgba(190,175,130,${0.08 + rnd() * 0.18})`;
    ctx.fillRect(x, y, s * (0.4 + rnd() * 2), s * (0.3 + rnd()));
  }
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(0,0,0,0.3)'); g.addColorStop(0.4, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.32)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  return canvasTexture(c, { srgb: true });
}

export function makeCrateTexture(opts = {}) {
  const { seed = 5, base = '#3f483c', label = 'ОБСИДИАН-7', sub = 'СЕКТОР B // 24×18', accent = '#d2a521' } = opts;
  const s = 512, c = makeCanvas(s, s), ctx = c.getContext('2d');
  const rnd = mulberry32(seed * 991);
  ctx.fillStyle = base; ctx.fillRect(0, 0, s, s);
  // mottled paint
  for (let i = 0; i < 1800; i++) {
    ctx.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${0.012 + rnd() * 0.035})` : `rgba(0,0,0,${0.02 + rnd() * 0.06})`;
    const w = 4 + rnd() * 50, h = 2 + rnd() * 16;
    ctx.fillRect(rnd() * s, rnd() * s, w, h);
  }
  // worn patches
  for (let i = 0; i < 18; i++) {
    const x = rnd() * s, y = rnd() * s, r = 10 + rnd() * 45;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(18,18,15,0.3)'); g.addColorStop(0.6, 'rgba(30,28,22,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  // metal frame
  const frame = 24;
  ctx.strokeStyle = 'rgba(12,14,13,0.8)'; ctx.lineWidth = frame; ctx.strokeRect(frame / 2, frame / 2, s - frame, s - frame);
  ctx.strokeStyle = 'rgba(130,136,124,0.22)'; ctx.lineWidth = 3; ctx.strokeRect(frame, frame, s - frame * 2, s - frame * 2);
  // corner plates
  for (const [x, y] of [[0, 0], [s - 76, 0], [0, s - 76], [s - 76, s - 76]]) {
    ctx.fillStyle = '#1b1e1c'; ctx.fillRect(x, y, 76, 76);
    ctx.strokeStyle = 'rgba(160,165,150,0.2)'; ctx.lineWidth = 2; ctx.strokeRect(x + 4, y + 4, 68, 68);
    for (const [rx, ry] of [[14, 14], [62, 14], [14, 62], [62, 62]]) {
      ctx.fillStyle = '#080909'; ctx.beginPath(); ctx.arc(x + rx, y + ry, 5, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(180,184,170,0.45)'; ctx.beginPath(); ctx.arc(x + rx - 1.3, y + ry - 1.3, 2.2, 0, 7); ctx.fill();
    }
  }
  // stencil text
  ctx.save();
  ctx.translate(58, 128);
  ctx.fillStyle = 'rgba(225,220,198,0.8)';
  ctx.font = '900 44px "Arial Narrow", Arial, sans-serif';
  ctx.fillText(label, 0, 0);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 18, 250, 6);
  ctx.fillStyle = 'rgba(220,216,196,0.66)';
  ctx.font = '700 22px "Arial Narrow", Arial, sans-serif';
  ctx.fillText(sub, 2, 52);
  ctx.fillText('МАССА 480 КГ', 2, 84);
  ctx.restore();
  // arrow up marks
  ctx.strokeStyle = 'rgba(220,214,190,0.55)'; ctx.lineWidth = 7; ctx.lineCap = 'square';
  for (let i = 0; i < 2; i++) {
    const ax = 328 + i * 56;
    ctx.beginPath(); ctx.moveTo(ax, 380); ctx.lineTo(ax, 320); ctx.moveTo(ax - 19, 340); ctx.lineTo(ax, 318); ctx.lineTo(ax + 19, 340); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(220,214,190,0.38)'; ctx.lineWidth = 2;
  ctx.strokeRect(300, 400, 138, 46);
  ctx.font = '700 21px "Courier New", monospace'; ctx.fillStyle = 'rgba(220,214,190,0.6)';
  ctx.fillText('SN 07-4419', 310, 430);
  // scratches
  for (let i = 0; i < 110; i++) {
    const x = rnd() * s, y = rnd() * s, len = 8 + rnd() * 70, a = rnd() * Math.PI;
    ctx.strokeStyle = rnd() > 0.5 ? `rgba(210,205,190,${0.05 + rnd() * 0.14})` : `rgba(8,9,8,${0.12 + rnd() * 0.2})`;
    ctx.lineWidth = 0.6 + rnd() * 1.5;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
  }
  const vg = ctx.createLinearGradient(0, 0, 0, s);
  vg.addColorStop(0, 'rgba(0,0,0,0.25)'); vg.addColorStop(0.25, 'rgba(0,0,0,0)'); vg.addColorStop(0.8, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, s, s);
  return canvasTexture(c, { srgb: true });
}

export function makeContainerTexture(color = '#31505a', seed = 1) {
  const w = 512, h = 512, c = makeCanvas(w, h), ctx = c.getContext('2d');
  const rnd = mulberry32(seed * 733 + 3);
  ctx.fillStyle = color; ctx.fillRect(0, 0, w, h);
  const ribs = 16;
  for (let i = 0; i < ribs; i++) {
    const x = (i + 0.5) * w / ribs;
    const grad = ctx.createLinearGradient(x - w / ribs / 2, 0, x + w / ribs / 2, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0.34)');
    grad.addColorStop(0.22, 'rgba(0,0,0,0.06)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.13)');
    grad.addColorStop(0.78, 'rgba(0,0,0,0.06)');
    grad.addColorStop(1, 'rgba(0,0,0,0.36)');
    ctx.fillStyle = grad; ctx.fillRect(x - w / ribs / 2, 0, w / ribs, h);
  }
  // horizontal rails
  for (const y of [0, h - 46, h * 0.5 - 10]) {
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(0, y, w, 16);
    ctx.fillStyle = 'rgba(255,255,255,0.07)'; ctx.fillRect(0, y + 16, w, 4);
  }
  // rust and grime
  for (let i = 0; i < 46; i++) {
    const x = rnd() * w, y = rnd() * h, r = 6 + rnd() * 46;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const rust = rnd() > 0.5;
    g.addColorStop(0, rust ? `rgba(112,63,30,${0.2 + rnd() * 0.3})` : `rgba(8,12,14,${0.16 + rnd() * 0.22})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 18; i++) {
    const x = rnd() * w, y = rnd() * h * 0.5, len = 40 + rnd() * 160;
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, `rgba(94,54,28,${0.16 + rnd() * 0.25})`); g.addColorStop(1, 'rgba(94,54,28,0)');
    ctx.fillStyle = g; ctx.fillRect(x, y, 2 + rnd() * 5, len);
  }
  // stenciled id
  ctx.save();
  ctx.translate(30, 112);
  ctx.fillStyle = 'rgba(230,225,205,0.6)';
  ctx.font = '900 46px "Arial Narrow", Arial, sans-serif';
  ctx.fillText('OBS-7', 0, 0);
  ctx.font = '700 22px "Arial Narrow", Arial, sans-serif';
  ctx.fillStyle = 'rgba(230,225,205,0.44)';
  ctx.fillText('ОПАСНЫЙ ГРУЗ', 2, 32);
  ctx.restore();
  ctx.save();
  ctx.translate(w - 22, h - 66);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = 'rgba(230,225,205,0.35)';
  ctx.font = '700 20px "Courier New", monospace';
  ctx.fillText('MAX GROSS 30 480 KG', 0, 0);
  ctx.restore();
  return canvasTexture(c, { srgb: true });
}

export function makeSignTexture(lines, opts = {}) {
  const {
    width = 512, height = 256, bg = '#121619', fg = '#f1efe4', accent = '#f4b51a',
    border = true, font = '900', align = 'left', sub = null, subColor = '#aeb6ba',
  } = opts;
  const c = makeCanvas(width, height), ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);
  // grunge
  const rnd = mulberry32(width + height + lines.join('').length * 17);
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = rnd() > 0.45 ? `rgba(255,255,255,${0.015 + rnd() * 0.035})` : `rgba(0,0,0,${0.03 + rnd() * 0.08})`;
    ctx.fillRect(rnd() * width, rnd() * height, 2 + rnd() * 28, 1 + rnd() * 5);
  }
  if (border) {
    ctx.strokeStyle = accent; ctx.lineWidth = Math.max(4, height * 0.025);
    ctx.strokeRect(ctx.lineWidth, ctx.lineWidth, width - ctx.lineWidth * 2, height - ctx.lineWidth * 2);
  }
  const rows = Array.isArray(lines) ? lines : [lines];
  const fs = opts.fontSize || Math.min(height * 0.36, (width - 50) / Math.max(...rows.map((l) => l.length)) * 1.6);
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  const totalH = rows.length * fs * 1.08 + (sub ? fs * 0.5 : 0);
  let y = height / 2 - totalH / 2 + fs * 0.56;
  const x = align === 'center' ? width / 2 : 28;
  for (let i = 0; i < rows.length; i++) {
    ctx.font = `${font} ${Math.round(fs * (i === 0 ? 1 : 0.74))}px "Arial Narrow", "Bahnschrift", Arial, sans-serif`;
    ctx.fillStyle = i === 0 ? fg : accent;
    ctx.fillText(rows[i], x, y);
    y += fs * (i === 0 ? 0.94 : 0.82);
  }
  if (sub) {
    ctx.font = `700 ${Math.round(fs * 0.34)}px "Arial Narrow", Arial, sans-serif`;
    ctx.fillStyle = subColor;
    ctx.fillText(sub, x, height - fs * 0.36);
  }
  return canvasTexture(c, { srgb: true });
}

export function makePaintStripeTexture(color = '#d6a51e', seed = 3) {
  const w = 512, h = 64, c = makeCanvas(w, h), ctx = c.getContext('2d');
  const rnd = mulberry32(seed * 131);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = color; ctx.fillRect(0, 8, w, h - 16);
  for (let i = 0; i < 220; i++) {
    ctx.clearRect(rnd() * w, 8 + rnd() * (h - 16), 1 + rnd() * 11, 1 + rnd() * 5);
  }
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = `rgba(20,18,14,${0.1 + rnd() * 0.25})`;
    ctx.fillRect(rnd() * w, 8 + rnd() * (h - 16), 1 + rnd() * 7, 1 + rnd() * 4);
  }
  const t = canvasTexture(c, { srgb: true });
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function makeFloorNumberTexture(text = 'B-07', color = 'rgba(220,186,70,0.72)') {
  const s = 512, c = makeCanvas(s, s), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = color;
  ctx.font = '900 260px "Arial Narrow", "Bahnschrift", Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, s / 2, s / 2 + 12);
  const rnd = mulberry32(7);
  for (let i = 0; i < 520; i++) {
    ctx.clearRect(rnd() * s, rnd() * s, 2 + rnd() * 14, 1 + rnd() * 7);
  }
  const t = canvasTexture(c, { srgb: true, repeat: false });
  return t;
}

/* ------------------------------------------------------------------ */
/*  FX textures                                                        */
/* ------------------------------------------------------------------ */

export function makeGlowTexture(size = 128, inner = 0.18, strength = 1) {
  const c = makeCanvas(size, size), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, `rgba(255,255,255,${strength})`);
  g.addColorStop(inner, `rgba(255,255,255,${0.85 * strength})`);
  g.addColorStop(0.45, `rgba(255,255,255,${0.25 * strength})`);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  return canvasTexture(c, { srgb: false, repeat: false });
}

export function makeMuzzleFlashTexture() {
  const s = 256, c = makeCanvas(s, s), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  ctx.translate(s / 2, s / 2);
  const rnd = mulberry32(4242);
  ctx.globalCompositeOperation = 'lighter';
  // soft core
  let g = ctx.createRadialGradient(0, 0, 0, 0, 0, 92);
  g.addColorStop(0, 'rgba(255,252,235,1)');
  g.addColorStop(0.2, 'rgba(255,214,130,0.95)');
  g.addColorStop(0.55, 'rgba(255,140,40,0.45)');
  g.addColorStop(1, 'rgba(255,90,10,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 96, 0, 7); ctx.fill();
  // star petals
  const spikes = 7;
  for (let i = 0; i < spikes; i++) {
    const a = (i / spikes) * Math.PI * 2 + rnd() * 0.5;
    const len = 70 + rnd() * 48, w = 15 + rnd() * 14;
    ctx.save(); ctx.rotate(a);
    const lg = ctx.createLinearGradient(0, 0, len, 0);
    lg.addColorStop(0, 'rgba(255,245,215,0.95)');
    lg.addColorStop(0.5, 'rgba(255,180,80,0.55)');
    lg.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = lg;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * 0.5, -w, len, 0); ctx.quadraticCurveTo(len * 0.5, w, 0, 0); ctx.fill();
    ctx.restore();
  }
  return canvasTexture(c, { srgb: true, repeat: false });
}

export function makeSmokeTexture() {
  const s = 128, c = makeCanvas(s, s), ctx = c.getContext('2d');
  const rnd = mulberry32(808);
  ctx.clearRect(0, 0, s, s);
  for (let i = 0; i < 16; i++) {
    const x = s / 2 + (rnd() - 0.5) * 48, y = s / 2 + (rnd() - 0.5) * 48, r = 14 + rnd() * 24;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.08)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  return canvasTexture(c, { srgb: false, repeat: false });
}

export function makeBulletHoleTexture() {
  const s = 128, c = makeCanvas(s, s), ctx = c.getContext('2d');
  const rnd = mulberry32(1717);
  ctx.clearRect(0, 0, s, s);
  const cx = s / 2, cy = s / 2;
  // chipped rim
  const rim = ctx.createRadialGradient(cx, cy, 2, cx, cy, 42);
  rim.addColorStop(0, 'rgba(5,5,5,1)');
  rim.addColorStop(0.25, 'rgba(10,9,8,0.98)');
  rim.addColorStop(0.38, 'rgba(96,88,78,0.8)');
  rim.addColorStop(0.62, 'rgba(40,36,32,0.55)');
  rim.addColorStop(1, 'rgba(20,18,16,0)');
  ctx.fillStyle = rim;
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2, r = 36 + rnd() * 20;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.closePath(); ctx.fill();
  // core hole
  ctx.fillStyle = '#030303'; ctx.beginPath(); ctx.arc(cx + 1, cy - 1, 11, 0, 7); ctx.fill();
  // radial cracks
  for (let i = 0; i < 10; i++) {
    const a = rnd() * Math.PI * 2, len = 22 + rnd() * 36;
    ctx.strokeStyle = `rgba(12,11,10,${0.45 + rnd() * 0.35})`;
    ctx.lineWidth = 1 + rnd() * 1.4;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 10, cy + Math.sin(a) * 10);
    ctx.lineTo(cx + Math.cos(a + 0.12) * len * 0.5, cy + Math.sin(a + 0.12) * len * 0.5);
    ctx.lineTo(cx + Math.cos(a - 0.05) * len, cy + Math.sin(a - 0.05) * len);
    ctx.stroke();
  }
  // dust halo
  const halo = ctx.createRadialGradient(cx, cy, 20, cx, cy, 62);
  halo.addColorStop(0, 'rgba(120,112,100,0.22)'); halo.addColorStop(1, 'rgba(120,112,100,0)');
  ctx.fillStyle = halo; ctx.fillRect(0, 0, s, s);
  return canvasTexture(c, { srgb: true, repeat: false });
}

export function makeLightConeTexture() {
  const w = 64, h = 256, c = makeCanvas(w, h), ctx = c.getContext('2d');
  // v=1 (top, apex) is bright; v=0 (bottom) fades to zero. Canvas y=0 is top of texture.
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.05)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0.8)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // horizontal feathering
  const hg = ctx.createLinearGradient(0, 0, w, 0);
  hg.addColorStop(0, 'rgba(0,0,0,0.9)'); hg.addColorStop(0.2, 'rgba(0,0,0,0.1)');
  hg.addColorStop(0.5, 'rgba(0,0,0,0)'); hg.addColorStop(0.8, 'rgba(0,0,0,0.1)'); hg.addColorStop(1, 'rgba(0,0,0,0.9)');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = hg; ctx.fillRect(0, 0, w, h);
  return canvasTexture(c, { srgb: false, repeat: false });
}

export function makeNoiseTexture(size = 256, seed = 1) {
  const c = makeCanvas(size, size), ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = Math.random() * 255;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvasTexture(c, { srgb: false, repeat: true });
}

export function makeScreenTexture(variant = 0) {
  const w = 512, h = 256, c = makeCanvas(w, h), ctx = c.getContext('2d');
  const rnd = mulberry32(variant * 57 + 3);
  const themes = [
    { bg: '#04100d', fg: '#55f2b0', accent: '#ffb545' },
    { bg: '#0c0705', fg: '#ff7a4a', accent: '#ffd36b' },
    { bg: '#050b14', fg: '#6fc6ff', accent: '#ff5a5a' },
  ];
  const th = themes[variant % themes.length];
  ctx.fillStyle = th.bg; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = th.fg; ctx.font = '700 22px "Courier New", monospace';
  const header = variant === 0 ? 'СИСТЕМА «ОБСИДИАН» // ЯДРО' : variant === 1 ? 'ВНИМАНИЕ: НАРУШЕНИЕ КОНТУРА' : 'СТАТУС ОБЪЕКТА // СЕКТОР B';
  ctx.fillStyle = variant === 1 ? th.accent : th.fg;
  ctx.fillText(header, 16, 30);
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(16, 40, w - 32, 2);
  ctx.font = '16px "Courier New", monospace';
  ctx.fillStyle = th.fg;
  const rows = variant === 1
    ? ['> ПРОТОКОЛ ИЗОЛЯЦИИ: АКТИВЕН', '> КОНТРОЛЬ ПЕРСОНАЛА: ПОТЕРЯН', '> ВРАТА 01-04: РАЗБЛОКИРОВАНЫ', '> УГРОЗА: КРИТИЧЕСКАЯ', '', '  [ АВАРИЙНОЕ ОПОВЕЩЕНИЕ ]']
    : variant === 0
      ? ['> ПИТАНИЕ ОСНОВНОЕ   98%', '> НАСОСЫ ОХЛАЖДЕНИЯ   OK', '> ДАТЧИКИ ДВИЖЕНИЯ    14', '> ШЛЮЗ B-07           ЗАКРЫТ', '', '  ЖУРНАЛ: 04:12:58']
      : ['> ГЕНЕРАТОР 2         СБОЙ', '> ДАВЛЕНИЕ В ШЛЮЗЕ   0.4', '> ОХРАНА: 0 ЕДИНИЦ', '> ОБНАРУЖЕНО ЦЕЛЕЙ:  ' + (3 + Math.floor(rnd() * 9)), '', '  ОЖИДАНИЕ КОМАНДЫ'];
  rows.forEach((r, i) => ctx.fillText(r, 18, 72 + i * 27));
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = rnd() > 0.6 ? th.accent : th.fg;
    const bw = 20 + rnd() * 70;
    ctx.globalAlpha = 0.7; ctx.fillRect(w - 120 - rnd() * 180, 70 + i * 24, bw, 9); ctx.globalAlpha = 1;
  }
  for (let y = 0; y < h; y += 4) {
    ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.fillRect(0, y, w, 1);
  }
  return canvasTexture(c, { srgb: true, repeat: false });
}
