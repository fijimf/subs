'use strict';
// Weather and light: the presets that decide what a contact looks like, and the
// textures generated from them (cloud panorama, sea-surface tiles, smoke, film
// grain, lens dirt). Everything is procedural; there are no image files.
(function (root) {
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const smooth = (a, b, x) => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const css = (c, a = 1) => `rgba(${Math.max(0, Math.min(255, c[0])) | 0},${Math.max(0, Math.min(255, c[1])) | 0},${Math.max(0, Math.min(255, c[2])) | 0},${a})`;

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- presets -----------------------------------------------------------
  // Colours are 0-255 RGB. `vis` is the distance in yards over which contrast
  // falls to about a third. `spot` scales how easily her lookouts see the scope.
  const PRESETS = {
    clear: {
      id: 'clear', name: 'Clear', blurb: 'Clear, scattered cloud, visibility unlimited, slight sea',
      sky: { zenith: [52, 98, 156], mid: [118, 160, 198], horizon: [188, 206, 214] },
      sun: { elev: 38, color: [255, 244, 222], glow: 0.22, glowDeg: 34, disc: 0.27, glit: 0.3, path: 22 },
      cloud: { cover: 0.4, soft: 0.07, alpha: 0.96, lit: [250, 250, 245], shade: [146, 158, 178], relief: 3.2, dark: 0.3, haze: 0.65, hazeElev: 3, periods: 20 },
      sea: { far: [112, 146, 168], near: [14, 48, 70], crest: [206, 226, 236], trough: [6, 26, 44], foam: 0.3, state: 0.45 },
      vis: 38000, light: { amb: [0.5, 0.56, 0.66], sun: [0.8, 0.76, 0.68] }, smoke: [58, 54, 52], spot: 1, weight: 26,
    },
    haze: {
      id: 'haze', name: 'Tropical haze', blurb: 'Heat haze, glassy calm, visibility five miles',
      sky: { zenith: [170, 188, 198], mid: [200, 208, 208], horizon: [216, 217, 210] },
      sun: { elev: 13, color: [255, 247, 228], glow: 0.6, glowDeg: 40, disc: 0, glit: 0.75, path: 9 },
      cloud: { cover: 0.24, soft: 0.16, alpha: 0.5, lit: [238, 238, 233], shade: [188, 195, 200], relief: 1.2, dark: 0.15, haze: 0.9, hazeElev: 6, periods: 16 },
      sea: { far: [198, 205, 200], near: [46, 80, 90], crest: [240, 241, 234], trough: [30, 58, 70], foam: 0, state: 0.16 },
      vis: 10000, light: { amb: [0.66, 0.68, 0.68], sun: [0.45, 0.42, 0.36] }, smoke: [84, 80, 76], spot: 1.1, weight: 18,
    },
    overcast: {
      id: 'overcast', name: 'Overcast', blurb: 'Solid overcast, grey sea with whitecaps, visibility eight miles',
      sky: { zenith: [108, 116, 124], mid: [138, 144, 148], horizon: [162, 166, 166] },
      sun: { elev: 30, color: [220, 222, 220], glow: 0, glowDeg: 30, disc: 0, glit: 0, path: 20 },
      cloud: { cover: 0.97, soft: 0.3, alpha: 1, lit: [178, 182, 184], shade: [92, 98, 108], relief: 1.6, dark: 0.4, haze: 0.7, hazeElev: 2.5, periods: 13 },
      sea: { far: [118, 128, 132], near: [22, 38, 46], crest: [192, 200, 202], trough: [10, 20, 26], foam: 0.65, state: 0.72 },
      vis: 16000, light: { amb: [0.6, 0.62, 0.64], sun: [0.1, 0.1, 0.1] }, smoke: [52, 50, 50], spot: 0.9, weight: 20,
    },
    dusk: {
      id: 'dusk', name: 'Low sun', blurb: 'Sun on the horizon, long light, visibility good',
      sky: { zenith: [46, 60, 106], mid: [150, 118, 124], horizon: [244, 160, 92], midAway: [84, 92, 138], horizonAway: [128, 120, 150], focus: 2.2 },
      sun: { elev: 2.4, color: [255, 172, 84], glow: 0.9, glowDeg: 26, disc: 0.27, glit: 1, path: 4.5 },
      cloud: { cover: 0.44, soft: 0.08, alpha: 0.95, lit: [255, 174, 108], litAway: [196, 150, 150], shade: [66, 58, 90], relief: -2.6, dark: 0.3, haze: 0.5, hazeElev: 2.5, periods: 18 },
      sea: { far: [176, 132, 112], near: [18, 26, 48], crest: [255, 198, 146], trough: [8, 12, 28], foam: 0.2, state: 0.4 },
      vis: 26000, light: { amb: [0.34, 0.33, 0.42], sun: [0.95, 0.56, 0.3] }, smoke: [46, 40, 46], spot: 0.7, weight: 16,
    },
    squall: {
      id: 'squall', name: 'Rain squall', blurb: 'Rain squalls, rough sea, visibility three miles',
      sky: { zenith: [58, 66, 76], mid: [82, 90, 98], horizon: [116, 124, 128] },
      sun: { elev: 30, color: [200, 205, 205], glow: 0, glowDeg: 30, disc: 0, glit: 0, path: 20 },
      cloud: { cover: 1, soft: 0.35, alpha: 1, lit: [122, 130, 136], shade: [46, 52, 62], relief: 1.9, dark: 0.5, haze: 0.8, hazeElev: 3, periods: 10 },
      sea: { far: [94, 106, 110], near: [14, 28, 34], crest: [178, 190, 192], trough: [6, 14, 18], foam: 0.95, state: 1 },
      vis: 6500, light: { amb: [0.44, 0.46, 0.5], sun: [0.04, 0.04, 0.04] }, smoke: [44, 44, 46], rain: 1, spot: 0.5, weight: 10,
    },
    night: {
      id: 'night', name: 'Moonlight', blurb: 'Night, bright moon, slight sea',
      sky: { zenith: [5, 9, 20], mid: [11, 18, 36], horizon: [26, 36, 58] },
      sun: { elev: 12, color: [214, 226, 255], glow: 0.3, glowDeg: 22, disc: 0.26, glit: 0.9, path: 6, moon: true },
      cloud: { cover: 0.36, soft: 0.1, alpha: 0.92, lit: [66, 80, 108], shade: [7, 11, 20], relief: 2.6, dark: 0.4, haze: 0.4, hazeElev: 3, periods: 18 },
      sea: { far: [30, 42, 64], near: [3, 7, 15], crest: [150, 170, 212], trough: [1, 3, 8], foam: 0.15, state: 0.4 },
      vis: 30000, light: { amb: [0.05, 0.06, 0.09], sun: [0.1, 0.12, 0.17] }, smoke: [10, 11, 15], stars: true, litReticle: true, spot: 0.35, weight: 10,
    },
  };

  // Seeded pick of the conditions for a contact: which preset, where the sun and
  // wind are. Uses its own stream so it never disturbs the scenario's dice.
  function roll(seed, forceId) {
    const r = rng((seed ^ 0x51f15e) >>> 0);
    const list = Object.values(PRESETS);
    let x = r() * list.reduce((a, p) => a + p.weight, 0);
    let preset = list[0];
    for (const p of list) { x -= p.weight; if (x <= 0) { preset = p; break; } }
    return { preset: PRESETS[forceId] || preset, sunBrg: r() * 360, windBrg: r() * 360, seed };
  }

  // Sky colour looking down a bearing at an elevation (degrees).
  function skyAt(p, sunBrg, brg, elev) {
    const s = p.sky;
    let hor = s.horizon;
    let mid = s.mid;
    if (s.horizonAway) {
      const g = Math.pow(0.5 + 0.5 * Math.cos(((brg - sunBrg) * Math.PI) / 180), s.focus || 2);
      hor = mix(s.horizonAway, s.horizon, g);
      mid = mix(s.midAway, s.mid, g);
    }
    if (elev <= 0) return hor;
    if (elev < 6) return mix(hor, mid, smooth(0, 6, elev));
    return mix(mid, s.zenith, smooth(6, 28, elev));
  }

  // ---- noise ---------------------------------------------------------------
  const N = 256;
  const LAT = new Float32Array(N * N);
  {
    const r = rng(90210);
    for (let i = 0; i < LAT.length; i++) LAT[i] = r();
  }
  // Value noise, periodic in x and y with integer periods.
  function vnoise(x, y, px, py, oct) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const x0 = ((xi % px) + px) % px;
    const y0 = ((yi % py) + py) % py;
    const x1 = (x0 + 1) % px;
    const y1 = (y0 + 1) % py;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const k = oct * 7919;
    const a = LAT[(y0 * 131 + x0 + k) & 65535];
    const b = LAT[(y0 * 131 + x1 + k) & 65535];
    const c = LAT[(y1 * 131 + x0 + k) & 65535];
    const d = LAT[(y1 * 131 + x1 + k) & 65535];
    return a + (b - a) * u + (c - a + (a - b + d - c) * u) * v;
  }
  function fbm(x, y, px, py, octaves) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * vnoise(x, y, px, py, o);
      norm += amp;
      amp *= 0.5;
      x *= 2; y *= 2; px *= 2; py *= 2;
    }
    return sum / norm;
  }

  const canvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };

  // ---- cloud panorama ------------------------------------------------------
  // 360° of sky from the horizon up to CLOUD_TOP degrees, x measured from the
  // sun's bearing so the lighting can vary round the compass.
  const CLOUD_TOP = 20;
  function buildClouds(p) {
    const W = 3072;
    const H = 240;
    const cv = canvas(W, H);
    const g = cv.getContext('2d');
    const img = g.createImageData(W, H);
    const d = img.data;
    const c = p.cloud;
    const PX = c.periods;
    const th = 0.5 + (0.5 - c.cover) * 0.5;
    const BIG = 1 << 20;
    for (let j = 0; j < H; j++) {
      const e = ((H - j - 0.5) / H) * CLOUD_TOP;
      // Log warp: clouds flatten into bands toward the horizon.
      const wy = Math.log(e + 2) * 2.4 + 3;
      const wy2 = Math.log(e + 2.45) * 2.4 + 3;
      const fade = smooth(0, 1.4, e);
      const hz = Math.exp(-e / c.hazeElev) * c.haze;
      for (let i = 0; i < W; i++) {
        const x = (i / W) * PX;
        let n = fbm(x, wy, PX, BIG, 5);
        const n2 = fbm(x, wy2, PX, BIG, 5);
        n = 0.5 + (n - 0.5) * 1.5;
        const a = smooth(th - c.soft, th + c.soft, n) * c.alpha * fade;
        const o = (j * W + i) * 4;
        if (a <= 0.003) { d[o + 3] = 0; continue; }
        const thick = clamp01((n - th) / 0.25);
        const b = clamp01(0.58 + (n - (0.5 + (n2 - 0.5) * 1.5)) * c.relief - thick * c.dark);
        const az = (i / W) * 360;
        const toward = Math.pow(0.5 + 0.5 * Math.cos((az * Math.PI) / 180), 2);
        const lit = c.litAway ? mix(c.litAway, c.lit, toward) : c.lit;
        let col = mix(c.shade, lit, b);
        col = mix(col, skyAt(p, 0, az, 0), hz);
        d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = a * 255;
      }
    }
    g.putImageData(img, 0, 0);
    return cv;
  }

  // ---- sea surface tiles -----------------------------------------------------
  // Tileable light-and-shade for the water: bright where a facet catches the sky,
  // dark where it faces down, clear in between. `foam` adds broken white.
  function buildSeaTile(p, px, py, strength, foam, salt) {
    const S = 256;
    const cv = canvas(S, S);
    const g = cv.getContext('2d');
    const img = g.createImageData(S, S);
    const d = img.data;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        let n = fbm((x / S) * px + salt, (y / S) * py + salt * 2, px, py, 4);
        n = 0.5 + (n - 0.5) * 1.7;
        const hi = smooth(0.55, 0.72, n);
        const lo = smooth(0.45, 0.28, n);
        let col = hi > lo ? p.sea.crest : p.sea.trough;
        let a = (hi > lo ? hi * 0.8 : lo) * strength;
        if (foam > 0) {
          const f = fbm((x / S) * px * 2 + 40, (y / S) * py + 17, px * 2, py, 4);
          const w = smooth(0.74 - foam * 0.1, 0.8 - foam * 0.1, 0.5 + (f - 0.5) * 1.7) * hi;
          if (w > 0) { col = mix(col, [248, 250, 250], w); a = Math.max(a, w * 0.9); }
        }
        const o = (y * S + x) * 4;
        d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = clamp01(a) * 255;
      }
    }
    g.putImageData(img, 0, 0);
    return cv;
  }

  // A soft round puff, for smoke and spray.
  function buildPuff(color) {
    const S = 64;
    const cv = canvas(S, S);
    const g = cv.getContext('2d');
    // A ragged clump of soft blobs rather than one clean disc.
    const r = rng(77);
    for (let i = 0; i < 9; i++) {
      const rad = i ? S * (0.16 + 0.14 * r()) : S * 0.36;
      const off = i ? (S / 2 - rad) * 0.85 * Math.sqrt(r()) : 0;
      const ang = r() * Math.PI * 2;
      const x = S / 2 + Math.cos(ang) * off;
      const y = S / 2 + Math.sin(ang) * off;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, css(color, i ? 0.5 : 0.75));
      gr.addColorStop(0.5, css(color, i ? 0.26 : 0.4));
      gr.addColorStop(1, css(color, 0));
      g.fillStyle = gr;
      g.fillRect(0, 0, S, S);
    }
    return cv;
  }

  const cache = {};
  function assets(p) {
    if (!cache[p.id]) {
      const k = 0.55 + p.sea.state * 0.5;
      cache[p.id] = {
        clouds: buildClouds(p),
        seaFine: buildSeaTile(p, 9, 20, 0.6 * k, 0, 0),
        seaMid: buildSeaTile(p, 7, 16, 0.62 * k, p.sea.foam, 11),
        seaCoarse: buildSeaTile(p, 5, 11, 0.55 * k, p.sea.foam * 0.8, 23),
        smoke: buildPuff(p.smoke),
        spray: buildPuff(mix([255, 255, 255], p.sea.crest, 0.35)),
        soot: buildPuff(mix(p.smoke, [0, 0, 0], 0.6)),
      };
    }
    return cache[p.id];
  }

  // Things that do not depend on the weather: film grain and the state of the glass.
  let shared = null;
  function common() {
    if (shared) return shared;
    const r = rng(1942);
    const grain = canvas(160, 160);
    {
      const g = grain.getContext('2d');
      const img = g.createImageData(160, 160);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = r();
        const c = v < 0.5 ? 0 : 255;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = c;
        img.data[i + 3] = Math.abs(v - 0.5) * 2 * 34;
      }
      g.putImageData(img, 0, 0);
    }
    const S = 640;
    const lens = canvas(S, S);
    {
      const g = lens.getContext('2d');
      // Coating: a faint warm-green cast, stronger toward the edge of the field.
      let gr = g.createRadialGradient(S / 2, S / 2, S * 0.1, S / 2, S / 2, S / 2);
      gr.addColorStop(0, 'rgba(246,244,226,0.05)');
      gr.addColorStop(1, 'rgba(120,132,96,0.13)');
      g.fillStyle = gr;
      g.fillRect(0, 0, S, S);
      // Smears and bloom on the head window.
      for (let i = 0; i < 9; i++) {
        const x = r() * S, y = r() * S, rad = 40 + r() * 150;
        gr = g.createRadialGradient(x, y, 0, x, y, rad);
        gr.addColorStop(0, `rgba(235,240,230,${0.02 + r() * 0.035})`);
        gr.addColorStop(1, 'rgba(235,240,230,0)');
        g.fillStyle = gr;
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
      // Dust in the eyepiece and a couple of hairline scratches.
      for (let i = 0; i < 26; i++) {
        g.fillStyle = `rgba(10,12,10,${0.08 + r() * 0.2})`;
        g.beginPath();
        g.arc(r() * S, r() * S, 0.5 + r() * 1.5, 0, Math.PI * 2);
        g.fill();
      }
      g.lineWidth = 0.7;
      for (let i = 0; i < 4; i++) {
        g.strokeStyle = `rgba(240,240,230,${0.04 + r() * 0.06})`;
        const x = r() * S, y = r() * S, a = r() * Math.PI;
        const len = 60 + r() * 160;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + 8, y + Math.sin(a) * len * 0.5 - 8, x + Math.cos(a) * len, y + Math.sin(a) * len);
        g.stroke();
      }
    }
    shared = { grain, lens, fire: buildPuff([255, 150, 50]) };
    return shared;
  }

  root.Weather = { PRESETS, CLOUD_TOP, roll, skyAt, assets, common, mix, css, smooth, clamp01, rng };
})(typeof globalThis !== 'undefined' ? globalThis : this);
