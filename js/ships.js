'use strict';
// Ship classes and the silhouette renderer.
//
// A ship is a handful of extruded prisms (hull, deckhouses, funnels) plus thin
// lines (masts, booms) in ship coordinates: a = yards forward of amidships,
// b = yards to starboard, z = yards above the waterline. Seen from periscope
// height you never see a deck, so drawing is just the vertical walls that face
// the viewer. The same routine draws the periscope view and the recognition
// manual, which is what makes "match the picture" a fair way to call the angle.
(function (root) {
  const D2R = Math.PI / 180;
  const HAZE = [176, 190, 196];

  function prism(poly, z0, z1, shade) {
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
      return { p, q, na, nb };
    });
    return { type: 'prism', edges, z0, z1, shade, ca, cb };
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
    return prism(stbd.concat(port), z0, z1, shade);
  }

  const box = (a0, a1, hb, z0, z1, shade) => prism([[a0, -hb], [a1, -hb], [a1, hb], [a0, hb]], z0, z1, shade);

  function funnel(a, r, z0, z1, shade) {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * 2 * Math.PI;
      pts.push([a + Math.cos(t) * r * 1.25, Math.sin(t) * r]);
    }
    return prism(pts, z0, z1, shade);
  }

  const line = (a0, z0, a1, z1, w = 0.45, shade = 0.14) => ({ type: 'line', a0, z0, a1, z1, w, shade, ca: (a0 + a1) / 2, cb: 0 });
  const mast = (a, z0, z1) => line(a, z0, a, z1, 0.7);
  const booms = (a, z0, z1, reach) => [line(a, z0, a - reach, z1), line(a, z0, a + reach, z1)];

  function freighter() {
    const L = 145, B = 19;
    return {
      id: 'freighter', name: 'Medium freighter', note: 'Three-island hull. Mast, funnel, mast.',
      length: L, beam: B, height: 33.3, speedMin: 8, speedMax: 11, maxSpeed: 13, hp: 2,
      parts: [
        deck(L, B, -L / 2, L / 2, 0, 5, 0.2),
        deck(L, B, 0.31 * L, L / 2, 5, 7.5, 0.22),
        deck(L, B, -L / 2, -0.36 * L, 5, 7.2, 0.22),
        box(-0.09 * L, 0.09 * L, 0.42 * B, 5, 10.5, 0.4),
        box(0.02 * L, 0.09 * L, 0.42 * B, 10.5, 13.5, 0.44),
        funnel(-0.035 * L, 2.3, 10.5, 19, 0.13),
        mast(0.21 * L, 5, 33.3), ...booms(0.21 * L, 8, 19, 0.08 * L),
        mast(-0.24 * L, 5, 33.3), ...booms(-0.24 * L, 8, 19, 0.08 * L),
      ],
    };
  }

  function tanker() {
    const L = 165, B = 22;
    return {
      id: 'tanker', name: 'Large tanker', note: 'Low in the water. Bridge forward of amidships, funnel right aft.',
      length: L, beam: B, height: 25, speedMin: 10, speedMax: 12.5, maxSpeed: 14, hp: 2,
      parts: [
        deck(L, B, -L / 2, L / 2, 0, 4, 0.19),
        deck(L, B, 0.38 * L, L / 2, 4, 6.5, 0.21),
        box(0.12 * L, 0.2 * L, 0.4 * B, 4, 11, 0.4),
        box(-0.44 * L, -0.3 * L, 0.3 * B, 4, 9, 0.4),
        funnel(-0.38 * L, 2.6, 9, 17.5, 0.13),
        line(-0.3 * L, 6.2, 0.12 * L, 6.2, 0.3), line(0.2 * L, 6.2, 0.38 * L, 6.2, 0.3),
        mast(0.33 * L, 4, 25), mast(-0.12 * L, 4, 25),
      ],
    };
  }

  function coaster() {
    const L = 85, B = 13;
    return {
      id: 'coaster', name: 'Coastal freighter', note: 'Small. Engines and funnel aft, one tall mast forward.',
      length: L, beam: B, height: 20, speedMin: 7, speedMax: 9, maxSpeed: 10, hp: 1,
      parts: [
        deck(L, B, -L / 2, L / 2, 0, 3.5, 0.2),
        deck(L, B, 0.35 * L, L / 2, 3.5, 5.2, 0.22),
        box(-0.44 * L, -0.2 * L, 0.34 * B, 3.5, 8.5, 0.4),
        box(-0.28 * L, -0.2 * L, 0.3 * B, 8.5, 10.8, 0.44),
        funnel(-0.37 * L, 1.4, 8.5, 14, 0.13),
        mast(0.1 * L, 3.5, 20), ...booms(0.1 * L, 6, 14, 0.11 * L),
        mast(-0.43 * L, 8.5, 13),
      ],
    };
  }

  function transport() {
    const L = 170, B = 22;
    return {
      id: 'transport', name: 'Passenger-cargo liner', note: 'High sides, long deckhouse, two funnels, tall masts.',
      length: L, beam: B, height: 40, speedMin: 12, speedMax: 15, maxSpeed: 17, hp: 3,
      parts: [
        deck(L, B, -L / 2, L / 2, 0, 7, 0.2),
        box(-0.27 * L, 0.24 * L, 0.46 * B, 7, 11.5, 0.46),
        box(-0.22 * L, 0.2 * L, 0.42 * B, 11.5, 15, 0.5),
        box(0.13 * L, 0.2 * L, 0.42 * B, 15, 17.5, 0.46),
        funnel(0.05 * L, 2.9, 15, 24.5, 0.13),
        funnel(-0.09 * L, 2.9, 15, 24.5, 0.13),
        mast(0.36 * L, 7, 40), mast(-0.38 * L, 7, 40),
      ],
    };
  }

  const CLASSES = [freighter(), tanker(), coaster(), transport()];
  for (const c of CLASSES) c.mastFt = Math.round(c.height * 3);

  // Draw a ship as seen from signed angle-on-the-bow `aob` (+ starboard).
  // (cx, wy) is where amidships meets the waterline; s is pixels per yard.
  function draw(ctx, cls, aob, cx, wy, s, o) {
    o = o || {};
    const th = aob * D2R;
    const sn = Math.sin(th);
    const cs = Math.cos(th);
    const haze = o.haze || 0;
    const col = (shade) => {
      const v = 255 * shade;
      const m = (c) => Math.round(v + (c - v) * haze);
      return `rgb(${m(HAZE[0])},${m(HAZE[1])},${m(HAZE[2])})`;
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
    const order = cls.parts.map((p) => ({ p, d: -p.ca * cs - p.cb * sn })).sort((u, v) => v.d - u.d);
    ctx.lineJoin = 'round';
    for (const { p } of order) {
      if (p.type === 'prism') {
        const y0 = wy - s * p.z0;
        const y1 = wy - s * p.z1;
        for (const e of p.edges) {
          const dot = e.na * cs + e.nb * sn;
          if (dot <= 0.001) continue;
          const x0 = cx + s * (e.p[0] * sn - e.p[1] * cs);
          const x1 = cx + s * (e.q[0] * sn - e.q[1] * cs);
          ctx.fillStyle = ctx.strokeStyle = col(p.shade * (0.6 + 0.4 * dot));
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y0);
          ctx.lineTo(x1, y1);
          ctx.lineTo(x0, y1);
          ctx.closePath();
          ctx.fill();
          ctx.lineWidth = 0.6;
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = col(p.shade);
        ctx.lineWidth = Math.max(1, s * p.w);
        ctx.beginPath();
        ctx.moveTo(cx + s * p.a0 * sn, wy - s * p.z0);
        ctx.lineTo(cx + s * p.a1 * sn, wy - s * p.z1);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  root.Ships = { CLASSES, draw };
})(typeof globalThis !== 'undefined' ? globalThis : this);
