'use strict';
// Simulation core: world state, target behaviour, torpedoes, and the TDC maths.
// No DOM here, so it loads in the browser (as window.Sim) and in Node (for tests).
//
// Conventions: x = east, y = north, distances in yards, time in seconds,
// speeds in knots, angles in degrees true (clockwise from north).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Sim = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const KT = 2025.372 / 3600; // yards per second, per knot
  const D2R = Math.PI / 180;

  // Mark 14 steam torpedo, high-speed setting.
  const TORP = { speedKt: 46, range: 4500, arm: 400 };
  const OWN = { turnRate: 2.0, accel: 0.08, tubes: 6 };
  const GYRO_LIMIT = 90;

  const norm360 = (a) => ((a % 360) + 360) % 360;
  const norm180 = (a) => {
    a = norm360(a);
    return a > 180 ? a - 360 : a;
  };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const vec = (brg, len = 1) => ({ x: Math.sin(brg * D2R) * len, y: Math.cos(brg * D2R) * len });
  const bearing = (from, to) => norm360(Math.atan2(to.x - from.x, to.y - from.y) / D2R);
  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Angle on the bow is measured at the target: the angle from her bow round to
  // the line of sight back to the observer. Signed here: + starboard, - port.
  const courseFromAob = (brg, aob) => norm360(brg + 180 - aob);
  const aobFromCourse = (brg, course) => norm180(brg + 180 - course);

  // The angle solver. Given where the target is and how she is moving, find the
  // torpedo course that puts torpedo and target in the same place at the same time.
  function solve(own, heading, tgt, course, speedKt) {
    const v = vec(course, speedKt * KT);
    const rx = tgt.x - own.x;
    const ry = tgt.y - own.y;
    const st = TORP.speedKt * KT;
    const a = v.x * v.x + v.y * v.y - st * st;
    const b = 2 * (rx * v.x + ry * v.y);
    const c = rx * rx + ry * ry;
    const disc = b * b - 4 * a * c;
    if (a >= 0 || disc < 0) return { valid: false, reason: 'no intercept' };
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    const impact = { x: tgt.x + v.x * t, y: tgt.y + v.y * t };
    const torpCourse = bearing(own, impact);
    const gyro = norm180(torpCourse - heading);
    const run = st * t;
    const ta = norm180(torpCourse + 180 - course);
    let reason = null;
    if (run > TORP.range) reason = 'beyond torpedo range';
    else if (run < TORP.arm) reason = 'inside arming distance';
    else if (Math.abs(gyro) > GYRO_LIMIT) reason = 'gyro angle past limit';
    return {
      valid: !reason,
      reason,
      t,
      impact,
      torpCourse,
      gyro,
      run,
      trackAngle: Math.abs(ta),
      trackSide: ta >= 0 ? 'S' : 'P',
    };
  }

  // Least-squares straight track through the plotted fixes.
  function fitTrack(obs) {
    const pts = obs.filter((o) => o.used && o.range != null);
    if (pts.length < 2) return null;
    const n = pts.length;
    let tm = 0, xm = 0, ym = 0;
    for (const p of pts) { tm += p.t; xm += p.x; ym += p.y; }
    tm /= n; xm /= n; ym /= n;
    let stt = 0, stx = 0, sty = 0;
    for (const p of pts) {
      stt += (p.t - tm) * (p.t - tm);
      stx += (p.t - tm) * (p.x - xm);
      sty += (p.t - tm) * (p.y - ym);
    }
    if (stt < 25) return null; // fixes too close together in time to mean anything
    const vx = stx / stt;
    const vy = sty / stt;
    return {
      n,
      course: norm360(Math.atan2(vx, vy) / D2R),
      speed: Math.hypot(vx, vy) / KT,
      t0: pts[0].t,
      t1: pts[n - 1].t,
      at: (t) => ({ x: xm + vx * (t - tm), y: ym + vy * (t - tm) }),
    };
  }

  // opts.scenario can pin any of: cls (id), cpaBrg, cpaDist, side, skew, back, speed.
  function newWorld(seed, classes, opts = {}) {
    const rnd = mulberry32(seed);
    // Pick the point where she will pass closest, roughly ahead of us, then
    // back her up along her course so she takes a while to get there.
    const sc = {
      cls: classes[Math.floor(rnd() * classes.length)],
      cpaBrg: (rnd() * 2 - 1) * 50,
      cpaDist: 900 + rnd() * 1800,
      side: rnd() < 0.5 ? 1 : -1,
      skew: (rnd() * 2 - 1) * 15,
      back: 5000 + rnd() * 2000,
    };
    const speedRoll = rnd();
    const pin = opts.scenario || {};
    Object.assign(sc, pin);
    if (typeof sc.cls === 'string') sc.cls = classes.find((c) => c.id === sc.cls);
    const { cls, cpaBrg, cpaDist, back } = sc;
    const course = norm360(cpaBrg + sc.side * 90 + sc.skew);
    const speed = pin.speed != null ? pin.speed : cls.speedMin + speedRoll * (cls.speedMax - cls.speedMin);
    const p = vec(cpaBrg, cpaDist);
    const c = vec(course, back);
    const w = {
      seed,
      rnd,
      t: 0,
      over: null,
      scopeUp: false,
      detection: 0,
      lookouts: 1, // how sharp her lookouts are: 0 = never spot the scope
      spotting: 1, // how easy the weather and light make it for them
      tubes: OWN.tubes,
      own: { x: 0, y: 0, heading: 0, speed: 2, orderedCourse: 0, orderedSpeed: 2, track: [{ x: 0, y: 0 }] },
      target: {
        cls,
        x: p.x - c.x,
        y: p.y - c.y,
        course,
        speed,
        orderedCourse: course,
        orderedSpeed: speed,
        baseCourse: course,
        topSpeed: cls.maxSpeed,
        hp: cls.hp,
        state: 'steaming', // steaming | sinking | sunk
        sink: 0,
        sinkTime: 90,
        alerted: false,
        nextZig: Infinity,
        zigSign: 1,
        hits: [],
        track: [],
      },
      tdc: { has: false, x: 0, y: 0, course: 0, speed: 0 },
      obs: [],
      torps: [],
      shots: [],
      events: [],
      _trackT: 0,
    };
    w.target.track.push({ x: w.target.x, y: w.target.y });
    return w;
  }

  const emit = (w, kind, text) => w.events.push({ t: w.t, kind, text });

  function alertTarget(w, why) {
    const g = w.target;
    if (g.alerted || g.state !== 'steaming') return;
    g.alerted = true;
    // Turn away from the side the submarine is on, and pile on the revs.
    const rel = norm180(bearing(g, w.own) - g.course);
    g.baseCourse = norm360(g.course + (rel >= 0 ? -55 : 55));
    g.orderedCourse = g.baseCourse;
    g.orderedSpeed = g.topSpeed;
    g.nextZig = w.t + 150 + w.rnd() * 120;
    emit(w, 'warn', why || 'Sound: target screws speeding up. She may have seen the scope.');
  }

  function stepTarget(w, h) {
    const g = w.target;
    if (g.state === 'sunk') return;
    if (g.state === 'sinking') {
      g.orderedSpeed = 0;
      g.sink = Math.min(1, g.sink + h / g.sinkTime);
      if (g.sink >= 1) {
        g.state = 'sunk';
        emit(w, 'good', 'Sound: breaking-up noises. She is gone.');
      }
    } else if (g.alerted && w.t >= g.nextZig) {
      g.zigSign = -g.zigSign;
      g.orderedCourse = norm360(g.baseCourse + g.zigSign * 25);
      g.nextZig = w.t + 150 + w.rnd() * 120;
    }
    const dh = norm180(g.orderedCourse - g.course);
    g.course = norm360(g.course + clamp(dh, -1.2 * h, 1.2 * h));
    const acc = g.state === 'sinking' ? 0.15 : 0.05;
    g.speed += clamp(g.orderedSpeed - g.speed, -acc * h, acc * h);
    const v = vec(g.course, g.speed * KT * h);
    g.x += v.x;
    g.y += v.y;
  }

  function stepTorpedoes(w, h) {
    const g = w.target;
    const L = g.cls.length / 2;
    const B = g.cls.beam / 2;
    for (const tp of w.torps) {
      if (tp.state !== 'running' && tp.state !== 'missed') continue;
      const d = TORP.speedKt * KT * h;
      const v = vec(tp.course, d);
      tp.x += v.x;
      tp.y += v.y;
      tp.run += d;
      if (g.state !== 'sunk') {
        const hd = vec(g.course);
        const dx = tp.x - g.x;
        const dy = tp.y - g.y;
        const a = dx * hd.x + dy * hd.y; // yards forward of amidships
        const b = dx * hd.y - dy * hd.x; // yards to starboard of the centreline
        if (tp.state === 'running') {
          if (Math.abs(a) <= L && Math.abs(b) <= B) {
            if (tp.run < TORP.arm) {
              tp.state = 'dud';
              emit(w, 'warn', `Torpedo ${tp.id} struck before arming. Dud.`);
            } else {
              tp.state = 'hit';
              g.hits.push({ a, side: tp.prevB != null && tp.prevB < 0 ? -1 : 1, t: w.t });
              g.hp -= 1;
              if (g.state === 'steaming') {
                if (g.hp <= 0) {
                  g.state = 'sinking';
                  g.sinkTime = 60 + w.rnd() * 60;
                  emit(w, 'good', `Torpedo ${tp.id} HIT! She is breaking up.`);
                } else {
                  g.topSpeed = Math.max(2, g.speed * 0.5);
                  emit(w, 'good', `Torpedo ${tp.id} HIT! Target damaged and slowing.`);
                  if (g.alerted) g.orderedSpeed = g.topSpeed;
                  else alertTarget(w, 'Sound: she is turning away.');
                }
              } else {
                emit(w, 'good', `Torpedo ${tp.id} HIT!`);
              }
            }
          } else if (tp.prevB != null && Math.sign(b) !== Math.sign(tp.prevB)) {
            // Crossed her track without touching her: call it ahead or astern.
            tp.state = 'missed';
            const by = Math.round((Math.abs(a) - L) / 10) * 10;
            emit(w, 'bad', `Torpedo ${tp.id} missed ${a > 0 ? 'ahead' : 'astern'} by about ${Math.max(by, 10)} yards.`);
          }
        }
        tp.prevB = b;
      }
      if (tp.run >= TORP.range && (tp.state === 'running' || tp.state === 'missed')) {
        if (tp.state === 'running') emit(w, 'bad', `Torpedo ${tp.id} ran out its range. Miss.`);
        tp.state = 'spent';
      }
    }
  }

  function substep(w, h) {
    w.t += h;
    const o = w.own;
    const tr = OWN.turnRate * Math.min(1, 0.25 + o.speed / 4);
    o.heading = norm360(o.heading + clamp(norm180(o.orderedCourse - o.heading), -tr * h, tr * h));
    o.speed += clamp(o.orderedSpeed - o.speed, -OWN.accel * h, OWN.accel * h);
    const ov = vec(o.heading, o.speed * KT * h);
    o.x += ov.x;
    o.y += ov.y;

    stepTarget(w, h);

    // A periscope is a stick with a feather of spray. The closer she is, and the
    // faster we are going, the sooner a lookout picks it up.
    const g = w.target;
    if (w.scopeUp && g.state === 'steaming' && !g.alerted) {
      const r = Math.max(300, dist(o, g));
      w.detection += w.lookouts * w.spotting * 0.012 * Math.pow(1500 / r, 2) * (1 + o.speed / 4) * h;
      if (w.detection >= 1) {
        w.detection = 1;
        alertTarget(w);
      }
    }

    // Position keeper: carry the estimated target forward on the set course and speed.
    if (w.tdc.has) {
      const tv = vec(w.tdc.course, w.tdc.speed * KT * h);
      w.tdc.x += tv.x;
      w.tdc.y += tv.y;
    }

    stepTorpedoes(w, h);

    w._trackT += h;
    if (w._trackT >= 10) {
      w._trackT = 0;
      o.track.push({ x: o.x, y: o.y });
      if (g.state !== 'sunk') g.track.push({ x: g.x, y: g.y });
    }

    if (!w.over) {
      const live = w.torps.some((t) => t.state === 'running');
      if (g.state === 'sunk') w.over = 'sunk';
      else if (g.state === 'steaming' && w.tubes === 0 && !live) w.over = 'expended';
      else if (g.state === 'steaming' && !live && dist(o, g) > 11000) w.over = 'escaped';
    }
  }

  function step(w, dt) {
    let rem = dt;
    while (rem > 1e-9) {
      const h = Math.min(0.2, rem);
      substep(w, h);
      rem -= h;
    }
  }

  // A periscope observation. Range is null for a bearing-only look. Returns the
  // "TDC check": how far the observation is from where the TDC had the target.
  function addObservation(w, brg, range, aob) {
    const o = w.own;
    const obs = { t: w.t, ox: o.x, oy: o.y, bearing: brg, range, aob, used: true };
    if (range != null) {
      const v = vec(brg, range);
      obs.x = o.x + v.x;
      obs.y = o.y + v.y;
    }
    let check = null;
    if (w.tdc.has) {
      check = {
        dBrg: norm180(brg - bearing(o, w.tdc)),
        dRng: range != null ? range - dist(o, w.tdc) : null,
      };
    }
    const r = range != null ? range : w.tdc.has ? dist(o, w.tdc) : null;
    if (r != null) {
      const v = vec(brg, r);
      w.tdc.x = o.x + v.x;
      w.tdc.y = o.y + v.y;
      w.tdc.has = true;
    }
    w.obs.push(obs);
    return { obs, check };
  }

  function solution(w) {
    if (!w.tdc.has) return { valid: false, reason: 'no target data' };
    return solve(w.own, w.own.heading, w.tdc, w.tdc.course, w.tdc.speed);
  }

  function fire(w, offset = 0) {
    if (w.tubes <= 0) return { ok: false, reason: 'all tubes empty' };
    const s = solution(w);
    if (!s.valid) return { ok: false, reason: s.reason };
    const id = OWN.tubes - w.tubes + 1;
    w.tubes -= 1;
    const course = norm360(s.torpCourse + offset);
    w.torps.push({ id, x: w.own.x, y: w.own.y, x0: w.own.x, y0: w.own.y, course, run: 0, state: 'running', prevB: null });
    w.shots.push({
      id,
      t: w.t,
      gyro: norm180(s.gyro + offset),
      run: s.run,
      tdcCourse: w.tdc.course,
      tdcSpeed: w.tdc.speed,
      tdcRange: dist(w.own, w.tdc),
      tdcBearing: bearing(w.own, w.tdc),
      trueCourse: w.target.course,
      trueSpeed: w.target.speed,
      trueRange: dist(w.own, w.target),
      trueBearing: bearing(w.own, w.target),
    });
    return { ok: true, id, sol: s };
  }

  // The sound operator can always give a bearing, just not a very good one.
  function soundBearing(w) {
    const noise = (w.rnd() + w.rnd() + w.rnd() - 1.5) * 4;
    return norm360(bearing(w.own, w.target) + noise);
  }

  return {
    KT, D2R, TORP, OWN, GYRO_LIMIT,
    norm360, norm180, clamp, vec, bearing, dist,
    courseFromAob, aobFromCourse,
    solve, fitTrack, newWorld, step, addObservation, solution, fire, soundBearing,
  };
});
