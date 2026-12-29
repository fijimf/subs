'use strict';
// Ship classes and the ship renderer.
//
// A ship is a handful of extruded prisms (hull, deckhouses, funnels) plus thin
// lines (masts, booms) in ship coordinates: a = yards forward of amidships,
// b = yards to starboard, z = yards above the waterline. Seen from periscope
// height you never see a deck, so drawing is just the vertical walls that face
// the viewer.
//
// Called plainly, draw() gives the flat grey recognition-manual silhouette.
// Given a light and `detail`, the same shapes are lit by the sun, and fittings
// (plating, rust, scuttles, rigging, boats) appear as the pixel scale grows,
// so a ship gains detail as she closes without her outline changing.
(function (root) {
  const D2R = Math.PI / 180;
  const HAZE = [176, 190, 196];
  const hash = (i, k) => {
    const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

  function prism(poly, z0, z1, shade, kind) {
    let ca = 0, cb = 0;
    for (const p of poly) { ca += p[0]; cb += p[1]; }
    ca /= poly.length;
    cb /= poly.length;
    const edges = poly.map((p, i) => {
      const q = poly[(i + 1) % poly.length];
      let na = q[1] - p[1];
      let nb = -(q[0] - p[0]);
      const l = Math.hypot(na, nb) || 1;
      na /= l;
      nb /= l;
      // Make the normal point outward, whichever way the polygon was wound.
      if (na * ((p[0] + q[0]) / 2 - ca) + nb * ((p[1] + q[1]) / 2 - cb) < 0) { na = -na; nb = -nb; }
      // Fittings are spaced along whichever ship axis the wall mostly runs.
      const ax = Math.abs(q[0] - p[0]) >= Math.abs(q[1] - p[1]) ? 0 : 1;
      return { p, q, na, nb, ax, c0: p[ax], c1: q[ax], len: l, id: i };
    });
    return { type: 'prism', kind: kind || 'house', edges, z0, z1, shade, ca, cb };
  }

  // Half-breadth of a generic hull at station a: fine bow, parallel midbody, cruiser stern.
  const STATIONS = [[1, 0], [0.72, 0.8], [0.45, 1], [-0.75, 1], [-1, 0.45]];
  function halfBreadth(L, B, a) {
    const u = a / (L / 2);
    for (let i = 0; i < STATIONS.length - 1; i++) {
      const [u0, w0] = STATIONS[i];
      const [u1, w1] = STATIONS[i + 1];
      if (u <= u0 && u >= u1) return (B / 2) * (w0 + ((w1 - w0) * (u0 - u)) / (u0 - u1));
    }
    return 0;
  }

  // A slab of hull between two stations, following the hull's plan shape.
  function deck(L, B, a0, a1, z0, z1, shade) {
    const h = L / 2;
    const as = [a1];
    for (const [u] of STATIONS) if (u * h < a1 - 1e-6 && u * h > a0 + 1e-6) as.push(u * h);
    as.push(a0);
    const stbd = as.map((a) => [a, halfBreadth(L, B, a)]);
    const port = as.map((a) => [a, -halfBreadth(L, B, a)]).reverse();
    if (stbd[0][1] === 0) port.pop(); // the stem is a single point
    const p = prism(stbd.concat(port), z0, z1, shade, 'hull');
    p.a0 = a0;
    p.a1 = a1;
    return p;
  }

  const boxAt = (a0, a1, b0, b1, z0, z1, shade, kind) => prism([[a0, b0], [a1, b0], [a1, b1], [a0, b1]], z0, z1, shade, kind);
  const box = (a0, a1, hb, z0, z1, shade, kind) => boxAt(a0, a1, -hb, hb, z0, z1, shade, kind);
  const bridge = (a0, a1, hb, z0, z1, shade) => box(a0, a1, hb, z0, z1, shade, 'bridge');

  function funnel(a, r, z0, z1, shade, kind) {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * 2 * Math.PI;
      pts.push([a + Math.cos(t) * r * 1.25, Math.sin(t) * r]);
    }
    return prism(pts, z0, z1, shade, kind || 'funnel');
  }

  const line = (a0, z0, a1, z1, w = 0.45, shade = 0.14) => ({ type: 'line', a0, z0, a1, z1, w, shade, ca: (a0 + a1) / 2, cb: 0 });
  const mast = (a, z0, z1) => line(a, z0, a, z1, 0.7);
  const booms = (a, z0, z1, reach) => [line(a, z0, a - reach, z1), line(a, z0, a + reach, z1)];

  // Fittings: only drawn in the periscope, and only once the ship is big enough
  // on the glass (`minS` pixels per yard). They never appear in the manual.
  const fit = (minS, ...parts) => parts.flat(Infinity).map((p) => { p.minS = minS; return p; });
  const stays = (a, top, deckZ, reach) => [line(a, top, a + reach, deckZ, 0.09), line(a, top, a - reach, deckZ, 0.09)];
  const vent = (a, z) => funnel(a, 0.55, z, z + 2.5, 0.32, 'fitting');
  const boats = (a0, a1, off, z) => [boxAt(a0, a1, off, off + 1.9, z, z + 1.2, 0.66, 'fitting'), boxAt(a0, a1, -off - 1.9, -off, z, z + 1.2, 0.66, 'fitting')];
  const hatch = (a0, a1, hb, z) => box(a0, a1, hb, z, z + 0.9, 0.27, 'fitting');

  function freighter() {
    const L = 145, B = 19;
    const m1 = 0.21 * L, m2 = -0.24 * L;
    return {
      id: 'freighter', name: 'Medium freighter', note: 'Three-island hull. Mast, funnel, mast.',
      length: L, beam: B, height: 33.3, speedMin: 8, speedMax: 11, maxSpeed: 13, hp: 2,
      smoke: 1, band: [0.72, 0.7, 0.66], staff: [-L / 2 + 1, 7.2],
      parts: [
        deck(L, B, -L / 2, L / 2, 0, 5, 0.2),
        deck(L, B, 0.31 * L, L / 2, 5, 7.5, 0.22),
        deck(L, B, -L / 2, -0.36 * L, 5, 7.2, 0.22),
        box(-0.09 * L, 0.09 * L, 0.42 * B, 5, 10.5, 0.4),
        bridge(0.02 * L, 0.09 * L, 0.42 * B, 10.5, 13.5, 0.44),
        funnel(-0.035 * L, 2.3, 10.5, 19, 0.13),
        mast(m1, 5, 33.3), ...booms(m1, 8, 19, 0.08 * L),
        mast(m2, 5, 33.3), ...booms(m2, 8, 19, 0.08 * L),
        ...fit(1.1, box(m1 - 2.2, m1 + 2.2, 0.16 * B, 5, 7.6, 0.34, 'fitting'), box(m2 - 2.2, m2 + 2.2, 0.16 * B, 5, 7.6, 0.34, 'fitting')),
        ...fit(1.3, hatch(0.115 * L, 0.175 * L, 0.28 * B, 5), hatch(0.245 * L, 0.295 * L, 0.26 * B, 5), hatch(-0.2 * L, -0.125 * L, 0.28 * B, 5), hatch(-0.33 * L, -0.275 * L, 0.26 * B, 5)),
        ...fit(1.2, stays(m1, 33.3, 5.2, 13), stays(m2, 33.3, 5.2, 13), line(m1, 32.6, m2, 32.6, 0.07)),
        ...fit(1.5, boats(-0.085 * L, -0.045 * L, 0.3 * B, 10.5)),
        ...fit(1.7, vent(0.14 * L, 5), vent(-0.165 * L, 5), vent(-0.07 * L, 10.5), vent(0.005 * L, 10.5)),
        ...fit(2.2, box(m1 - 0.55, m1 + 0.55, 0.55, 21.5, 22.9, 0.2, 'fitting')),
      ],
    };
  }

  function tanker() {
    const L = 165, B = 22;
    const m1 = 0.33 * L, m2 = -0.12 * L;
    return {
      id: 'tanker', name: 'Large tanker', note: 'Low in the water. Bridge forward of amidships, funnel right aft.',
      length: L, beam: B, height: 25, speedMin: 10, speedMax: 12.5, maxSpeed: 14, hp: 2,
      smoke: 0.6, band: [0.5, 0.12, 0.1], staff: [-L / 2 + 1, 9],
      parts: [
        deck(L, B, -L / 2, L / 2, 0, 4, 0.19),
        deck(L, B, 0.38 * L, L / 2, 4, 6.5, 0.21),
        bridge(0.12 * L, 0.2 * L, 0.4 * B, 4, 11, 0.4),
        box(-0.44 * L, -0.3 * L, 0.3 * B, 4, 9, 0.4),
        funnel(-0.38 * L, 2.6, 9, 17.5, 0.13),
        line(-0.3 * L, 6.2, 0.12 * L, 6.2, 0.3), line(0.2 * L, 6.2, 0.38 * L, 6.2, 0.3),
        mast(m1, 4, 25), mast(m2, 4, 25),
        ...fit(1.2, stays(m1, 25, 4.2, 10), stays(m2, 25, 4.2, 10), line(m1, 24.4, m2, 24.4, 0.07)),
        ...fit(1.4, hatch(-0.26 * L, -0.22 * L, 0.12 * B, 4), hatch(-0.06 * L, -0.02 * L, 0.12 * B, 4), hatch(0.04 * L, 0.08 * L, 0.12 * B, 4), hatch(0.24 * L, 0.28 * L, 0.12 * B, 4)),
        ...fit(1.5, boats(-0.42 * L, -0.385 * L, 0.2 * B, 9), boats(0.13 * L, 0.165 * L, 0.3 * B, 8.4)),
        ...fit(1.7, vent(-0.33 * L, 9), vent(-0.43 * L, 9), vent(0.3 * L, 4)),
        // Catwalk stanchions between the islands.
        ...fit(2, [-0.24, -0.18, -0.12, -0.06, 0, 0.06, 0.26, 0.32].map((f) => line(f * L, 4, f * L, 6.2, 0.12))),
      ],
    };
  }

  function coaster() {
    const L = 85, B = 13;
    const m1 = 0.1 * L;
    return {
      id: 'coaster', name: 'Coastal freighter', note: 'Small. Engines and funnel aft, one tall mast forward.',
      length: L, beam: B, height: 20, speedMin: 7, speedMax: 9, maxSpeed: 10, hp: 1,
      smoke: 1, band: [0.7, 0.68, 0.62], staff: [-L / 2 + 0.8, 3.5],
      parts: [
        deck(L, B, -L / 2, L / 2, 0, 3.5, 0.2),
        deck(L, B, 0.35 * L, L / 2, 3.5, 5.2, 0.22),
        box(-0.44 * L, -0.2 * L, 0.34 * B, 3.5, 8.5, 0.4),
        bridge(-0.28 * L, -0.2 * L, 0.3 * B, 8.5, 10.8, 0.44),
        funnel(-0.37 * L, 1.4, 8.5, 14, 0.13),
        mast(m1, 3.5, 20), ...booms(m1, 6, 14, 0.11 * L),
        mast(-0.43 * L, 8.5, 13),
        ...fit(1.2, stays(m1, 20, 3.7, 9), line(m1, 19.5, -0.43 * L, 13, 0.07)),
        ...fit(1.3, hatch(-0.14 * L, 0.04 * L, 0.3 * B, 3.5), hatch(0.16 * L, 0.3 * L, 0.28 * B, 3.5), box(m1 - 1.6, m1 + 1.6, 0.18 * B, 3.5, 5.6, 0.34, 'fitting')),
        ...fit(1.6, boats(-0.36 * L, -0.31 * L, 0.2 * B, 8.5)),
        ...fit(1.9, vent(-0.24 * L, 8.5), vent(-0.42 * L, 8.5)),
      ],
    };
  }

  function transport() {
    const L = 170, B = 22;
    const m1 = 0.36 * L, m2 = -0.38 * L;
    return {
      id: 'transport', name: 'Passenger-cargo liner', note: 'High sides, long deckhouse, two funnels, tall masts.',
      length: L, beam: B, height: 40, speedMin: 12, speedMax: 15, maxSpeed: 17, hp: 3,
      smoke: 0.85, band: [0.74, 0.72, 0.66], ports: true, staff: [-L / 2 + 1.2, 7],
      parts: [
        deck(L, B, -L / 2, L / 2, 0, 7, 0.2),
        box(-0.27 * L, 0.24 * L, 0.46 * B, 7, 11.5, 0.46),
        box(-0.22 * L, 0.2 * L, 0.42 * B, 11.5, 15, 0.5),
        bridge(0.13 * L, 0.2 * L, 0.42 * B, 15, 17.5, 0.46),
        funnel(0.05 * L, 2.9, 15, 24.5, 0.13),
        funnel(-0.09 * L, 2.9, 15, 24.5, 0.13),
        mast(m1, 7, 40), mast(m2, 7, 40),
        ...fit(1.1, stays(m1, 40, 7.2, 14), stays(m2, 40, 7.2, 14), line(m1, 39.3, m2, 39.3, 0.07)),
        ...fit(1.3, hatch(0.28 * L, 0.33 * L, 0.26 * B, 7), hatch(-0.34 * L, -0.29 * L, 0.26 * B, 7),
          box(m1 - 2, m1 + 2, 0.15 * B, 7, 9.4, 0.36, 'fitting'), box(m2 - 2, m2 + 2, 0.15 * B, 7, 9.4, 0.36, 'fitting')),
        ...fit(1.4, [-0.19, -0.14, -0.03, 0.09].map((f) => boats(f * L, f * L + 6.5, 0.36 * B, 15))),
        ...fit(1.7, vent(-0.02 * L, 15), vent(0.11 * L, 15), vent(-0.16 * L, 15), vent(0.3 * L, 7)),
        ...fit(2.2, box(m1 - 0.55, m1 + 0.55, 0.55, 25, 26.4, 0.2, 'fitting')),
      ],
    };
  }

  const CLASSES = [freighter(), tanker(), coaster(), transport()];
  CLASSES.forEach((c, n) => {
    c.mastFt = Math.round(c.height * 3);
    c.n = n;
    // Where raised decks sit on the main hull, so rails are not drawn through them.
    c.raised = c.parts.filter((p) => p.kind === 'hull' && p.z0 > 0).map((p) => [p.a0, p.a1]);
    c.parts.forEach((p, i) => { p.i = i; });
  });

  // Paint. Albedo multipliers per kind; everything is wartime grey with a warm cast low down.
  const TINT = { hull: [1.55, 1.48, 1.42], house: [1.12, 1.12, 1.08], bridge: [1.12, 1.12, 1.08], funnel: [1.25, 1.18, 1.12], fitting: [1.05, 1.05, 1.02] };
  const RUST = [0.56, 0.24, 0.09];
  const BOOT = [0.2, 0.07, 0.06];
  const GLASS = [0.035, 0.04, 0.05];

  // Draw a ship as seen from signed angle-on-the-bow `aob` (+ starboard).
  // (cx, wy) is where amidships meets the waterline; s is pixels per yard.
  // o: haze 0..1, hazeColor, sink 0..1, and for the periscope view:
  //    light {amb, sun, dir:[a,b] toward the sun in ship axes}, detail, speed (kt), t (s).
  function draw(ctx, cls, aob, cx, wy, s, o) {
    o = o || {};
    const th = aob * D2R;
    const sn = Math.sin(th);
    const cs = Math.cos(th);
    const haze = o.haze || 0;
    const hz = o.hazeColor || HAZE;
    const L = o.light;
    const detail = !!o.detail;
    const X = (a, b) => cx + s * (a * sn - b * cs);
    const Y = (z) => wy - s * z;

    // Lit, hazed colour for a surface of albedo [r,g,b] (0..1) with outward normal (na, nb).
    const tone = (alb, na, nb, alpha) => {
      let r, g, b;
      if (L) {
        const lam = Math.max(0, (na * L.dir[0] + nb * L.dir[1] + 0.25) / 1.25);
        r = alb[0] * (L.amb[0] + L.sun[0] * lam);
        g = alb[1] * (L.amb[1] + L.sun[1] * lam);
        b = alb[2] * (L.amb[2] + L.sun[2] * lam);
      } else {
        const k = 0.6 + 0.4 * (na * cs + nb * sn);
        r = alb[0] * k; g = alb[1] * k; b = alb[2] * k;
      }
      r = Math.min(255, r * 255); g = Math.min(255, g * 255); b = Math.min(255, b * 255);
      r += (hz[0] - r) * haze; g += (hz[1] - g) * haze; b += (hz[2] - b) * haze;
      return alpha == null ? `rgb(${r | 0},${g | 0},${b | 0})` : `rgba(${r | 0},${g | 0},${b | 0},${alpha})`;
    };
    const white = (alpha) => {
      const k = L ? Math.min(1, L.amb[1] + L.sun[1] * 0.6) : 1;
      const v = 245 * k;
      return `rgba(${(v + (hz[0] - v) * haze) | 0},${(v + (hz[1] - v) * haze) | 0},${(v + (hz[2] - v) * haze) | 0},${alpha})`;
    };

    ctx.save();
    if (o.sink) {
      // Going down by the stern: clip at the waterline, then sink and trim the hull.
      ctx.beginPath();
      ctx.rect(cx - 1e4, wy - 1e4, 2e4, 1e4);
      ctx.clip();
      ctx.translate(cx, wy + o.sink * s * cls.height);
      ctx.rotate(-sn * o.sink * 0.3);
      ctx.translate(-cx, -wy);
    }

    const spd = clamp01((o.speed || 0) / 14);
    const half = cls.length / 2;
    const wakeLen = cls.length * (0.5 + 1.3 * spd);
    const wake = () => {
      const x0 = X(-half, 0);
      const x1 = X(-half - wakeLen, 0);
      if (Math.abs(x1 - x0) < 3 || spd < 0.1) return;
      const g = ctx.createLinearGradient(x0, 0, x1, 0);
      g.addColorStop(0, white(0.6 * spd + 0.15));
      g.addColorStop(1, white(0));
      ctx.strokeStyle = g;
      ctx.lineWidth = Math.max(1, s * 0.7);
      ctx.beginPath();
      ctx.moveTo(x0, wy + ctx.lineWidth * 0.3);
      ctx.lineTo(x1, wy + ctx.lineWidth * 0.3);
      ctx.stroke();
    };
    const wakeBehind = detail && half * cs > 0; // stern is the far end when we are ahead of her beam
    if (detail && wakeBehind) wake();

    const order = [];
    for (const p of cls.parts) {
      if (p.minS && (!detail || s < p.minS)) continue;
      order.push({ p, d: -p.ca * cs - p.cb * sn });
    }
    order.sort((u, v) => v.d - u.d);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';

    for (const { p } of order) {
      const fade = p.minS ? clamp01((s - p.minS) / (p.minS * 0.35)) : 1;
      if (fade <= 0) continue;
      const ga = ctx.globalAlpha;
      ctx.globalAlpha = ga * fade;
      if (p.type === 'line') {
        ctx.strokeStyle = tone([p.shade, p.shade, p.shade], cs, sn);
        ctx.lineWidth = Math.max(p.minS ? 0.6 : 1, s * p.w);
        ctx.beginPath();
        ctx.moveTo(cx + s * p.a0 * sn, wy - s * p.z0);
        ctx.lineTo(cx + s * p.a1 * sn, wy - s * p.z1);
        ctx.stroke();
        ctx.globalAlpha = ga;
        continue;
      }
      const y0 = Y(p.z0);
      const y1 = Y(p.z1);
      const t = L ? TINT[p.kind] : [1, 1, 1];
      const alb = [p.shade * t[0], p.shade * t[1], p.shade * t[2]];
      for (const e of p.edges) {
        const dot = e.na * cs + e.nb * sn;
        if (dot <= 0.001) continue;
        const x0 = X(e.p[0], e.p[1]);
        const x1 = X(e.q[0], e.q[1]);
        ctx.fillStyle = ctx.strokeStyle = tone(alb, e.na, e.nb);
        if (L && y0 - y1 > 5) {
          // Sides catch more sky toward the top and fall into their own shadow below.
          const g = ctx.createLinearGradient(0, y1, 0, y0);
          g.addColorStop(0, tone([alb[0] * 1.14, alb[1] * 1.14, alb[2] * 1.14], e.na, e.nb));
          g.addColorStop(1, tone([alb[0] * 0.8, alb[1] * 0.8, alb[2] * 0.8], e.na, e.nb));
          ctx.fillStyle = g;
        }
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y0);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x0, y1);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 0.6;
        ctx.stroke();
        if (detail && Math.abs(x1 - x0) >= 3) fittings(p, e, x0, x1, alb);
      }
      ctx.globalAlpha = ga;
    }

    // Everything that is painted on a wall, in face coordinates: `c` is the
    // position along the wall on its ship axis, z the height.
    function fittings(p, e, x0, x1, alb) {
      const fx = (c) => x0 + ((x1 - x0) * (c - e.c0)) / (e.c1 - e.c0 || 1);
      const lo = Math.min(e.c0, e.c1);
      const hi = Math.max(e.c0, e.c1);
      const key = p.i * 31 + e.id * 7 + cls.n * 101;
      const every = (D, off, fn) => {
        for (let c = Math.ceil((lo - off) / D) * D + off; c <= hi; c += D) fn(c, hash(Math.round(c * 10) + key, D));
      };
      const h = p.z1 - p.z0;
      const w = Math.abs(x1 - x0);
      const xl = Math.min(x0, x1);

      if (p.kind === 'hull') {
        const main = p.z0 === 0;
        if (main) {
          // Boot-topping at the waterline.
          const zb = Math.min(0.9, h * 0.22);
          if (s * zb >= 0.8) {
            ctx.fillStyle = tone(BOOT, e.na, e.nb, 0.85);
            ctx.fillRect(xl, Y(zb), w, s * zb);
          }
        }
        if (s >= 1.15) {
          // Rust weeping down from the deck edge and the scuppers.
          const a = clamp01((s - 1.15) / 0.8);
          every(3.7, 1.3, (c, r) => {
            if (r > 0.62) return;
            const r2 = hash(c * 3.1 + key, 5);
            const len = (0.7 + 2.8 * r2) * (main ? 1 : 0.55);
            const sw = Math.max(1, s * (0.3 + r * 0.7));
            const sl = s * Math.min(len, h);
            const sy = Y(p.z1 - r2 * 0.6);
            // A streak is strongest where it starts and thins as it runs down.
            ctx.fillStyle = tone(RUST, e.na, e.nb, a * (0.3 + 0.5 * r));
            ctx.fillRect(fx(c) - sw / 2, sy, sw, sl * 0.45);
            ctx.fillStyle = tone(RUST, e.na, e.nb, a * (0.14 + 0.25 * r));
            ctx.fillRect(fx(c) - sw * 0.3, sy + sl * 0.45, sw * 0.6, sl * 0.55);
          });
          // Fresh and faded paint, laid on in panels over the years.
          if (main) every(13, 5, (c, r) => {
            const r2 = hash(c * 2.3 + key, 12);
            ctx.fillStyle = r2 < 0.5 ? `rgba(0,0,0,${a * (0.06 + 0.1 * r)})` : tone([0.6, 0.6, 0.58], e.na, e.nb, a * (0.07 + 0.1 * r));
            ctx.fillRect(fx(c) - s * (2 + 3 * r), Y(h * (0.45 + 0.5 * r2)), Math.min(w, s * (4 + 6 * r)), s * h * (0.25 + 0.3 * r));
          });
          // Patches where the paint has gone, and salt drying white above the waterline.
          every(10.5, 4, (c, r) => {
            const r2 = hash(c * 1.9 + key, 8);
            const pw = s * (1.5 + 3.5 * r);
            const ph = s * Math.min(h * 0.5, 0.7 + 1.6 * r2);
            ctx.fillStyle = r2 < 0.55 ? tone(RUST, e.na, e.nb, a * 0.3) : tone([0.62, 0.62, 0.6], e.na, e.nb, a * 0.16);
            ctx.fillRect(fx(c) - pw / 2, Y(p.z0 + (h - 1) * (0.15 + 0.6 * r2) + 1), pw, ph);
          });
          if (main) {
            ctx.fillStyle = tone([0.7, 0.7, 0.68], e.na, e.nb, a * 0.2);
            ctx.fillRect(xl, Y(p.z1), w, Math.max(0.7, s * 0.14));
          }
        }
        if (s >= 2.1) {
          // Plating: one strake line and the butts between plates.
          const a = clamp01((s - 2.1) / 1.2) * 0.16;
          ctx.fillStyle = `rgba(0,0,0,${a})`;
          if (main) ctx.fillRect(xl, Y(h * 0.55), w, Math.max(0.6, s * 0.07));
          every(8, 2, (c) => ctx.fillRect(fx(c), y1f(p), Math.max(0.6, s * 0.06), s * h));
        }
        if (main && cls.ports && s >= 1.5) {
          ctx.fillStyle = tone(GLASS, e.na, e.nb, clamp01((s - 1.5) / 0.7) * 0.85);
          const r = Math.max(0.55, s * 0.2);
          for (const zr of [h - 1.7, h - 4]) {
            every(3.3, 0.6, (c, k) => {
              if (k < 0.1 || Math.abs(c) > half * 0.8) return;
              ctx.beginPath();
              ctx.arc(fx(c), Y(zr), r, 0, 6.3);
              ctx.fill();
            });
          }
        }
        if (main && s >= 1.8) {
          // Anchor in the hawsepipe, and the streak under it.
          const ca = half * 0.86;
          if (e.ax === 0 && ca >= lo && ca <= hi) {
            ctx.fillStyle = tone([0.05, 0.05, 0.05], e.na, e.nb, 0.9);
            ctx.fillRect(fx(ca) - s * 0.35, Y(h - 1.1), s * 0.7, s * 1.1);
            ctx.fillStyle = tone(RUST, e.na, e.nb, 0.4);
            ctx.fillRect(fx(ca) - s * 0.18, Y(h - 2.2), s * 0.36, s * Math.min(3, h - 2.4));
          }
        }
        if (main && s >= 0.7) {
          // White water along the side.
          ctx.fillStyle = white(clamp01((s - 0.7) / 0.5) * (0.2 + 0.45 * spd));
          ctx.fillRect(xl, wy - Math.max(0.6, s * 0.18), w, Math.max(1, s * 0.3));
        }
        if (s >= 2.4 && e.ax === 0) {
          // Guard rails along the deck edge.
          const a = clamp01((s - 2.4) / 1) * 0.6;
          ctx.strokeStyle = tone([0.12, 0.12, 0.12], e.na, e.nb, a);
          ctx.lineWidth = Math.max(0.5, s * 0.05);
          ctx.beginPath();
          const clear = (c) => !main || !cls.raised.some((r) => c > r[0] && c < r[1]);
          let open = false;
          every(1.7, 0, (c) => {
            if (!clear(c)) { open = false; return; }
            const x = fx(c);
            ctx.moveTo(x, Y(p.z1));
            ctx.lineTo(x, Y(p.z1 + 1.15));
            if (open) { ctx.moveTo(fx(c - 1.7), Y(p.z1 + 1.15)); ctx.lineTo(x, Y(p.z1 + 1.15)); }
            open = true;
          });
          ctx.stroke();
        }
        return;
      }

      if (p.kind === 'house' || p.kind === 'bridge') {
        if (p.kind === 'bridge' && s >= 1.2 && h > 1.6) {
          // Wheelhouse windows: a dark band cut by mullions.
          const a = clamp01((s - 1.2) / 0.5);
          const zt = p.z1 - 0.55;
          ctx.fillStyle = tone(GLASS, e.na, e.nb, a * 0.9);
          ctx.fillRect(xl + w * 0.06, Y(zt), w * 0.88, s * 0.95);
          if (s >= 2) {
            ctx.fillStyle = tone(alb, e.na, e.nb, a);
            every(1.25, 0.3, (c) => ctx.fillRect(fx(c), Y(zt), Math.max(0.6, s * 0.12), s * 0.95));
          }
        } else if (s >= 1.45) {
          // Scuttles and windows, a few of them blanked off.
          const a = clamp01((s - 1.45) / 0.6) * 0.88;
          ctx.fillStyle = tone(GLASS, e.na, e.nb, a);
          const ww = Math.max(1, s * 0.5);
          const hh = Math.max(1, s * 0.7);
          for (let zr = p.z0 + 1.2; zr < p.z1 - 0.35; zr += 2.35) {
            every(2.3, 1.1, (c, r) => {
              if (hash(c * 1.7 + zr * 9.1 + key, 3) < 0.14 || c - lo < 0.6 || hi - c < 0.6) return;
              ctx.fillRect(fx(c) - ww / 2, Y(zr + 0.7), ww, hh);
            });
          }
        }
        if (s >= 1.7) {
          // Weather staining under the deck edge, and the shadow of the overhang.
          const a = clamp01((s - 1.7) / 0.8);
          every(2.9, 0.7, (c, r) => {
            if (r > 0.5) return;
            ctx.fillStyle = tone(RUST, e.na, e.nb, a * (0.08 + 0.2 * r));
            ctx.fillRect(fx(c), Y(p.z1), Math.max(1, s * 0.3), s * Math.min(h, 0.8 + 2.4 * r));
          });
          ctx.fillStyle = `rgba(0,0,0,${0.22 * a})`;
          ctx.fillRect(xl, Y(p.z1), w, Math.max(0.7, s * 0.16));
        }
        return;
      }

      if (p.kind === 'funnel' && s * h >= 5) {
        // Line colours: a band, and the black top above it.
        const a = clamp01((s * h - 5) / 6);
        ctx.fillStyle = tone(cls.band, e.na, e.nb, a * 0.9);
        ctx.fillRect(xl, Y(p.z0 + h * 0.8), w, s * h * 0.2);
        ctx.fillStyle = tone([0.03, 0.03, 0.03], e.na, e.nb, a);
        ctx.fillRect(xl, Y(p.z1), w, s * h * 0.13);
      }
    }
    function y1f(p) { return Y(p.z1); }

    if (detail) {
      // The bone in her teeth: bigger the faster she goes.
      const hb = 0.3 + 1.5 * spd * spd;
      if (spd > 0.05 && s * hb >= 0.7) {
        ctx.fillStyle = white(0.7);
        for (const sd of [1, -1]) {
          if (sd * sn < -0.3) continue;
          ctx.beginPath();
          ctx.moveTo(X(half + 0.4, 0), wy);
          ctx.lineTo(X(half - cls.length * 0.012, sd * cls.beam * 0.1), Y(hb));
          ctx.lineTo(X(half - cls.length * 0.03, sd * cls.beam * 0.25), Y(hb * 0.5));
          ctx.lineTo(X(half - cls.length * (0.05 + 0.06 * spd), sd * cls.beam * 0.42), wy);
          ctx.closePath();
          ctx.fill();
        }
      }
      if (!wakeBehind) wake();

      // Ensign at the stern.
      if (cls.staff && s >= 1.5) {
        const [fa, fz] = cls.staff;
        const a = clamp01((s - 1.5) / 0.5);
        const x = X(fa, 0);
        const top = fz + 4.2;
        ctx.strokeStyle = tone([0.12, 0.12, 0.12], cs, sn, a);
        ctx.lineWidth = Math.max(0.6, s * 0.08);
        ctx.beginPath();
        ctx.moveTo(x, Y(fz));
        ctx.lineTo(x, Y(top));
        ctx.stroke();
        const fw = s * 2.6 * Math.max(0.35, Math.abs(sn)) * (sn >= 0 ? -1 : 1);
        const fh = s * 1.7;
        const flap = Math.sin((o.t || 0) * 5) * s * 0.18;
        ctx.fillStyle = white(a * 0.9);
        ctx.beginPath();
        ctx.moveTo(x, Y(top));
        ctx.lineTo(x + fw, Y(top) + flap);
        ctx.lineTo(x + fw, Y(top) + fh + flap);
        ctx.lineTo(x, Y(top) + fh);
        ctx.closePath();
        ctx.fill();
        if (s >= 2) {
          ctx.fillStyle = tone([0.62, 0.08, 0.08], cs, sn, a);
          ctx.beginPath();
          ctx.arc(x + fw / 2, Y(top) + fh / 2 + flap / 2, Math.min(Math.abs(fw), fh) * 0.3, 0, 6.3);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  // A drifting trail of soft puffs from a point on the ship.
  // src: [a, b, z]; vel: [a, b] yards/second the smoke drifts in ship axes.
  function plume(ctx, sprite, aob, cx, wy, s, src, vel, o) {
    const sn = Math.sin(aob * D2R);
    const cs = Math.cos(aob * D2R);
    const n = o.n || 20;
    const life = o.life || 36;
    const t = o.t || 0;
    const base = ctx.globalAlpha;
    for (let j = 0; j < n; j++) {
      const ph = (t / life + j / n) % 1;
      // Smoke leaves the funnel with the ship and is only then taken by the wind,
      // so puffs crowd together near the source and the plume stays unbroken.
      const age = life * Math.pow(ph, 1.7);
      const k = hash(j, o.key || 1);
      const k2 = hash(j, (o.key || 1) + 9);
      const wob = Math.pow(age, 0.75) * 0.9;
      const a = src[0] + vel[0] * age + (k - 0.5) * wob;
      const b = src[1] + vel[1] * age + (k2 - 0.5) * wob;
      const z = src[2] + (o.rise || 1.9) * Math.sqrt(age) * (0.7 + 0.6 * k2) + age * 0.12;
      const r = ((o.size || 1.5) + (o.grow || 0.5) * Math.pow(age, 0.9)) * (0.8 + 0.5 * k);
      const size = 2 * r * s;
      if (size < 0.8) continue;
      const alpha = (o.alpha || 0.5) * Math.pow(1 - ph, 1.3) * (0.75 + 0.5 * k2);
      if (alpha < 0.01) continue;
      ctx.globalAlpha = base * alpha;
      ctx.drawImage(sprite, cx + s * (a * sn - b * cs) - size / 2, wy - s * z - size / 2, size, size);
    }
    ctx.globalAlpha = base;
  }

  // Funnel smoke for a whole ship.
  function smoke(ctx, sprite, cls, aob, cx, wy, s, vel, o) {
    cls.parts.forEach((p, i) => {
      if (p.kind !== 'funnel') return;
      plume(ctx, sprite, aob, cx, wy, s, [p.ca, p.cb, p.z1], vel, { t: o.t, alpha: (o.alpha || 0.5) * cls.smoke, key: i + 1, n: 64, life: 34, size: 2.4, grow: 0.7 });
    });
  }

  root.Ships = { CLASSES, draw, plume, smoke };
})(typeof globalThis !== 'undefined' ? globalThis : this);
