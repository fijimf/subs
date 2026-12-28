'use strict';
// The periscope view: sea, sky, the target in correct angular size and aspect,
// a telemeter reticle, a bearing ring, and a split-image stadimeter.
(function (root) {
  const { D2R, norm360, norm180, bearing, dist, clamp } = root.Sim;
  const EYE_HEIGHT = 1.5; // yards of scope above the surface

  const hash = (i, k) => {
    const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  const CLOUDS = [];
  for (let i = 0; i < 16; i++) {
    CLOUDS.push({ brg: hash(1, i) * 360, elev: 1.2 + hash(2, i) * 9, w: 5 + hash(3, i) * 10, h: 0.5 + hash(4, i) * 1.2 });
  }

  class Periscope {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.brg = 0; // continuous (unwrapped) true bearing of the line of sight
      this.power = 1.5;
      this.stadOn = false;
      this.stadDeg = 0.3; // how far the stadimeter has lifted the second image
      this.rise = 0;
      this.resize();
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

    draw(w, now, dt) {
      const ctx = this.ctx;
      const S = this.size;
      const cx = S / 2;
      const cy = S / 2;
      const R = this.R;
      this.rise = clamp(this.rise + (w.scopeUp ? dt : -dt) / 0.9, 0, 1);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.fillStyle = '#07090a';
      ctx.fillRect(0, 0, S, S);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.clip();
      if (this.rise > 0) this.scene(w, now, cx, cy, R);
      if (this.rise < 1) {
        // Water running off the head window as the scope breaks surface.
        const top = cy - R + 2 * R * this.rise;
        const g = ctx.createLinearGradient(0, top, 0, cy + R);
        g.addColorStop(0, '#2c5a5c');
        g.addColorStop(1, '#0b2226');
        ctx.fillStyle = g;
        ctx.fillRect(cx - R, top - 2, 2 * R, cy + R - top + 2);
        if (this.rise > 0) {
          ctx.fillStyle = 'rgba(230,245,240,0.6)';
          ctx.fillRect(cx - R, top - 3, 2 * R, 3);
        }
      }
      if (this.rise === 0) {
        ctx.fillStyle = 'rgba(190,220,210,0.4)';
        ctx.font = '600 13px ui-monospace, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('SCOPE DOWN', cx, cy + 4);
      } else {
        this.reticle(cx, cy, R);
      }
      // Vignette
      const v = ctx.createRadialGradient(cx, cy, R * 0.8, cx, cy, R);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(0.7, 'rgba(0,0,0,0.35)');
      v.addColorStop(1, 'rgba(0,0,0,0.95)');
      ctx.fillStyle = v;
      ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
      ctx.restore();
      ctx.strokeStyle = '#2a2f31';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, R + 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    scene(w, now, cx, cy, R) {
      const ctx = this.ctx;
      const ppd = this.ppd;
      const hy = cy + Math.sin(now * 0.7) * 1.2; // the horizon, with a little swell
      const brg = this.brg;

      let g = ctx.createLinearGradient(0, cy - R, 0, hy);
      g.addColorStop(0, '#5d84a6');
      g.addColorStop(0.7, '#a9bfca');
      g.addColorStop(1, '#ccd6d6');
      ctx.fillStyle = g;
      ctx.fillRect(cx - R, cy - R, 2 * R, hy - (cy - R));

      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      for (const c of CLOUDS) {
        const x = cx + norm180(c.brg - brg) * ppd;
        const cw = c.w * ppd;
        if (Math.abs(x - cx) > R + cw) continue;
        const y = hy - c.elev * ppd;
        for (let j = 0; j < 3; j++) {
          ctx.beginPath();
          ctx.ellipse(x + (j - 1) * cw * 0.3, y - (j === 1 ? c.h * ppd * 0.3 : 0), cw * 0.35, c.h * ppd * (j === 1 ? 0.6 : 0.4), 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      g = ctx.createLinearGradient(0, hy, 0, cy + R);
      g.addColorStop(0, '#6d8992');
      g.addColorStop(0.12, '#456876');
      g.addColorStop(1, '#152e3a');
      ctx.fillStyle = g;
      ctx.fillRect(cx - R, hy, 2 * R, cy + R - hy + 2);

      // Wave streaks, pinned to true bearings so they slide as the scope turns.
      const ROWS = 34;
      for (let i = 0; i < ROWS; i++) {
        const f = (i + 1) / ROWS;
        const y = hy + f * f * R + 1;
        const step = (this.fov / 9) * (0.6 + hash(i, 7));
        const drift = now * 0.35 * f * (this.fov / 32) * (hash(i, 3) > 0.5 ? 1 : -0.6);
        const k0 = Math.floor((brg - drift) / step);
        const n = Math.ceil(this.fov / step / 2) + 1;
        ctx.lineWidth = 1 + f * 1.6;
        for (let k = k0 - n; k <= k0 + n; k++) {
          const hk = ((k % 997) + 997) % 997;
          const b = (k + hash(i, hk)) * step + drift;
          const x = cx + (b - brg) * ppd;
          const len = 3 + 28 * f * (0.5 + hash(i + 50, hk));
          const light = hash(i + 99, hk) > 0.45;
          ctx.strokeStyle = light ? `rgba(225,238,240,${0.05 + 0.16 * f})` : `rgba(8,22,30,${0.1 + 0.2 * f})`;
          ctx.beginPath();
          ctx.moveTo(x - len / 2, y);
          ctx.lineTo(x + len / 2, y);
          ctx.stroke();
        }
      }

      const t = w.target;
      if (t.state !== 'sunk') {
        const B = bearing(w.own, t);
        const rng = Math.max(50, dist(w.own, t));
        const s = ppd / D2R / rng; // pixels per yard at her range
        const sx = cx + norm180(B - brg) * ppd;
        if (Math.abs(sx - cx) < R + t.cls.length * s) {
          const wy = hy + (Math.atan(EYE_HEIGHT / rng) / D2R) * ppd;
          const aob = norm180(B + 180 - t.course);
          const haze = clamp(rng / 16000, 0, 0.5);
          const opts = { haze, sink: t.sink };
          root.Ships.draw(ctx, t.cls, aob, sx, wy, s, opts);
          this.damage(t, aob, sx, wy, s, w.t, now);
          if (this.stadOn) {
            ctx.globalAlpha = 0.6;
            root.Ships.draw(ctx, t.cls, aob, sx, wy - this.stadDeg * ppd, s, opts);
            ctx.globalAlpha = 1;
          }
        }
      }

      // Haze sitting on the horizon
      g = ctx.createLinearGradient(0, hy - 5, 0, hy + 5);
      g.addColorStop(0, 'rgba(205,215,216,0)');
      g.addColorStop(0.5, 'rgba(205,215,216,0.3)');
      g.addColorStop(1, 'rgba(205,215,216,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - R, hy - 5, 2 * R, 10);
    }

    damage(t, aob, sx, wy, s, simT, now) {
      const ctx = this.ctx;
      const sn = Math.sin(aob * D2R);
      const cs = Math.cos(aob * D2R);
      const sinkY = t.sink * s * t.cls.height;
      t.hits.forEach((h, i) => {
        const x = sx + s * (h.a * sn - h.side * (t.cls.beam / 2) * cs);
        const age = simT - h.t;
        if (age < 7) {
          const up = Math.sin((Math.PI * age) / 7);
          const hgt = s * 55 * Math.sqrt(up);
          const wid = s * (4 + 6 * (age / 7));
          const g = ctx.createLinearGradient(0, wy - hgt, 0, wy);
          g.addColorStop(0, 'rgba(255,255,255,0.35)');
          g.addColorStop(1, 'rgba(250,252,250,0.95)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(x, wy, Math.max(1.5, wid), Math.max(2, hgt), 0, Math.PI, 0);
          ctx.fill();
        }
        if (t.sink < 0.85) {
          for (let j = 0; j < 6; j++) {
            const ph = (now * 0.12 + j / 6 + i * 0.37) % 1;
            ctx.fillStyle = `rgba(22,22,24,${0.42 * (1 - ph)})`;
            ctx.beginPath();
            ctx.arc(x + ph * 30 * s, wy + sinkY - s * (6 + ph * 34), Math.max(1, s * (2 + ph * 8)), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      });
    }

    reticle(cx, cy, R) {
      const ctx = this.ctx;
      const ppd = this.ppd;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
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
      ctx.fillStyle = 'rgba(0,0,0,0.8)';
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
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
