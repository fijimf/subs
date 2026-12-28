'use strict';
// The coach: a walk-through of one complete attack. Each step watches the game
// state and moves on by itself when the player has done the thing, so "am I
// doing this right?" always has an answer. Text in [[double brackets]] is
// rendered as a key cap.
(function (root) {
  const S = root.Sim;

  // An obliging freighter: crosses ahead left to right, passing about 1,500
  // yards off, showing a broad enough bow angle to be recognisable.
  const SCENARIO = { cls: 'freighter', cpaBrg: 20, cpaDist: 1500, side: 1, skew: 0, back: 3500, speed: 9 };
  const BRG_TOL = 1; // degrees
  const RNG_TOL = 0.08; // fraction of true range
  const GAP = 80; // seconds between looks
  const RUN_GOAL = 2200; // yards

  const isGood = (o) => o.range != null && o.used && Math.abs(o.brgErr) <= BRG_TOL && Math.abs(o.rngErr) <= RNG_TOL;

  // Good fixes, counting marks taken within a minute of each other as one look.
  function goodFixes(w) {
    const out = [];
    for (const o of w.obs) {
      if (isGood(o) && (!out.length || o.t - out[out.length - 1].t >= 60)) out.push(o);
    }
    return out;
  }

  // What is still wrong with the periscope set-up, or null if it is ready to mark.
  function setup(c) {
    if (!c.w.scopeUp) return 'Up scope: [[P]].';
    const side = c.off > 0 ? 'right' : 'left';
    const key = c.off > 0 ? '→' : '←';
    if (Math.abs(c.off) > c.scope.fov / 2) return `She is out of view to the ${side}. Swing ${side} with [[${key}]].`;
    if (c.scope.power !== 6) return 'Go to high power: [[Z]].';
    if (Math.abs(c.off) > 0.5) return `Put the vertical wire on the middle of the ship. She is ${Math.abs(c.off).toFixed(1)}° to the ${side}: [[${key}]].`;
    if (c.cls !== c.w.target.cls) return 'The recognition manual is set to the wrong class, so the range will be wrong.';
    if (!c.scope.stadOn) return 'Stadimeter on: [[S]].';
    const e = c.stad == null ? Infinity : (c.stad - c.rng) / c.rng;
    if (e > 0.06) return 'The ghost is too low. Raise it with [[↑]] until its waterline touches the tip of the real mast.';
    if (e < -0.06) return 'The ghost is too high. Lower it with [[↓]].';
    return null;
  }

  const look = (need) => ({
    time: 1,
    target: '#bMark',
    status: (c) => {
      if (c.good.length >= need) return c.w.scopeUp ? 'Good fix. Now down scope: [[P]].' : '';
      return setup(c) || 'That is a good set-up. Mark: [[Space]].';
    },
    done: (c) => c.good.length >= need && !c.w.scopeUp,
  });

  const wait = (need) => ({
    target: '#timeScale',
    status: (c) => {
      const left = Math.ceil(GAP - (c.w.t - c.lastGood));
      return c.timeScale === 0 ? 'The clock is paused. Press 1× or faster.' : `${Math.max(left, 0)} seconds to go.`;
    },
    done: (c) => c.good.length >= need && c.w.t - c.lastGood >= GAP,
  });

  const STEPS = [
    {
      title: 'Welcome aboard',
      manual: true,
      time: 0,
      body: 'You are the approach officer of a submarine lying stopped at periscope depth. A freighter is coming. To hit her you need her bearing, range, course and speed. This walks you through one attack. Her lookouts are asleep, and the clock is stopped until you have met the instruments.',
    },
    {
      title: 'Up scope',
      target: '#bScope',
      body: 'Press [[P]] to raise the periscope. The round view on the left is what you see through it.',
      done: (c) => c.w.scopeUp,
    },
    {
      title: 'Find her',
      target: '#scope',
      body: (c) => `Sound puts her near bearing ${String(Math.round(c.brg / 5) * 5).padStart(3, '0')}°. Hold [[←]] or [[→]], or drag the view, to swing the scope. Add [[Shift]] to swing faster. The ring across the top of the lens shows the bearing you are looking down. Find the dark shape on the horizon and bring it near the vertical wire.`,
      status: (c) => {
        if (!c.w.scopeUp) return 'Up scope: [[P]].';
        if (Math.abs(c.off) <= c.scope.fov / 2) return 'There she is. Bring her to the wire.';
        return `You are looking down ${String(Math.round(c.scope.bearing)).padStart(3, '0')}°. She is to the ${c.off > 0 ? 'right: [[→]]' : 'left: [[←]]'}.`;
      },
      done: (c) => c.w.scopeUp && Math.abs(c.off) < 2.5,
    },
    {
      title: 'High power',
      target: '#bPower',
      body: 'Press [[Z]] for 6× magnification. The view narrows from 32° to 8°, so she looks four times bigger. Then use [[←]] [[→]] to put the vertical wire on the middle of the ship.',
      status: (c) => {
        if (c.scope.power !== 6) return '';
        if (Math.abs(c.off) > 0.5) return `She is ${Math.abs(c.off).toFixed(1)}° to the ${c.off > 0 ? 'right: [[→]]' : 'left: [[←]]'}.`;
        return '';
      },
      done: (c) => c.w.scopeUp && c.scope.power === 6 && Math.abs(c.off) <= 0.5,
    },
    {
      title: 'What is she?',
      target: '#classTabs',
      body: 'Range comes from her masthead height, so you must know what she is. Under the scope is the recognition manual. Click through the four classes and compare with what you see: how many funnels, where the funnel sits, how tall the masts are. Leave it on the one that matches.',
      done: (c) => c.cls === c.w.target.cls,
    },
    {
      title: 'Range',
      target: '#bStad',
      body: 'Press [[S]] for the stadimeter. A ghost copy of the ship appears above the real one. Press [[↑]] and [[↓]] (or scroll) until the ghost’s waterline sits exactly on the tip of the real mast. The Stadimeter read-out under the scope is then her range.',
      status: (c) => setup(c) || '',
      done: (c) => setup(c) === null,
    },
    {
      title: 'Mark!',
      target: '#bMark',
      body: 'Wire on her, range set: press [[Space]] to mark. That records bearing and range together, drops a fix on the plot, and tells the TDC where she is.',
      status: (c) => setup(c) || 'Ready. Mark: [[Space]].',
      done: (c) => c.good.length >= 1,
    },
    {
      title: 'Angle on the bow',
      target: '#aob',
      body: 'Now her course. Angle on the bow is how far off her bow you are, as seen from her bridge. If her bow points right, you are looking at her starboard side. Drag the slider under the manual until its picture matches the periscope, then press Course from AoB → TDC.',
      status: (c) => {
        const err = Math.abs(S.norm180(c.aob - c.taob));
        if (c.aob * c.taob < 0) return `Wrong side. Her bow points ${c.taob > 0 ? 'right' : 'left'}, so this is her ${c.taob > 0 ? 'starboard' : 'port'} side.`;
        if (err > 15) return c.aob > c.taob === c.taob > 0 ? 'Too broad. She is pointing more nearly at you than that.' : 'Too fine. You can see more of her side than that.';
        return c.flags.aobSent ? '' : 'That looks right. Press Course from AoB → TDC.';
      },
      done: (c) => c.flags.aobSent > 0 && Math.abs(S.norm180(c.w.tdc.course - c.w.target.course)) <= 15,
    },
    {
      title: 'Down scope',
      time: 1,
      target: '#bScope',
      body: 'Press [[P]] to lower the scope. On a real contact, every second it is up fills the Scope exposure bar at the top, and if she spots you she turns and runs. Make it a habit: look, mark, down. The clock is running now.',
      done: (c) => !c.w.scopeUp,
    },
    Object.assign(wait(1), {
      title: 'Let her run',
      body: 'One fix says where she is. Her speed comes from how far she moves between fixes, so they must be well apart. Speed up time with [[]]] or the 4× and 8× buttons at the top, and let 80 seconds go by.',
    }),
    Object.assign(look(2), {
      title: 'Second look',
      body: 'Up scope, wire on the middle of the ship, then reset the stadimeter: she is closer now, so the ghost must go higher. Mark, then down scope. The Conn log will show a TDC check: how far she was from where the TDC expected her.',
    }),
    Object.assign(wait(2), {
      title: 'Let her run again',
      body: 'Two fixes make a line. A third shows whether the line is any good. Speed up time and let another 80 seconds go by.',
    }),
    Object.assign(look(3), {
      title: 'Third look',
      body: 'Same again: up scope, wire on the middle of the ship, stadimeter, mark, down scope.',
    }),
    {
      title: 'Work the plot',
      target: '#bPlotTdc',
      body: 'Look at the plot in the middle. The dashed line through your fixes is her track, and its course and speed are shown underneath. Press Plot → TDC to set them on the computer.',
      done: (c) => c.flags.plotSent > 0,
    },
    {
      title: 'Close the range',
      target: '#timeScale',
      body: 'The TDC now carries her forward by itself (blue on the plot) and aims the torpedo (red). Gyro angle is the turn the torpedo makes after leaving the tube. Torpedo run is how far it has to go, and shorter is better. Speed up time and let her come on until the run is under 2,200 yards.',
      status: (c) => {
        if (c.timeScale === 0) return 'The clock is paused. Press 1× or faster.';
        if (!c.sol || !c.sol.impact) return 'No solution yet.';
        return `Torpedo run is ${Math.round(c.sol.run).toLocaleString('en-US')} yards.`;
      },
      done: (c) => c.sol && c.sol.valid && (c.sol.run < RUN_GOAL || c.opening),
    },
    {
      title: 'Final look and shoot',
      time: 1,
      target: '#bFire',
      body: 'Take one last look to freshen the solution: up scope, wire on, stadimeter, mark. Then press [[F]] to fire. Fire three: after the first, set Spread offset to +1 and fire, then to −1 and fire. The fan covers small errors. She needs two hits.',
      status: (c) => {
        if (c.w.t - c.lastGood > 25) return setup(c) || 'Good set-up. Mark: [[Space]].';
        return c.sol && c.sol.valid ? 'Solution is fresh. Fire: [[F]].' : `No shot: ${c.sol ? c.sol.reason : 'no solution'}.`;
      },
      done: (c) => c.w.torps.length >= 1,
    },
    {
      title: 'Torpedoes running',
      body: 'The Conn log gives each run time. You can keep shooting while they run: change Spread offset between shots. Keep the scope on her and watch.',
      status: (c) => {
        const n = c.w.torps.filter((t) => t.state === 'running').length;
        return `${n} in the water, ${c.w.tubes} tubes left.`;
      },
      done: (c) => c.w.torps.length >= 1 && !c.w.torps.some((t) => t.state === 'running'),
    },
    {
      title: 'Result',
      manual: true,
      nextLabel: 'New contact',
      body: (c) => {
        const g = c.w.target;
        if (g.state !== 'steaming') return 'She is going down. That is a whole attack: find, identify, range, track, shoot. Real contacts are less obliging. Pick how sharp her lookouts are with the Lookouts menu at the top, then press New contact. From now on, watch the Scope exposure bar.';
        if (g.hits.length) return c.w.tubes ? 'A hit, but she is still afloat and you have tubes left. Take a fresh mark and shoot again.' : 'A hit, but she is still afloat and the tubes are empty. Press Restart to try again.';
        return 'A miss. The Conn log says which way: astern means she was faster than your solution, ahead means slower. The plot now shows her real track in purple against your fixes. ' + (c.w.tubes ? 'You have tubes left: take a fresh mark and shoot again.' : 'Press Restart to try again.');
      },
    },
  ];

  function create(api) {
    const el = (id) => document.getElementById(id);
    let active = false;
    let i = 0;
    let seen = 0;
    let note = '';
    let noteUntil = 0;
    let lastBody = null;
    let lastStatus = null;
    let lit = null;

    function fill(node, text) {
      node.textContent = '';
      text.split(/\[\[(.+?)\]\]/).forEach((part, n) => {
        if (n % 2) {
          const k = document.createElement('kbd');
          k.textContent = part;
          node.append(k);
        } else if (part) node.append(part);
      });
    }

    function context() {
      const w = api.world;
      const o = w.own;
      const g = w.target;
      const brg = S.bearing(o, g);
      const good = goodFixes(w);
      const hd = S.vec(g.course);
      return {
        w,
        scope: api.scope,
        cls: api.cls,
        aob: api.aob,
        flags: api.flags,
        sol: api.sol,
        timeScale: api.timeScale,
        brg,
        rng: S.dist(o, g),
        taob: S.aobFromCourse(brg, g.course),
        off: S.norm180(brg - api.scope.bearing), // + means she is right of the wire
        stad: api.scope.stadOn ? api.scope.stadRange(api.cls.mastFt) : null,
        good,
        lastGood: good.length ? good[good.length - 1].t : -Infinity,
        opening: hd.x * (g.x - o.x) + hd.y * (g.y - o.y) > 0,
      };
    }

    function show(n) {
      i = n;
      const s = STEPS[i];
      el('coachCount').textContent = `Step ${i + 1} of ${STEPS.length}`;
      el('coachTitle').textContent = s.title;
      el('coachNext').hidden = !s.manual;
      el('coachNext').textContent = s.nextLabel || 'Next';
      el('coachSkip').hidden = !!s.manual;
      lastBody = lastStatus = null;
      note = '';
      if (s.time != null) api.setTimeScale(s.time);
      if (lit) lit.classList.remove('coachTarget');
      lit = s.target ? document.querySelector(s.target) : null;
      if (lit) lit.classList.add('coachTarget');
    }

    function update(nowMs) {
      if (!active) return;
      const w = api.world;
      // Police new marks, so one bad fix does not quietly wreck the plot.
      while (seen < w.obs.length) {
        const o = w.obs[seen++];
        if (o.range == null) {
          note = 'That mark had no range, so it only drew a bearing line. Turn the stadimeter on with [[S]] and mark again.';
        } else if (!isGood(o)) {
          o.used = false;
          api.refit();
          const what = Math.abs(o.brgErr) > BRG_TOL
            ? `the wire was ${Math.abs(o.brgErr).toFixed(1)}° off her`
            : `the range was ${Math.round(Math.abs(o.rngErr) * 100)}% ${o.rngErr > 0 ? 'long' : 'short'}`;
          note = `That mark was out (${what}), so it has been struck off the plot. Set up again and re-mark.`;
        } else {
          note = '';
        }
        noteUntil = nowMs + 7000;
      }
      const c = context();
      const s = STEPS[i];
      const body = typeof s.body === 'function' ? s.body(c) : s.body;
      if (body !== lastBody) fill(el('coachBody'), (lastBody = body));
      const status = note && nowMs < noteUntil ? note : s.status ? s.status(c) : '';
      if (status !== lastStatus) fill(el('coachStatus'), (lastStatus = status));
      if (!s.manual && s.done(c) && i < STEPS.length - 1) show(i + 1);
    }

    el('coachNext').addEventListener('click', () => {
      if (i === STEPS.length - 1) api.finish();
      else show(i + 1);
    });
    el('coachSkip').addEventListener('click', () => { if (i < STEPS.length - 1) show(i + 1); });
    el('coachRestart').addEventListener('click', () => api.restart());
    el('coachExit').addEventListener('click', () => api.exit());

    return {
      get active() { return active; },
      get step() { return i; },
      start() { active = true; seen = 0; show(0); },
      stop() {
        active = false;
        if (lit) lit.classList.remove('coachTarget');
        lit = null;
      },
      update,
    };
  }

  root.Tutorial = { SCENARIO, STEPS, create };
})(typeof globalThis !== 'undefined' ? globalThis : this);
