'use strict';
// The periscope view.
//
// The scene is built the way the eye would meet it from four feet above the
// water: sky and cloud, then the sea as real wave geometry (a stack of crest
// lines at fixed distances, each displaced by the same world-space swell, so
// near water looms and slides with proper parallax), the target lit by the sun
// and fading into the haze, and finally everything the glass adds: droplets,
// grain, dirt, the reticle and the bearing ring.
(function (root) {
  const { D2R, norm360, norm180, bearing, dist, clamp, vec, KT } = root.Sim;
  const W = root.Weather;
  const { mix, css, smooth, clamp01 } = W;

  const EYE = 1.2; // yards of scope above the mean surface
  const G = 10.72; // gravity, yards per second squared
  const TAU = Math.PI * 2;
  const hash = (i, k) => {
    const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  // Crest lines are drawn at these distances: 3 yards out to about 700.
  const LAYER0 = 3;
  const LAYER_K = 1.28;
  const LAYERS = 23;
  const LAYER_FAR = LAYER0 * Math.pow(LAYER_K, LAYERS - 1);
  // The swell: wavelength (yd), amplitude (yd, before sea state), heading off the wind (deg).
  const SWELL = [[70, 0.5, 8], [36, 0.3, -22], [16, 0.17, 30], [7.5, 0.1, -12], [3.4, 0.055, 55], [1.7, 0.03, -40], [0.85, 0.016, 70]];
  // Surface texture tiles: yards per texel, log-distance scale, drift speed, strength.
  const TILES = [
    { key: 'seaFine', ypt: 20 / 256, K: 60, drift: 1.2, base: 0.62 },
    { key: 'seaMid', ypt: 110 / 256, K: 38, drift: 2.4, base: 0.62 },
    { key: 'seaCoarse', ypt: 800 / 256, K: 24, drift: 4, base: 0.55 },
  ];

  class Periscope {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.brg = 0; // continuous (unwrapped) true bearing of the line of sight
      this.power = 1.5;
      this.stadOn = false;
      this.stadDeg = 0.3; // how far the stadimeter has lifted the second image
      this.rise = 0;
      this.wash = 0;
      this.dunked = false;
      this.drops = [];
      this.ys = new Float32Array(400);
      this.caps = new Uint8Array(400);
      this.resize();
      this.common = W.common();
      this.grainPat = this.ctx.createPattern(this.common.grain, 'repeat');
      this.setConditions(W.roll(1, 'clear'));
    }

    get bearing() { return norm360(this.brg); }
    set bearing(v) { this.brg = norm360(v); }
    get fov() { return this.power === 6 ? 8 : 32; }
    get ppd() { return (2 * this.R) / this.fov; } // pixels per degree

    resize() {
      const dpr = window.devicePixelRatio || 1;
      const size = Math.max(200, Math.round(this.canvas.clientWidth));
      this.canvas.width = this.canvas.height = Math.round(size * dpr);
      this.dpr = dpr;
      this.size = size;
      this.R = size / 2 - 6;
    }

    rotate(deg) { this.brg += deg; }
    togglePower() { this.power = this.power === 6 ? 1.5 : 6; }
    adjustStad(px) { this.stadDeg = clamp(this.stadDeg + px / this.ppd, 0, this.fov * 0.45); }

    // Range read off the stadimeter, for a given masthead height in feet.
    stadRange(mastFt) {
      if (this.stadDeg < 0.01) return null;
      return mastFt / 3 / Math.tan(this.stadDeg * D2R);
    }

    // c: { preset, sunBrg, windBrg, seed } from Weather.roll().
    setConditions(c) {
      const p = c.preset;
      const assets = W.assets(p);
      const comps = SWELL.map(([L, A, off], i) => {
        const k = TAU / L;
        const th = (c.windBrg + off) * D2R;
        return { L, k, A: A * p.sea.state, w: Math.sqrt(G * k), sx: Math.sin(th), cy: Math.cos(th), ph: hash(i, c.seed % 1000) * TAU };
      });
      const pats = {};
      for (const T of TILES) pats[T.key] = this.ctx.createPattern(assets[T.key], 'repeat');
      const night = p.light.amb[1] < 0.2;
      this.env = {
        p, assets, comps, pats,
        sunBrg: c.sunBrg,
        windBrg: c.windBrg,
        amp: comps.reduce((a, q) => a + q.A, 0) * 1.1,
        foam: night ? p.sea.crest : mix(p.sea.crest, [255, 255, 255], 0.6),
        ink: p.litReticle ? 'rgba(255,170,88,0.82)' : 'rgba(0,0,0,0.78)',
      };
    }

    // Height of the sea surface at a world point. Components too short to
    // resolve at the caller's sample spacing are faded out.
    eta(x, y, t, minL) {
      let e = 0;
      for (const c of this.env.comps) {
        let A = c.A;
        if (c.L < minL) {
          if (c.L < minL * 0.5) continue;
          A *= (c.L / minL - 0.5) * 2;
        }
        const s = 0.5 + 0.5 * Math.sin(c.k * (x * c.sx + y * c.cy) - c.w * t + c.ph);
        e += A * (2 * s * Math.sqrt(s) - 0.9); // sharpened crests, flattened troughs
      }
      return e;
    }

    splash(n, now, small) {
      for (let i = 0; i < n && this.drops.length < 60; i++) {
        const a = Math.random() * TAU;
        const r = Math.sqrt(Math.random()) * 0.92;
        const size = small ? 0.006 + Math.random() * 0.012 : 0.01 + Math.random() * Math.random() * 0.045;
        this.drops.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, r: size, born: now, life: 2.5 + Math.random() * 5, vy: size * (0.4 + Math.random()) });
      }
    }

    draw(w, now, dt) {
      const ctx = this.ctx;
      const S = this.size;
      const cx = S / 2;
      const cy = S / 2;
      const R = this.R;
      const M = R * 1.1; // the scene is drawn a little oversize so it can roll
      const env = this.env;
      const p = env.p;
      const o = w.own;
      const st = p.sea.state;

      const wasUp = this.rise >= 1;
      this.rise = clamp(this.rise + (w.scopeUp ? dt : -dt) / 0.9, 0, 1);
      const up = this.rise >= 1;
      if (up && !wasUp) this.splash(13, now);

      // The water at the scope rises and falls, and the boat never holds depth exactly.
      const hunt = (Math.sin(now * 0.21 + 1.3) + Math.sin(now * 0.134)) * 0.5;
      const h = EYE - this.eta(o.x, o.y, now, 0) + hunt * 0.3 * st;
      this.h = Math.max(0.05, h);
      if (up && h < 0.1) {
        if (!this.dunked) this.splash(10, now);
        this.dunked = true;
        this.wash = Math.min(1, this.wash + dt * 7);
      } else {
        this.dunked = false;
        this.wash = Math.max(0, this.wash - dt * 1.6);
      }
      if (up && p.rain && Math.random() < dt * 5) this.splash(1, now, true);

      const roll = (Math.sin(now * 0.52) + Math.sin(now * 0.31 + 2)) * 0.5 * 0.015 * (0.25 + st);
      const vib = Math.max(0, o.speed - 3.5) * 0.3; // the scope shakes when the boat is driven hard
      const jx = Math.sin(now * 47) * Math.sin(now * 29.3) * vib;
      const jy = Math.sin(now * 53.1) * Math.sin(now * 37.7) * vib;

      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#07090a';
      ctx.fillRect(0, 0, S, S);

      if (this.rise > 0) {
        ctx.save();
        ctx.translate(cx + jx, cy + jy);
        ctx.rotate(roll);
        ctx.translate(-cx, -cy);
        this.scene(w, now, cx, cy, R, M);
        ctx.restore();
      }

      if (this.rise < 1) this.submerged(now, cx, cy, R);
      if (this.wash > 0) {
        // A sea slaps over the head window.
        const g = ctx.createLinearGradient(0, cy - R, 0, cy + R);
        g.addColorStop(0, css(mix(p.sea.near, p.sea.crest, 0.5), 0.75 * this.wash));
        g.addColorStop(1, css(p.sea.near, 0.97 * this.wash));
        ctx.fillStyle = g;
        ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      }
      this.droplets(now, dt, cx, cy, R);
      if (this.rise > 0) this.reticle(cx, cy, R);

      // The glass itself: coating, smears, dust, grain.
      ctx.drawImage(this.common.lens, cx - R, cy - R, 2 * R, 2 * R);
      ctx.save();
      ctx.translate((Math.random() * 160) | 0, (Math.random() * 160) | 0);
      ctx.globalAlpha = p.litReticle ? 0.8 : 0.42;
      ctx.fillStyle = this.grainPat;
      ctx.fillRect(cx - R - 160, cy - R - 160, 2 * R + 160, 2 * R + 160);
      ctx.restore();

      const v = ctx.createRadialGradient(cx, cy, R * 0.78, cx, cy, R);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(0.7, 'rgba(0,0,0,0.38)');
      v.addColorStop(1, 'rgba(0,0,0,0.96)');
      ctx.fillStyle = v;
      ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);

      ctx.fillStyle = '#07090a';
      ctx.beginPath();
      ctx.rect(0, 0, S, S);
      ctx.arc(cx, cy, R, 0, TAU, true);
      ctx.fill('evenodd');
      ctx.strokeStyle = '#2a2f31';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, R + 1.5, 0, TAU);
      ctx.stroke();
    }

    scene(w, now, cx, cy, R, M) {
      const ctx = this.ctx;
      const env = this.env;
      const p = env.p;
      const ppd = this.ppd;
      const brg = this.brg;
      const hy = cy;
      const o = w.own;
      const horizon = W.skyAt(p, env.sunBrg, brg, 0);

      this.sky(now, cx, hy, M, horizon);

      // Flat sea out to the horizon; the crest lines are laid over it.
      const farC = mix(p.sea.far, horizon, 0.35);
      const thick = clamp01(7000 / p.vis);
      let g = ctx.createLinearGradient(0, hy, 0, cy + M);
      g.addColorStop(0, css(mix(farC, horizon, 0.3 + 0.6 * thick)));
      g.addColorStop(0.07, css(farC));
      g.addColorStop(1, css(p.sea.near));
      ctx.fillStyle = g;
      ctx.fillRect(cx - M, hy, 2 * M, cy + M - hy);

      // Haze lying on the horizon: thin on a clear day, a wall in mist.
      const up = ppd * (0.12 + 1.3 * thick);
      const down = ppd * (0.06 + 0.45 * thick);
      g = ctx.createLinearGradient(0, hy - up, 0, hy + down);
      g.addColorStop(0, css(horizon, 0));
      g.addColorStop(up / (up + down), css(horizon, 0.25 + 0.7 * thick));
      g.addColorStop(1, css(horizon, 0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - M, hy - up, 2 * M, up + down);

      // Where is she on the glass?
      const t = w.target;
      let ship = null;
      if (t.state !== 'sunk') {
        const B = bearing(o, t);
        const rng = Math.max(50, dist(o, t));
        const s = ppd / D2R / rng; // pixels per yard at her range
        const sx = cx + norm180(B - brg) * ppd;
        if (Math.abs(sx - cx) < M + (t.cls.length + 350) * s) {
          ship = { B, rng, s, sx, wy: hy + (Math.atan(EYE / rng) / D2R) * ppd, aob: norm180(B + 180 - t.course) };
        }
      }

      let placed = !ship;
      for (let i = LAYERS - 1; i >= 0; i--) {
        const d = LAYER0 * Math.pow(LAYER_K, i);
        if (!placed && d < ship.rng) { this.ship(w, ship, now); placed = true; }
        this.crest(d, o, now, cx, cy, hy, M, farC, i);
      }
      if (!placed) this.ship(w, ship, now);

      if (ship && ship.reflect) ship.reflect();
      this.surface(now, cx, cy, hy, M);

      // The far water dissolves into the same haze as the sky above it.
      g = ctx.createLinearGradient(0, hy, 0, hy + down);
      g.addColorStop(0, css(horizon, 0.2 + 0.7 * thick));
      g.addColorStop(1, css(horizon, 0));
      ctx.fillStyle = g;
      ctx.fillRect(cx - M, hy, 2 * M, down);

      this.glitter(now, cx, hy, M);

      if (p.rain) {
        const f = Math.floor(now * 30);
        ctx.strokeStyle = 'rgba(205,214,218,0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < 130; i++) {
          const x = cx + (hash(i, f) - 0.5) * 2 * M;
          const y = cy + (hash(i + 300, f) - 0.5) * 2 * M;
          const len = 8 + 22 * hash(i + 600, f);
          ctx.moveTo(x, y);
          ctx.lineTo(x + len * 0.22, y + len);
        }
        ctx.stroke();
      }
    }

    sky(now, cx, hy, M, horizon) {
      const ctx = this.ctx;
      const env = this.env;
      const p = env.p;
      const ppd = this.ppd;
      const brg = this.brg;
      const topElev = M / ppd;

      let g = ctx.createLinearGradient(0, hy - M, 0, hy);
      for (const f of [0, 0.35, 0.65, 0.85, 1]) g.addColorStop(f, css(W.skyAt(p, env.sunBrg, brg, (1 - f) * topElev)));
      ctx.fillStyle = g;
      ctx.fillRect(cx - M, hy - M, 2 * M, M + 1);

      if (p.stars) {
        ctx.fillStyle = '#e8ecff';
        for (let i = 0; i < 900; i++) {
          const x = cx + norm180(hash(i, 11) * 360 - brg) * ppd;
          if (Math.abs(x - cx) > M) continue;
          const el = Math.pow(hash(i, 12), 1.3) * 24;
          if (el > topElev) continue;
          const mag = hash(i, 13);
          ctx.globalAlpha = (0.2 + 0.8 * mag * mag) * (0.72 + 0.28 * Math.sin(now * 3 + i)) * smooth(0, 3, el);
          const sz = mag > 0.92 ? 1.7 : 1;
          ctx.fillRect(x, hy - el * ppd, sz, sz);
        }
        ctx.globalAlpha = 1;
      }

      const sun = p.sun;
      const dAz = norm180(env.sunBrg - brg);
      const sx = cx + dAz * ppd;
      const sy = hy - sun.elev * ppd;
      const seen = Math.abs(dAz) < this.fov * 0.6 + 3 && sun.elev < topElev + 3;
      if (sun.disc && seen) {
        const r = sun.disc * ppd;
        if (sun.moon) {
          ctx.fillStyle = 'rgb(226,231,242)';
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, TAU);
          ctx.fill();
          ctx.fillStyle = 'rgba(150,160,185,0.45)';
          for (const [mx, my, mr] of [[-0.3, -0.25, 0.3], [0.25, 0.1, 0.24], [-0.1, 0.4, 0.2], [0.35, -0.4, 0.14]]) {
            ctx.beginPath();
            ctx.arc(sx + mx * r, sy + my * r, mr * r, 0, TAU);
            ctx.fill();
          }
        } else {
          g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 1.5);
          g.addColorStop(0, 'rgb(255,255,250)');
          g.addColorStop(0.6, css(mix(sun.color, [255, 255, 255], 0.5)));
          g.addColorStop(1, css(sun.color, 0));
          ctx.fillStyle = g;
          ctx.fillRect(sx - r * 1.5, sy - r * 1.5, r * 3, r * 3);
        }
      }

      // Cloud: a slice of the panorama, which is laid out from the sun's bearing.
      const cl = env.assets.clouds;
      const b0 = brg - M / ppd - env.sunBrg + now * 0.015;
      const sx0 = ((((b0 % 360) + 360) % 360) / 360) * cl.width;
      const sw = ((2 * M) / ppd / 360) * cl.width;
      const eTop = Math.min(W.CLOUD_TOP, topElev);
      const sy0 = cl.height * (1 - eTop / W.CLOUD_TOP);
      const sh = cl.height - sy0;
      const dy = hy - eTop * ppd;
      const dh = eTop * ppd;
      const first = Math.min(sw, cl.width - sx0);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(cl, sx0, sy0, first, sh, cx - M, dy, (2 * M * first) / sw, dh);
      if (first < sw) ctx.drawImage(cl, 0, sy0, sw - first, sh, cx - M + (2 * M * first) / sw, dy, (2 * M * (sw - first)) / sw, dh);

      if (sun.disc && seen && !sun.moon && sun.elev < 8) {
        // A low sun burns through whatever cloud lies in front of it.
        const r = sun.disc * ppd;
        ctx.globalAlpha = 0.6;
        ctx.fillStyle = css(mix(sun.color, [255, 250, 235], 0.55));
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      if (sun.glow > 0 && Math.abs(dAz) < 80) {
        // The sun's glare, in front of everything in the sky.
        const r = sun.glowDeg * ppd;
        ctx.globalCompositeOperation = 'screen';
        g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
        g.addColorStop(0, css(sun.color, 0.75 * sun.glow));
        g.addColorStop(0.25, css(sun.color, 0.3 * sun.glow));
        g.addColorStop(1, css(sun.color, 0));
        ctx.fillStyle = g;
        ctx.fillRect(cx - M, hy - M, 2 * M, M + 1);
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    // One line of wave crests at distance d, filled down to the bottom of the lens.
    crest(d, o, now, cx, cy, hy, M, farC, i) {
      const ctx = this.ctx;
      const env = this.env;
      const p = env.p;
      const ppd = this.ppd;
      const C = ppd / D2R / d; // pixels per yard at this distance
      const yMean = hy + C * this.h;
      const amp = Math.max(1.5, C * env.amp);
      if (yMean - amp > cy + M) return; // wholly below the lens

      const dx = 7;
      const n = Math.min(this.ys.length, Math.ceil((2 * M) / dx) + 1);
      const minL = (3 * dx) / C;
      const ys = this.ys;
      const caps = this.caps;
      const foam = p.sea.foam;
      const capAt = env.amp * (0.6 - 0.28 * foam);
      for (let j = 0; j < n; j++) {
        const beta = (this.brg + (j * dx - M) / ppd) * D2R;
        const wx = o.x + d * Math.sin(beta);
        const wy = o.y + d * Math.cos(beta);
        const e = this.eta(wx, wy, now, minL);
        ys[j] = hy + C * (this.h - e);
        caps[j] = foam > 0.05 && e > capAt && Math.sin(wx * 0.31 + Math.sin(wy * 0.17 + now * 0.25) * 2.2) + 0.5 * hash(Math.floor(wx * 0.4), Math.floor(wy * 0.4)) > 1.3 - foam * 1.1 ? 1 : 0;
      }

      // Colour runs from deep water at the bottom of the lens to reflected sky far off.
      const dNear = Math.max(LAYER0, (ppd / D2R) * EYE / M);
      const td = clamp01(Math.log(d / dNear) / Math.log(LAYER_FAR / dNear));
      const base = mix(p.sea.near, farC, Math.pow(td, 1.25));
      const g = ctx.createLinearGradient(0, yMean - amp, 0, yMean + amp * 1.6);
      g.addColorStop(0, css(mix(base, p.sea.crest, 0.14 + 0.1 * td)));
      g.addColorStop(0.45, css(base));
      g.addColorStop(1, css(mix(base, p.sea.trough, 0.5 * (1 - td * 0.6))));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx - M, ys[0]);
      for (let j = 1; j < n; j++) ctx.lineTo(cx - M + j * dx, ys[j]);
      ctx.lineTo(cx - M + (n - 1) * dx, cy + M);
      ctx.lineTo(cx - M, cy + M);
      ctx.closePath();
      ctx.fill();

      // Sky caught along the crest.
      ctx.strokeStyle = css(p.sea.crest, 0.1 + 0.22 * td);
      ctx.lineWidth = 1 + (1 - td) * 2.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - M, ys[0]);
      for (let j = 1; j < n; j++) ctx.lineTo(cx - M + j * dx, ys[j]);
      ctx.stroke();

      if (foam > 0.05) {
        // Breaking crests: a ragged lens of foam lying just behind each crest line.
        const thick = clamp(C * 0.1, 1.2, 6);
        ctx.fillStyle = css(env.foam, 0.6 + 0.25 * (1 - td));
        ctx.beginPath();
        for (let j = 0; j < n; j++) {
          if (!caps[j]) continue;
          let e = j;
          while (e + 1 < n && caps[e + 1]) e++;
          const x0 = cx - M + j * dx - dx * 0.5;
          const len = e - j + 1;
          ctx.moveTo(x0, ys[j]);
          for (let q = j; q <= e; q++) ctx.lineTo(cx - M + q * dx, ys[q] - 0.5);
          ctx.lineTo(x0 + len * dx, ys[e]);
          for (let q = e; q >= j; q--) {
            const u = (q - j + 0.5) / len;
            ctx.lineTo(cx - M + q * dx, ys[q] + thick * Math.sin(Math.PI * u) * (0.5 + 0.9 * hash(q, i)) + 0.6);
          }
          ctx.closePath();
          j = e;
        }
        ctx.fill();
      }
    }

    // Fine light and shade on the water: tiled textures mapped onto the sea
    // plane a band at a time (true perspective across, log distance up).
    surface(now, cx, cy, hy, M) {
      const ctx = this.ctx;
      const env = this.env;
      const ppd = this.ppd;
      const Cc = (ppd / D2R) * this.h; // pixels below the horizon = Cc / distance
      const brgRad = this.brg * D2R;
      const lat = Math.sin((env.windBrg - this.brg) * D2R);
      let y = hy + 1;
      while (y < cy + M) {
        const off = y - hy;
        const bh = off < 50 ? 1 : off < 130 ? 2 : 3;
        const ym = off + bh / 2;
        const d = Cc / ym;
        const pxy = ym / this.h; // pixels per yard
        for (const T of TILES) {
          const a = pxy * T.ypt;
          const tw = 256 * a;
          const al = T.base * smooth(14, 55, tw) * (1 - smooth(2600, 7000, tw));
          if (al < 0.03) continue;
          const u0 = ((brgRad * d + now * T.drift * lat) / T.ypt) % 256;
          const v0 = (T.K * Math.log(d)) % 256;
          const dd = -ym / T.K;
          const pat = env.pats[T.key];
          pat.setTransform({ a, b: 0, c: 0, d: dd, e: cx - a * u0, f: hy + ym - dd * v0 });
          ctx.globalAlpha = al;
          ctx.fillStyle = pat;
          ctx.fillRect(cx - M, y, 2 * M, bh);
        }
        y += bh;
      }
      ctx.globalAlpha = 1;
    }

    // The sun's (or moon's) track on the water.
    glitter(now, cx, hy, M) {
      const ctx = this.ctx;
      const env = this.env;
      const sun = env.p.sun;
      if (!sun.glit) return;
      const ppd = this.ppd;
      const dAz = norm180(env.sunBrg - this.brg);
      if (Math.abs(dAz) > this.fov * 0.5 + sun.path * 2.5) return;
      const sx = cx + dAz * ppd;
      ctx.globalCompositeOperation = 'screen';
      ctx.save();
      ctx.translate(sx, hy);
      ctx.scale(1, 2.4);
      const r = sun.path * ppd * 1.3;
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, css(sun.color, 0.42 * sun.glit));
      g.addColorStop(1, css(sun.color, 0));
      ctx.fillStyle = g;
      ctx.fillRect(-r, 0, 2 * r, r);
      ctx.restore();
      ctx.lineCap = 'round';
      const stt = env.p.sea.state;
      const zoom = Math.sqrt(ppd / 17); // 1 at low power, 2 at high
      for (let i = 0; i < 640; i++) {
        const f = hash(i, 1);
        const spread = sun.path * (0.22 + 0.8 * f) * (0.7 + stt);
        const u = (hash(i, 2) + hash(i, 3) + hash(i, 7) - 1.5) / 1.5; // peaked toward the middle of the track
        if (hash(i, Math.floor(now * (5 + 5 * hash(i, 4)))) < 0.45) continue;
        const x = sx + u * spread * ppd;
        if (Math.abs(x - cx) > M) continue;
        const y = hy + 1 + Math.pow(f, 2.2) * M;
        const len = (1 + f * 7 * (0.3 + hash(i, 5))) * zoom;
        ctx.strokeStyle = css(sun.color, sun.glit * (1 - u * u) * (0.3 + 0.6 * hash(i, 6)));
        ctx.lineWidth = 0.7 + f * 0.9 * zoom;
        ctx.beginPath();
        ctx.moveTo(x - len / 2, y);
        ctx.lineTo(x + len / 2, y);
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
      ctx.globalCompositeOperation = 'source-over';
    }

    ship(w, sh, now) {
      const ctx = this.ctx;
      const env = this.env;
      const p = env.p;
      const t = w.target;
      const { B, rng, s, sx, wy, aob } = sh;
      const ppd = this.ppd;
      const haze = Math.min(0.94, 1 - Math.exp(-rng / p.vis));
      const hazeColor = W.skyAt(p, env.sunBrg, B, 0.3);
      const rel = (env.sunBrg - t.course) * D2R;
      const k = Math.cos(p.sun.elev * D2R);
      const light = { amb: p.light.amb, sun: p.light.sun, dir: [Math.cos(rel) * k, Math.sin(rel) * k] };
      const steaming = t.state === 'steaming';
      const opts = { haze, hazeColor, sink: t.sink, light, detail: true, speed: steaming ? t.speed : 0, t: now };

      // Smoke drifts with the wind while she steams out from under it.
      const wind = vec(env.windBrg, 3 + 5 * p.sea.state);
      const own = vec(t.course, t.speed * KT);
      const hd = vec(t.course);
      const rx = wind.x - own.x;
      const ry = wind.y - own.y;
      const drift = [rx * hd.x + ry * hd.y, rx * hd.y - ry * hd.x];
      const sinkY = t.sink * s * t.cls.height;

      if (p.sea.state < 0.3 && !t.sink) {
        // Glassy water gives her a reflection; scene() lays it over the sea afterwards.
        sh.reflect = () => {
          ctx.save();
          ctx.beginPath();
          ctx.rect(sx - 4000, wy, 8000, 4000);
          ctx.clip();
          ctx.translate(0, wy);
          ctx.scale(1, -0.45);
          ctx.translate(0, -wy);
          ctx.globalAlpha = 0.34 * (1 - haze);
          root.Ships.draw(ctx, t.cls, aob, sx, wy, s, { haze, hazeColor, light });
          ctx.restore();
        };
      }
      if (t.sink < 0.6) {
        root.Ships.smoke(ctx, env.assets.smoke, t.cls, aob, sx, wy + sinkY, s, drift, { t: now, alpha: 0.55 * (1 - haze * 0.85) * (steaming ? 1 : 0.5) });
      }
      root.Ships.draw(ctx, t.cls, aob, sx, wy, s, opts);
      this.damage(t, aob, sx, wy, s, w.t, now, drift, haze);
      if (this.stadOn) {
        ctx.globalAlpha = 0.6;
        root.Ships.draw(ctx, t.cls, aob, sx, wy - this.stadDeg * ppd, s, opts);
        ctx.globalAlpha = 1;
      }
    }

    damage(t, aob, sx, wy, s, simT, now, drift, haze) {
      if (!t.hits.length) return;
      const ctx = this.ctx;
      const env = this.env;
      const sn = Math.sin(aob * D2R);
      const cs = Math.cos(aob * D2R);
      const sinkY = t.sink * s * t.cls.height;
      t.hits.forEach((h, i) => {
        const b = h.side * (t.cls.beam / 2);
        const x = sx + s * (h.a * sn - b * cs);
        const age = simT - h.t;
        if (t.sink < 0.85) {
          // Fire at the hole, and oil smoke standing over her.
          const flick = 0.7 + 0.3 * Math.sin(now * 23 + i * 5) * Math.sin(now * 13.7);
          const fs = s * 15 * flick;
          const lick = 0.7 + 0.3 * Math.sin(now * 17 + i * 3) * Math.sin(now * 9.1);
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha = (1 - haze) * 0.9;
          ctx.drawImage(this.common.fire, x - fs / 2, wy + sinkY - s * 4 - fs / 2, fs, fs);
          ctx.drawImage(this.common.fire, x - fs * 0.3, wy + sinkY - s * 5 - fs * (0.4 + 0.7 * lick), fs * 0.6, fs * (0.5 + 0.7 * lick));
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1;
          root.Ships.plume(ctx, env.assets.soot, aob, sx, wy + sinkY, s, [h.a, b, 5], drift, { t: now, alpha: 0.75 * (1 - haze * 0.7), n: 70, life: 46, size: 3.2, grow: 0.85, rise: 2.8, key: 40 + i });
        }
        if (age < 7) {
          // The column of water thrown up by the hit.
          const up = Math.sin((Math.PI * age) / 7);
          const hgt = s * 58 * Math.sqrt(up);
          const wid = s * (5 + 7 * (age / 7));
          ctx.globalAlpha = (1 - haze * 0.6) * (age < 0.25 ? 1 : 0.92);
          ctx.drawImage(env.assets.spray, x - wid * 1.6, wy - hgt * 1.05, wid * 3.2, hgt * 1.25);
          ctx.drawImage(env.assets.spray, x - wid * 2.4, wy - hgt * 0.35, wid * 4.8, hgt * 0.5);
          if (age < 0.3) {
            ctx.globalCompositeOperation = 'screen';
            const fs = s * 60;
            ctx.drawImage(this.common.fire, x - fs / 2, wy - fs / 2, fs, fs);
            ctx.globalCompositeOperation = 'source-over';
          }
          ctx.globalAlpha = 1;
        }
      });
    }

    // Water on the glass. Each bead shows the scene upside down, as a lens does.
    droplets(now, dt, cx, cy, R) {
      if (!this.drops.length) return;
      const ctx = this.ctx;
      const p = this.env.p;
      const skyC = css(W.skyAt(p, this.env.sunBrg, this.brg, 2));
      const seaC = css(mix(p.sea.near, p.sea.far, 0.3));
      this.drops = this.drops.filter((d) => now - d.born < d.life);
      for (const d of this.drops) {
        const age = now - d.born;
        d.y += d.vy * dt;
        const a = Math.min(1, (d.life - age) / 1.2) * Math.min(1, age / 0.12);
        const x = cx + d.x * R;
        const y = cy + d.y * R;
        const r = d.r * R;
        const g = ctx.createLinearGradient(0, y - r, 0, y + r);
        g.addColorStop(0, seaC);
        g.addColorStop(0.55, seaC);
        g.addColorStop(0.62, skyC);
        g.addColorStop(1, skyC);
        ctx.globalAlpha = a * 0.4;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 1.12, 0, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = a * 0.7;
        ctx.lineWidth = Math.max(0.7, r * 0.1);
        ctx.strokeStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 1.12, 0, 0.1 * Math.PI, 0.9 * Math.PI);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        ctx.beginPath();
        ctx.ellipse(x, y, r * 0.72, r * 0.8, 0, 1.15 * Math.PI, 1.6 * Math.PI);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Below the surface, and the moment of breaking it.
    submerged(now, cx, cy, R) {
      const ctx = this.ctx;
      const p = this.env.p;
      const top = cy - R + 2 * R * this.rise;
      const lightUp = p.light.amb[1] + p.light.sun[1] * 0.5;
      const shallow = mix([4, 14, 16], mix(p.sea.near, [60, 130, 125], 0.5), clamp01(lightUp));
      const g = ctx.createLinearGradient(0, top, 0, cy + R);
      g.addColorStop(0, css(shallow));
      g.addColorStop(1, css(mix(shallow, [2, 8, 10], 0.85)));
      ctx.fillStyle = g;
      ctx.fillRect(cx - R, top - 2, 2 * R, cy + R - top + 2);
      // Motes drifting past the window.
      ctx.fillStyle = 'rgba(210,235,225,0.2)';
      for (let i = 0; i < 40; i++) {
        const x = cx + (((hash(i, 21) + now * 0.012 * (0.4 + hash(i, 22))) % 1) - 0.5) * 2 * R;
        const y = cy + (((hash(i, 23) + now * 0.03 * (0.3 + hash(i, 24))) % 1) - 0.5) * 2 * R;
        if (y < top) continue;
        ctx.fillRect(x, y, 1 + hash(i, 25) * 1.5, 1 + hash(i, 26) * 1.5);
      }
      if (this.rise > 0) {
        // The surface itself, streaming down the glass.
        ctx.fillStyle = css(mix(p.sea.crest, [255, 255, 255], 0.5), 0.7);
        ctx.beginPath();
        ctx.moveTo(cx - R, top + 3);
        for (let x = -R; x <= R; x += 8) ctx.lineTo(cx + x, top - 3 - 4 * Math.sin(x * 0.07 + now * 9) - 3 * Math.sin(x * 0.19 - now * 6));
        ctx.lineTo(cx + R, top + 3);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(190,220,210,0.4)';
        ctx.font = '600 13px ui-monospace, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('SCOPE DOWN', cx, cy + 4);
      }
    }

    reticle(cx, cy, R) {
      const ctx = this.ctx;
      const ppd = this.ppd;
      const ink = this.env.ink;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - R, cy + 0.5);
      ctx.lineTo(cx + R, cy + 0.5);
      ctx.moveTo(cx + 0.5, cy - R * 0.78);
      ctx.lineTo(cx + 0.5, cy + R);
      // Telemeter ticks are etched on the glass: 1° apart at 1.5x, 1/4° at 6x.
      const d = R / 16;
      for (let i = -15; i <= 15; i++) {
        if (i === 0) continue;
        const l = i % 4 === 0 ? 7 : 3.5;
        ctx.moveTo(cx + i * d, cy - l);
        ctx.lineTo(cx + i * d, cy + l);
        if (i > -13) {
          ctx.moveTo(cx - l, cy + i * d);
          ctx.lineTo(cx + l, cy + i * d);
        }
      }
      ctx.stroke();

      // Bearing ring across the top of the field.
      const y = cy - R * 0.8;
      const fine = this.power === 6;
      const tick = fine ? 0.5 : 1;
      const labelEvery = fine ? 1 : 5;
      const half = this.fov * 0.3;
      ctx.font = '600 11px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = ink;
      ctx.beginPath();
      const first = Math.ceil((this.brg - half) / tick);
      const last = Math.floor((this.brg + half) / tick);
      for (let k = first; k <= last; k++) {
        const deg = k * tick;
        const x = cx + (deg - this.brg) * ppd;
        const major = Math.abs(deg / labelEvery - Math.round(deg / labelEvery)) < 1e-6;
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + (major ? 9 : 5));
        if (major) ctx.fillText(String(Math.round(norm360(deg)) % 360).padStart(3, '0'), x, y - 4);
      }
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, y + 11);
      ctx.lineTo(cx - 4, y + 18);
      ctx.lineTo(cx + 4, y + 18);
      ctx.closePath();
      ctx.fill();
    }
  }

  root.Periscope = Periscope;
})(typeof globalThis !== 'undefined' ? globalThis : this);
