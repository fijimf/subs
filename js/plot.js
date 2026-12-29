'use strict';
// The plotting board: a north-up paper plot of own ship's track, every periscope
// fix, the plotting party's best straight line through them, and what the TDC
// currently believes. Drag to pan, wheel to zoom, click a fix to strike it out.
(function (root) {
  const { vec, KT } = root.Sim;

  const INK = {
    paper: '#e8e1cd',
    grid: '#c3ccc6',
    gridBold: '#a9b6b2',
    pencil: '#3b3a36',
    faint: 'rgba(59,58,54,0.35)',
    own: '#1d3557',
    tdc: '#1f5aa8',
    torp: '#b3261e',
    truth: '#6a1b9a',
  };

  class Plot {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.cx = 0;
      this.cy = 2500;
      this.k = 0.04; // pixels per yard
      this.onPick = null;
      this.resize();
      this.bind();
    }

    resize() {
      const dpr = window.devicePixelRatio || 1;
      const size = Math.max(200, Math.round(this.canvas.clientWidth));
      this.canvas.width = this.canvas.height = Math.round(size * dpr);
      this.dpr = dpr;
      this.W = this.H = size;
    }

    frame(points) {
      // Centre and scale so all of the given world points sit comfortably on the board.
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of points) {
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
        y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
      }
      this.cx = (x0 + x1) / 2;
      this.cy = (y0 + y1) / 2;
      this.k = Math.min(0.12, (this.W * 0.8) / Math.max(x1 - x0, y1 - y0, 3000));
    }

    sx(x) { return this.W / 2 + (x - this.cx) * this.k; }
    sy(y) { return this.H / 2 - (y - this.cy) * this.k; }

    bind() {
      const c = this.canvas;
      let drag = null;
      c.addEventListener('pointerdown', (e) => {
        drag = { x: e.clientX, y: e.clientY, moved: false };
        try { c.setPointerCapture(e.pointerId); } catch (_) { /* synthetic pointer */ }
      });
      c.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        this.cx -= dx / this.k;
        this.cy += dy / this.k;
        drag.x = e.clientX;
        drag.y = e.clientY;
      });
      c.addEventListener('pointerup', (e) => {
        if (drag && !drag.moved && this.onPick) {
          const r = c.getBoundingClientRect();
          this.onPick(e.clientX - r.left, e.clientY - r.top);
        }
        drag = null;
      });
      c.addEventListener('wheel', (e) => {
        e.preventDefault();
        const r = c.getBoundingClientRect();
        // A trackpad pinch arrives as a ctrl+wheel with small deltas, so give it more bite.
        const gain = e.ctrlKey ? 0.012 : 0.0015;
        this.zoom(Math.exp(-e.deltaY * gain), e.clientX - r.left, e.clientY - r.top);
      }, { passive: false });
    }

    // Scale by `factor`, keeping the given screen point (default: the centre) where it is.
    zoom(factor, mx = this.W / 2, my = this.H / 2) {
      const wx = this.cx + (mx - this.W / 2) / this.k;
      const wy = this.cy - (my - this.H / 2) / this.k;
      this.k = Math.max(0.012, Math.min(0.6, this.k * factor));
      this.cx = wx - (mx - this.W / 2) / this.k;
      this.cy = wy + (my - this.H / 2) / this.k;
    }

    // Index of the fix nearest a screen point, or -1.
    pick(w, px, py) {
      let best = -1;
      let bd = 12;
      w.obs.forEach((o, i) => {
        if (o.range == null) return;
        const d = Math.hypot(this.sx(o.x) - px, this.sy(o.y) - py);
        if (d < bd) { bd = d; best = i; }
      });
      return best;
    }

    draw(w, ui) {
      const ctx = this.ctx;
      const W = this.W;
      const H = this.H;
      const sx = (x) => this.sx(x);
      const sy = (y) => this.sy(y);
      const seg = (x0, y0, x1, y1) => {
        ctx.beginPath();
        ctx.moveTo(sx(x0), sy(y0));
        ctx.lineTo(sx(x1), sy(y1));
        ctx.stroke();
      };
      const path = (pts) => {
        if (pts.length < 2) return;
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(sx(p.x), sy(p.y)) : ctx.moveTo(sx(p.x), sy(p.y))));
        ctx.stroke();
      };
      const clock = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.fillStyle = INK.paper;
      ctx.fillRect(0, 0, W, H);
      ctx.setLineDash([]);
      ctx.lineCap = 'round';
      ctx.font = '11px ui-monospace, Menlo, monospace';

      // Grid: 1,000-yard squares, heavier every 5,000.
      const gs = this.k * 1000 >= 14 ? 1000 : 5000;
      const gx0 = Math.floor((this.cx - W / 2 / this.k) / gs) * gs;
      const gy0 = Math.floor((this.cy - H / 2 / this.k) / gs) * gs;
      for (let x = gx0; sx(x) <= W; x += gs) {
        ctx.strokeStyle = x % 5000 === 0 ? INK.gridBold : INK.grid;
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(Math.round(sx(x)) + 0.5, 0); ctx.lineTo(Math.round(sx(x)) + 0.5, H); ctx.stroke();
      }
      for (let y = gy0; sy(y) >= 0; y += gs) {
        ctx.strokeStyle = y % 5000 === 0 ? INK.gridBold : INK.grid;
        ctx.beginPath(); ctx.moveTo(0, Math.round(sy(y)) + 0.5); ctx.lineTo(W, Math.round(sy(y)) + 0.5); ctx.stroke();
      }

      const o = w.own;
      const t = w.target;

      // Own track and the periscope's line of sight.
      ctx.strokeStyle = INK.own;
      ctx.lineWidth = 1.2;
      path(o.track.concat([o]));
      if (w.scopeUp) {
        const e = vec(ui.scopeBearing, 12000);
        ctx.setLineDash([2, 5]);
        ctx.strokeStyle = 'rgba(29,53,87,0.55)';
        seg(o.x, o.y, o.x + e.x, o.y + e.y);
        ctx.setLineDash([]);
      }

      // Truth, for the debrief (or for peeking).
      if (ui.reveal) {
        ctx.strokeStyle = INK.truth;
        ctx.fillStyle = INK.truth;
        ctx.lineWidth = 1.6;
        path(t.track.concat(t.state === 'sunk' ? [] : [t]));
        if (t.state !== 'sunk') this.shipMark(t.x, t.y, t.course, Math.max(t.cls.length * this.k, 12), INK.truth, true);
        const last = t.track[t.track.length - 1];
        ctx.fillText(t.state === 'sunk' ? 'SUNK' : 'ACTUAL', sx(t.state === 'sunk' ? last.x : t.x) + 10, sy(t.state === 'sunk' ? last.y : t.y) + 14);
        if (t.state === 'sunk') {
          ctx.beginPath(); ctx.arc(sx(last.x), sy(last.y), 5, 0, Math.PI * 2); ctx.stroke();
        }
      }

      // Observations: a bearing line from where we were, and a fix if we got a range.
      w.obs.forEach((ob, idx) => {
        ctx.strokeStyle = INK.faint;
        ctx.lineWidth = 1;
        const far = ob.range != null ? { x: ob.x, y: ob.y } : (() => { const e = vec(ob.bearing, 9000); return { x: ob.ox + e.x, y: ob.oy + e.y }; })();
        seg(ob.ox, ob.oy, far.x, far.y);
        if (ob.range == null) return;
        const px = sx(ob.x);
        const py = sy(ob.y);
        ctx.strokeStyle = ob.used ? INK.pencil : INK.faint;
        ctx.fillStyle = ob.used ? INK.pencil : INK.faint;
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(px, py, 4.5, 0, Math.PI * 2); ctx.stroke();
        if (ob.used) { ctx.beginPath(); ctx.arc(px, py, 1.3, 0, Math.PI * 2); ctx.fill(); }
        else { ctx.beginPath(); ctx.moveTo(px - 5, py - 5); ctx.lineTo(px + 5, py + 5); ctx.moveTo(px + 5, py - 5); ctx.lineTo(px - 5, py + 5); ctx.stroke(); }
        ctx.fillText(clock(ob.t), px + 8, idx % 2 ? py + 15 : py - 7);
      });

      // The plotting party's line through the fixes, run on to the present.
      if (ui.fit) {
        const a = ui.fit.at(ui.fit.t0);
        const b = ui.fit.at(Math.max(w.t, ui.fit.t1) + 240);
        ctx.strokeStyle = INK.pencil;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([7, 5]);
        seg(a.x, a.y, b.x, b.y);
        ctx.setLineDash([]);
      }

      // The TDC's target: where the position keeper has her, and where she is headed.
      if (w.tdc.has) {
        const d = w.tdc;
        ctx.strokeStyle = INK.tdc;
        ctx.fillStyle = INK.tdc;
        ctx.lineWidth = 1.4;
        const v = vec(d.course, d.speed * KT * 60);
        seg(d.x, d.y, d.x + v.x * 6, d.y + v.y * 6);
        for (let m = 1; m <= 6; m++) {
          const n = vec(d.course + 90, 4 / this.k);
          seg(d.x + v.x * m - n.x, d.y + v.y * m - n.y, d.x + v.x * m + n.x, d.y + v.y * m + n.y);
        }
        this.shipMark(d.x, d.y, d.course, 13, INK.tdc, false);
        ctx.fillText('TDC', sx(d.x) + 10, sy(d.y) + 14);
      }

      // Firing solution: torpedo track to the predicted point of impact.
      const s = ui.solution;
      if (s && s.impact) {
        ctx.strokeStyle = INK.torp;
        ctx.globalAlpha = s.valid ? 0.9 : 0.35;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        seg(o.x, o.y, s.impact.x, s.impact.y);
        ctx.setLineDash([]);
        const ix = sx(s.impact.x);
        const iy = sy(s.impact.y);
        ctx.beginPath(); ctx.moveTo(ix - 5, iy - 5); ctx.lineTo(ix + 5, iy + 5); ctx.moveTo(ix + 5, iy - 5); ctx.lineTo(ix - 5, iy + 5); ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Fish in the water.
      for (const tp of w.torps) {
        ctx.strokeStyle = INK.torp;
        ctx.fillStyle = INK.torp;
        ctx.lineWidth = 1;
        ctx.globalAlpha = tp.state === 'running' ? 1 : 0.45;
        seg(tp.x0, tp.y0, tp.x, tp.y);
        ctx.beginPath(); ctx.arc(sx(tp.x), sy(tp.y), tp.state === 'hit' ? 5 : 2.5, 0, Math.PI * 2);
        if (tp.state === 'hit') ctx.stroke(); else ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Own ship, with 1,000-yard range rings.
      ctx.strokeStyle = 'rgba(29,53,87,0.22)';
      ctx.lineWidth = 1;
      for (let r = 1000; r <= 4000; r += 1000) {
        ctx.beginPath(); ctx.arc(sx(o.x), sy(o.y), r * this.k, 0, Math.PI * 2); ctx.stroke();
      }
      const hv = vec(o.heading, 22 / this.k);
      ctx.strokeStyle = INK.own;
      ctx.lineWidth = 1.2;
      seg(o.x, o.y, o.x + hv.x, o.y + hv.y);
      this.shipMark(o.x, o.y, o.heading, 15, INK.own, true);

      // Furniture: north arrow and scale bar.
      ctx.strokeStyle = INK.pencil;
      ctx.fillStyle = INK.pencil;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(W - 22, 44); ctx.lineTo(W - 22, 16); ctx.lineTo(W - 26, 24); ctx.moveTo(W - 22, 16); ctx.lineTo(W - 18, 24); ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillText('N', W - 22, 56);
      const bar = 1000 * this.k;
      ctx.beginPath(); ctx.moveTo(14, H - 16); ctx.lineTo(14 + bar, H - 16); ctx.moveTo(14, H - 20); ctx.lineTo(14, H - 12); ctx.moveTo(14 + bar, H - 20); ctx.lineTo(14 + bar, H - 12); ctx.stroke();
      ctx.textAlign = 'left';
      ctx.fillText('1,000 yd', 14, H - 24);
    }

    // A little ship-shaped lozenge pointing along `course`.
    shipMark(x, y, course, len, color, filled) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(this.sx(x), this.sy(y));
      ctx.rotate((course * Math.PI) / 180);
      const l = len / 2;
      const b = Math.max(2.5, len * 0.17);
      ctx.beginPath();
      ctx.moveTo(0, -l);
      ctx.quadraticCurveTo(b, -l * 0.3, b * 0.8, l);
      ctx.lineTo(-b * 0.8, l);
      ctx.quadraticCurveTo(-b, -l * 0.3, 0, -l);
      ctx.closePath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      if (filled) { ctx.fillStyle = color; ctx.fill(); } else { ctx.fillStyle = INK.paper; ctx.fill(); ctx.stroke(); }
      ctx.restore();
    }
  }

  root.Plot = Plot;
})(typeof globalThis !== 'undefined' ? globalThis : this);
