'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Sim = require('../js/sim.js');
require('../js/ships.js');
const { CLASSES } = globalThis.Ships;

test('course and angle on the bow are inverses', () => {
  // Target due north of us steaming east: we are to the south, on her right
  // hand, so we see starboard 90. Steaming west, port 90.
  assert.strictEqual(Sim.aobFromCourse(0, 90), 90);
  assert.strictEqual(Sim.aobFromCourse(0, 270), -90);
  assert.strictEqual(Sim.courseFromAob(0, 0), 180); // bow on: coming straight at us
  for (const [b, a] of [[47, 35], [300, -120], [181, 179]]) {
    assert.ok(Math.abs(Sim.aobFromCourse(b, Sim.courseFromAob(b, a)) - a) < 1e-9);
  }
});

test('solver leads a crossing target and the lead is the textbook angle', () => {
  // Target 1,500 yd due north, crossing left to right at 10 kt, 90 track.
  const s = Sim.solve({ x: 0, y: 0 }, 0, { x: 0, y: 1500 }, 90, 10);
  // Impact point is ahead of her, so the torpedo track is not exactly 90, but
  // the sine rule must hold: sin(lead) = (Vt / Vtorp) * sin(angle at target).
  const lead = s.gyro;
  assert.ok(lead > 11 && lead < 13.5, `lead ${lead}`);
  const d = Sim.dist(s.impact, { x: 0, y: 1500 });
  assert.ok(Math.abs(d - 10 * Sim.KT * s.t) < 1e-6);
  assert.ok(Math.abs(s.run - 46 * Sim.KT * s.t) < 1e-6);
  assert.strictEqual(s.trackSide, 'S'); // she heads east, we are south: starboard side
});

test('a perfect solution hits, on every scenario seed', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const w = Sim.newWorld(seed, CLASSES);
    // Close the range by letting her come on, then hand the TDC the truth.
    let guard = 0;
    while (guard++ < 4000) {
      Sim.step(w, 1);
      w.own.orderedCourse = Sim.bearing(w.own, w.target);
      w.tdc = { has: true, x: w.target.x, y: w.target.y, course: w.target.course, speed: w.target.speed };
      if (Sim.solution(w).valid && Sim.dist(w.own, w.target) < 2500) break;
    }
    const r = Sim.fire(w, 0);
    assert.ok(r.ok, `seed ${seed}: ${r.reason}`);
    Sim.step(w, r.sol.t + 5);
    assert.strictEqual(w.torps[0].state, 'hit', `seed ${seed}`);
    assert.strictEqual(w.target.hits.length, 1);
  }
});

test('a bad speed estimate misses astern or ahead as expected', () => {
  const w = Sim.newWorld(7, CLASSES);
  const g = w.target;
  Object.assign(g, { x: -600, y: 1500, course: 90, speed: 10, orderedCourse: 90, orderedSpeed: 10 });
  w.tdc = { has: true, x: g.x, y: g.y, course: 90, speed: 4 }; // far too slow
  assert.ok(Sim.fire(w, 0).ok);
  Sim.step(w, 120);
  assert.match(w.events.map((e) => e.text).join('|'), /missed astern/);
});

test('plot fit recovers course and speed from clean fixes', () => {
  const w = Sim.newWorld(3, CLASSES);
  for (let i = 0; i < 4; i++) {
    Sim.addObservation(w, Sim.bearing(w.own, w.target), Sim.dist(w.own, w.target), 0);
    Sim.step(w, 60);
  }
  const f = Sim.fitTrack(w.obs);
  assert.ok(Math.abs(Sim.norm180(f.course - w.target.course)) < 0.01);
  assert.ok(Math.abs(f.speed - w.target.speed) < 0.01);
});

test('leaving the scope up eventually alerts the target', () => {
  const w = Sim.newWorld(11, CLASSES);
  const c0 = w.target.course;
  w.scopeUp = true;
  Sim.step(w, 1500);
  assert.ok(w.target.alerted);
  assert.ok(Math.abs(Sim.norm180(w.target.baseCourse - c0)) > 50);
});

test('lookout alertness scales how long the scope can stay up', () => {
  const exposureToAlert = (lookouts) => {
    const w = Sim.newWorld(11, CLASSES);
    w.lookouts = lookouts;
    w.scopeUp = true;
    for (let t = 0; t < 2400; t++) { Sim.step(w, 1); if (w.target.alerted) return t; }
    return Infinity;
  };
  assert.strictEqual(exposureToAlert(0), Infinity);
  assert.ok(exposureToAlert(0.35) > exposureToAlert(1));
  assert.ok(exposureToAlert(1) > exposureToAlert(2.2));
});

test('poor light and weather make the scope harder to spot', () => {
  const exposureToAlert = (spotting) => {
    const w = Sim.newWorld(11, CLASSES);
    w.spotting = spotting;
    w.scopeUp = true;
    for (let t = 0; t < 4800; t++) { Sim.step(w, 1); if (w.target.alerted) return t; }
    return Infinity;
  };
  assert.strictEqual(Sim.newWorld(11, CLASSES).spotting, 1);
  assert.ok(exposureToAlert(0.35) > exposureToAlert(1));
  assert.ok(exposureToAlert(1) > exposureToAlert(1.1));
});

test('a pinned scenario is exactly what was asked for', () => {
  const w = Sim.newWorld(1, CLASSES, { scenario: { cls: 'freighter', cpaBrg: 20, cpaDist: 1500, side: 1, skew: 0, back: 3500, speed: 9 } });
  assert.strictEqual(w.target.cls.id, 'freighter');
  assert.strictEqual(w.target.course, 110);
  assert.strictEqual(w.target.speed, 9);
  assert.ok(Math.abs(Sim.dist(w.own, w.target) - Math.hypot(1500, 3500)) < 1e-6);
});

test('scenarios start in sight and pass within reach', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const w = Sim.newWorld(seed, CLASSES);
    const r0 = Sim.dist(w.own, w.target);
    assert.ok(r0 > 4500 && r0 < 8500, `seed ${seed} start range ${r0}`);
    let min = Infinity;
    w.own.orderedSpeed = 0; w.own.speed = 0;
    for (let i = 0; i < 2400; i++) { Sim.step(w, 1); min = Math.min(min, Sim.dist(w.own, w.target)); }
    assert.ok(min < 3600, `seed ${seed} closest ${min}`);
  }
});
