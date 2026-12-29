'use strict';
// Development harness for looking at the graphics. Not loaded by the game.
// In the browser console:
//   const s = document.createElement('script'); s.src = 'tools/harness.js'; document.head.append(s);
// then:
//   shot('dusk', 6, 1200, 60, { cls: 'freighter', sun: 55 })   // pose the target in the periscope
//   sheet('freighter', 70, 8.5, 100)                           // one ship, big, on a plain card
//   listen()                                                   // play every sound in turn
(function () {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__errs = [];
  window.addEventListener('error', (e) => window.__errs.push(e.message));

  // preset id, power (1.5 or 6), range in yards, signed angle on the bow.
  // opts: cls, brg, off (scope offset, degrees), sun, wind, speed, stad, drops, hit, sink, wait
  window.shot = async (preset, power, range, aob, opts = {}) => {
    const w = game.world;
    const sc = game.scope;
    const t = w.target;
    const sel = document.getElementById('conditions');
    sel.value = preset;
    sel.dispatchEvent(new Event('change'));
    if (opts.cls) t.cls = Ships.CLASSES.find((c) => c.id === opts.cls);
    const brg = opts.brg != null ? opts.brg : 50;
    const v = Sim.vec(brg, range);
    t.x = w.own.x + v.x;
    t.y = w.own.y + v.y;
    t.course = t.orderedCourse = Sim.courseFromAob(brg, aob);
    t.speed = t.orderedSpeed = opts.speed != null ? opts.speed : 10;
    if (opts.sun != null || opts.wind != null) {
      const c = Weather.roll(w.seed, preset);
      if (opts.sun != null) c.sunBrg = opts.sun;
      if (opts.wind != null) c.windBrg = opts.wind;
      sc.setConditions(c);
    }
    t.hits = opts.hit ? [{ a: 10, side: Math.sign(aob) || 1, t: w.t - (opts.hit === true ? 2.5 : opts.hit) }] : [];
    t.sink = opts.sink || 0;
    w.scopeUp = true;
    sc.rise = 1;
    sc.power = power;
    sc.stadOn = !!opts.stad;
    sc.bearing = brg + (opts.off || 0);
    if (!opts.drops) sc.drops = [];
    document.querySelector('#timeScale [data-ts="0"]').click();
    await wait(opts.wait || 500);
    return JSON.stringify({ size: sc.size, errs: window.__errs });
  };

  window.sheet = (cls, aob, s, sunRel, preset = 'clear') => {
    let c = document.getElementById('dbg');
    if (!c) {
      c = document.createElement('canvas');
      c.id = 'dbg';
      c.width = 1400;
      c.height = 520;
      c.style.cssText = 'position:fixed;left:0;top:0;z-index:99;width:1400px;height:520px';
      c.addEventListener('click', () => c.remove());
      document.body.append(c);
    }
    const ctx = c.getContext('2d');
    const p = Weather.PRESETS[preset];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = Weather.css(p.sky.horizon);
    ctx.fillRect(0, 0, 1400, 520);
    ctx.fillStyle = Weather.css(p.sea.far);
    ctx.fillRect(0, 430, 1400, 90);
    const k = Math.cos((p.sun.elev * Math.PI) / 180);
    const r = (sunRel * Math.PI) / 180;
    Ships.draw(ctx, Ships.CLASSES.find((x) => x.id === cls), aob, 700, 430, s, {
      haze: 0.02, hazeColor: p.sky.horizon, detail: true, speed: 10, t: 1,
      light: { amb: p.light.amb, sun: p.light.sun, dir: [Math.cos(r) * k, Math.sin(r) * k] },
    });
  };

  // Play each sound in turn, two seconds apart (click the page first so audio is allowed).
  window.listen = async () => {
    const list = [['hoist', true], ['hoist', false], ['fire'], ['whine'], ['tick', 0], ['tick', 1], ['explosion', 1], ['explosion', 0.5], ['dud'], ['heartbeat', 0.3], ['heartbeat', 1]];
    for (const [name, ...args] of list) {
      console.log(name, ...args);
      Sound.play(name, ...args);
      await wait(name === 'whine' ? 8000 : name === 'explosion' ? 5000 : 2000);
    }
  };

  // Average milliseconds per frame over n frames.
  window.frameTime = (n = 60) => new Promise((res) => {
    let i = 0;
    const t0 = performance.now();
    const f = () => (++i < n ? requestAnimationFrame(f) : res(((performance.now() - t0) / n).toFixed(1)));
    requestAnimationFrame(f);
  });
})();
