'use strict';
// Glue: owns the game loop, the controls, and the read-outs.
(function () {
  const S = Sim;
  const $ = (id) => document.getElementById(id);

  const deg = (d) => String(Math.round(S.norm360(d)) % 360).padStart(3, '0') + '°';
  const deg1 = (d) => (Math.round(S.norm360(d) * 10) / 10 % 360).toFixed(1).padStart(5, '0') + '°';
  const yd = (n) => Math.round(n).toLocaleString('en-US') + ' yd';
  const signed = (n, dp = 0) => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(dp);
  const clock = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const aobText = (a) => {
    const r = Math.round(Math.abs(a));
    if (r === 0) return 'Bow on';
    if (r === 180) return 'Stern on';
    return `${a > 0 ? 'Starboard' : 'Port'} ${r}°`;
  };

  const scope = new Periscope($('scope'));
  const plot = new Plot($('plot'));
  const manual = $('manual');

  let world;
  let timeScale = 1;
  let aob = 30; // the approach officer's call, signed: + starboard
  let cls = Ships.CLASSES[0]; // the class the stadimeter is set up for
  let spread = 0;
  let fit = null;
  let sol = null;
  let debriefed = false;
  const flags = { aobSent: 0, plotSent: 0 }; // things the tutorial needs to know happened
  let coach = null;

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* private mode */ } },
  };
  const lookoutsEl = $('lookouts');
  if (store.get('fc.lookouts') != null) lookoutsEl.value = store.get('fc.lookouts');
  const lookoutRate = () => Number(lookoutsEl.value);

  // Sound: on by default, with the choice and the level remembered.
  const soundBtn = $('bAudio'); // not bSound: that one asks the sound operator for a bearing
  const volEl = $('volume');
  function syncSound() {
    soundBtn.textContent = Sound.muted ? 'Audio off' : 'Audio on';
    soundBtn.setAttribute('aria-pressed', String(!Sound.muted));
    volEl.disabled = Sound.muted;
  }
  function toggleSound() {
    Sound.setMuted(!Sound.muted);
    store.set('fc.muted', Sound.muted ? '1' : '0');
    syncSound();
  }
  if (!Sound.available) $('soundBox').hidden = true;
  if (store.get('fc.volume') != null) volEl.value = store.get('fc.volume');
  Sound.setVolume(volEl.value);
  Sound.setMuted(store.get('fc.muted') === '1');
  syncSound();
  soundBtn.addEventListener('click', () => { soundBtn.blur(); toggleSound(); });
  volEl.addEventListener('input', () => { Sound.setVolume(volEl.value); store.set('fc.volume', volEl.value); });
  volEl.addEventListener('change', () => volEl.blur());

  const condEl = $('conditions');
  for (const p of Object.values(Weather.PRESETS)) condEl.append(new Option(p.name, p.id));
  // Roll the weather for this contact (or take the one chosen) and tell the scope and the sim.
  function setConditions(seed, forced, announce) {
    const c = Weather.roll(seed, forced || condEl.value);
    scope.setConditions(c);
    world.spotting = c.preset.spot;
    if (announce) log(`Weather: ${c.preset.blurb.charAt(0).toLowerCase()}${c.preset.blurb.slice(1)}.`, 'dim');
  }
  condEl.addEventListener('change', () => { condEl.blur(); setConditions(world.seed, null, true); });

  // ---- log -------------------------------------------------------------
  const logEl = $('log');
  function log(text, kind, t) {
    const li = document.createElement('li');
    if (kind) li.className = kind;
    const tm = document.createElement('time');
    tm.textContent = clock(t != null ? t : world ? world.t : 0);
    li.append(tm, text);
    logEl.append(li);
    while (logEl.children.length > 200) logEl.firstChild.remove();
    logEl.scrollTop = logEl.scrollHeight;
  }

  // ---- game ------------------------------------------------------------
  function newGame(seed, opts = {}) {
    world = S.newWorld(seed, Ships.CLASSES, opts);
    world.lookouts = opts.lookouts != null ? opts.lookouts : lookoutRate();
    flags.aobSent = flags.plotSent = 0;
    fit = null;
    sol = null;
    spread = 0;
    debriefed = false;
    logEl.textContent = '';
    $('reveal').checked = false;
    setTimeScale(1);
    setBell(opts.ownSpeed != null ? opts.ownSpeed : 2);
    world.own.speed = world.own.orderedSpeed;
    const sb = Math.round(S.soundBearing(world) / 5) * 5;
    scope.bearing = sb + (opts.scopeOffset || 0);
    scope.power = 1.5;
    scope.stadOn = false;
    scope.stadDeg = 0.3;
    scope.rise = 0;
    const far = S.vec(sb, opts.frameRange || 7000);
    plot.frame([world.own, far]);
    if (opts.tutorial) {
      setConditions(seed, 'clear');
      log(`Training contact. Sound reports screws bearing ${deg(sb)}.`, 'warn');
      syncButtons();
      return;
    }
    log(`Contact ${seed}. Sound reports screws bearing ${deg(sb)}, distant.`, 'warn');
    setConditions(seed, null, true);
    log('Up scope and have a look. Call the class, then range and bearing.', 'dim');
    log('Keys: ← → train the scope. With the stadimeter on, ↑ ↓ or scroll lifts the ghost image: sit its waterline on the real masthead. Shift is faster.', 'dim');
    syncButtons();
  }

  function refit() { fit = S.fitTrack(world.obs); }

  // With the clock run up, exposure builds that many times faster in real time.
  // So a fast clock and a raised scope never come together without asking first,
  // whichever of the two the player reaches for second.
  const warnEl = $('scopeWarn');
  let warnChoice = null; // what the open warning's answers do
  function hideScopeWarn() { warnEl.hidden = true; warnChoice = null; }
  function askScope(c) {
    warnChoice = c;
    $('scopeWarnTitle').textContent = c.title;
    $('scopeWarnText').textContent = c.text;
    $('bWarnSlow').lastElementChild.textContent = c.safeLabel;
    $('bWarnFast').lastElementChild.textContent = c.fastLabel;
    $('bWarnCancel').lastElementChild.textContent = c.cancelLabel;
    warnEl.hidden = false;
  }
  function answerScope(which) {
    const c = warnChoice;
    hideScopeWarn();
    if (c && c[which]) c[which]();
  }
  function setScope(up) { world.scopeUp = up; syncButtons(); }
  const lookRatio = (ts) => `her lookouts get ${ts} seconds of looking for every one of yours`;

  function toggleScope() {
    if (warnChoice) return answerScope('safe'); // P a second time takes the safe answer
    if (!world.scopeUp && timeScale > 1) {
      const ts = timeScale;
      return askScope({
        title: 'Clock is fast',
        text: `Time is running at ${ts}×. With the scope up, ${lookRatio(ts)}.`,
        safeLabel: 'Slow to 1× and raise',
        fastLabel: `Raise at ${ts}×`,
        cancelLabel: 'Stay down',
        safe: () => { setTimeScale(1); setScope(true); },
        fast: () => setScope(true),
      });
    }
    setScope(!world.scopeUp);
  }

  // The clock buttons and keys come through here; the game itself calls setTimeScale.
  function requestTimeScale(ts) {
    if (world.scopeUp && ts > 1 && ts > timeScale) {
      return askScope({
        title: 'Scope is up',
        text: `At ${ts}×, ${lookRatio(ts)}.`,
        safeLabel: `Down scope, then ${ts}×`,
        fastLabel: `${ts}× with the scope up`,
        cancelLabel: `Stay at ${timeScale === 0 ? 'pause' : timeScale + '×'}`,
        safe: () => { setScope(false); setTimeScale(ts); },
        fast: () => setTimeScale(ts),
      });
    }
    setTimeScale(ts);
  }
  for (const [id, which] of [['bWarnSlow', 'safe'], ['bWarnFast', 'fast'], ['bWarnCancel', 'cancel']]) {
    $(id).addEventListener('click', (e) => { e.currentTarget.blur(); answerScope(which); });
  }

  function mark() {
    if (!world.scopeUp) return log('The scope is down.', 'dim');
    const brg = scope.bearing;
    const rng = scope.stadOn ? scope.stadRange(cls.mastFt) : null;
    const { obs, check } = S.addObservation(world, brg, rng, aob);
    // Keep the truth alongside, for the debrief and the tutorial.
    const trueRng = S.dist(world.own, world.target);
    obs.brgErr = S.norm180(brg - S.bearing(world.own, world.target));
    obs.rngErr = rng != null ? (rng - trueRng) / trueRng : null;
    log(`Bearing, mark! ${deg1(brg)}` + (rng != null ? `  Range, mark! ${yd(rng)}.` : '  (no range: stadimeter off)'));
    if (check) {
      log(`TDC check: bearing ${signed(check.dBrg, 1)}°` + (check.dRng != null ? `, range ${signed(Math.round(check.dRng))} yd` : ''), 'dim');
    }
    refit();
  }

  function courseFromAob() {
    const lastObs = world.obs[world.obs.length - 1];
    const brg = world.scopeUp ? scope.bearing : lastObs ? lastObs.bearing : null;
    if (brg == null) return log('Need a bearing first: up scope or take a mark.', 'dim');
    world.tdc.course = Math.round(S.courseFromAob(brg, aob)) % 360;
    flags.aobSent += 1;
    log(`Angle on the bow ${aobText(aob).toLowerCase()}. TDC target course ${deg(world.tdc.course)}.`);
  }

  function plotToTdc() {
    if (!fit) return log('The plot needs two fixes at least five seconds apart.', 'dim');
    world.tdc.course = Math.round(fit.course) % 360;
    world.tdc.speed = Math.round(fit.speed * 10) / 10;
    // The plotters also hand over where their line puts her right now.
    Object.assign(world.tdc, fit.at(world.t), { has: true });
    flags.plotSent += 1;
    log(`Plot gives course ${deg(fit.course)}, speed ${fit.speed.toFixed(1)} knots. Set on the TDC.`);
  }

  function fire() {
    const r = S.fire(world, spread);
    if (!r.ok) return log(`Cannot shoot: ${r.reason}.`, 'bad');
    const g = S.norm180(r.sol.gyro + spread);
    log(`Fire ${r.id}! Gyro ${gyroText(g)}, run ${yd(r.sol.run)}, ${Math.round(r.sol.t)} seconds.`, 'warn');
  }

  function soundBearing() {
    if (world.target.state === 'sunk') return log('Sound: nothing on that bearing.', 'dim');
    log(`Sound: screws bearing ${deg(S.soundBearing(world))}.`);
  }

  function debrief() {
    debriefed = true;
    const t = world.target;
    const head = {
      sunk: `TARGET SUNK, ${clock(world.t)} after contact.`,
      expended: 'All tubes empty and she is still afloat.',
      escaped: 'Target has opened the range and is gone.',
    }[world.over];
    log(head, world.over === 'sunk' ? 'good' : 'bad');
    log(`She was a ${t.cls.name.toLowerCase()}, masthead ${t.cls.mastFt} ft.`, 'dim');
    const fx = world.obs.filter((o) => o.rngErr != null);
    if (fx.length) {
      const mr = (fx.reduce((a, o) => a + Math.abs(o.rngErr), 0) / fx.length) * 100;
      const mb = fx.reduce((a, o) => a + Math.abs(o.brgErr), 0) / fx.length;
      log(`Your ${fx.length} fixes averaged ${mr.toFixed(0)}% out in range and ${mb.toFixed(1)}° out in bearing.`, 'dim');
    }
    for (const s of world.shots) {
      log(`Shot ${s.id}: you had course ${deg(s.tdcCourse)}, ${s.tdcSpeed.toFixed(1)} kt, range ${yd(s.tdcRange)}. ` +
        `Actual ${deg(s.trueCourse)}, ${s.trueSpeed.toFixed(1)} kt, ${yd(s.trueRange)}.`, 'dim');
    }
    log('Her actual track is now on the plot.', 'dim');
  }

  // ---- controls --------------------------------------------------------
  function setTimeScale(ts) {
    timeScale = ts;
    hideScopeWarn(); // the question was about the old setting
    for (const b of $('timeScale').children) b.classList.toggle('on', Number(b.dataset.ts) === ts);
  }

  function setBell(kt) {
    world.own.orderedSpeed = kt;
    for (const b of $('bells').children) b.classList.toggle('on', Number(b.dataset.kt) === kt);
  }

  function syncButtons() {
    $('bScope').lastElementChild.textContent = world.scopeUp ? 'Down scope' : 'Up scope';
    $('bScope').classList.toggle('on', world.scopeUp);
    $('bStad').classList.toggle('on', scope.stadOn);
    $('bPower').lastElementChild.textContent = scope.power === 6 ? '6×' : '1.5×';
  }

  $('timeScale').addEventListener('click', (e) => {
    if (e.target.dataset.ts != null) requestTimeScale(Number(e.target.dataset.ts));
  });
  $('bells').addEventListener('click', (e) => {
    if (e.target.dataset.kt != null) setBell(Number(e.target.dataset.kt));
  });
  $('newGame').addEventListener('click', newContact);
  $('bTutorial').addEventListener('click', startTutorial);
  lookoutsEl.addEventListener('change', () => {
    store.set('fc.lookouts', lookoutsEl.value);
    lookoutsEl.blur();
    if (!coach.active) world.lookouts = lookoutRate();
  });
  $('bScope').addEventListener('click', toggleScope);
  $('bPower').addEventListener('click', () => { scope.togglePower(); syncButtons(); });
  $('bStad').addEventListener('click', () => { scope.stadOn = !scope.stadOn; syncButtons(); });
  $('bMark').addEventListener('click', mark);
  $('bSound').addEventListener('click', soundBearing);
  $('bAob').addEventListener('click', courseFromAob);
  $('bPlotTdc').addEventListener('click', plotToTdc);
  $('bFire').addEventListener('click', fire);
  $('bZoomIn').addEventListener('click', () => plot.zoom(1.4));
  $('bZoomOut').addEventListener('click', () => plot.zoom(1 / 1.4));
  $('bCentre').addEventListener('click', () => {
    const pts = [world.own].concat(world.obs.filter((o) => o.range != null));
    if (world.tdc.has) pts.push(world.tdc);
    if ($('reveal').checked || world.over) pts.push(world.target);
    plot.frame(pts);
  });

  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    b.blur(); // keep Space and the arrow keys for the periscope
    const n = b.dataset.n;
    if (!n) return;
    const d = Number(b.dataset.d);
    if (n === 'course') world.tdc.course = S.norm360(world.tdc.course + d);
    else if (n === 'speed') world.tdc.speed = S.clamp(world.tdc.speed + d, 0, 25);
    else if (n === 'spread') spread = S.clamp(spread + d, -10, 10);
    else if (n === 'helm') world.own.orderedCourse = S.norm360(world.own.orderedCourse + d);
  });

  plot.onPick = (px, py) => {
    const i = plot.pick(world, px, py);
    if (i < 0) return;
    world.obs[i].used = !world.obs[i].used;
    refit();
  };

  // Periscope: drag to train, wheel to work the stadimeter.
  {
    const c = $('scope');
    let lastX = null;
    c.addEventListener('pointerdown', (e) => { lastX = e.clientX; try { c.setPointerCapture(e.pointerId); } catch (_) { /* synthetic pointer */ } });
    c.addEventListener('pointermove', (e) => {
      if (lastX == null) return;
      scope.rotate(-(e.clientX - lastX) / scope.ppd);
      lastX = e.clientX;
    });
    c.addEventListener('pointerup', () => { lastX = null; });
    c.addEventListener('pointercancel', () => { lastX = null; });
    c.addEventListener('wheel', (e) => {
      if (!scope.stadOn) return;
      e.preventDefault();
      scope.adjustStad(-e.deltaY * 0.04);
    }, { passive: false });
  }

  const keys = new Set();
  let shift = false;
  window.addEventListener('keydown', (e) => {
    shift = e.shiftKey;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (k.startsWith('Arrow')) { e.preventDefault(); keys.add(k); return; }
    if (k === ' ') e.preventDefault();
    if (e.repeat) return;
    switch (k.toLowerCase()) {
      case ' ': mark(); break;
      case 'p': toggleScope(); break;
      case 'escape': hideScopeWarn(); break;
      case 'm': toggleSound(); break;
      case 'z': scope.togglePower(); syncButtons(); break;
      case 's': scope.stadOn = !scope.stadOn; syncButtons(); break;
      case 'f': fire(); break;
      case '+': case '=': plot.zoom(1.4); break;
      case '-': case '_': plot.zoom(1 / 1.4); break;
      case '[': requestTimeScale([0, 1, 2, 4, 8, 16][Math.max(0, [0, 1, 2, 4, 8, 16].indexOf(timeScale) - 1)]); break;
      case ']': requestTimeScale([0, 1, 2, 4, 8, 16][Math.min(5, [0, 1, 2, 4, 8, 16].indexOf(timeScale) + 1)]); break;
    }
  });
  window.addEventListener('keyup', (e) => {
    shift = e.shiftKey;
    keys.delete(e.key);
    if (e.key === ' ') e.preventDefault();
  });
  window.addEventListener('blur', () => keys.clear());

  // ---- recognition manual ----------------------------------------------
  const tabs = $('classTabs');
  Ships.CLASSES.forEach((c) => {
    const b = document.createElement('button');
    b.textContent = c.name;
    b.title = c.note;
    b.addEventListener('click', () => { cls = c; drawManual(); });
    tabs.append(b);
  });

  const aobInput = $('aob');
  aobInput.addEventListener('input', () => { aob = Number(aobInput.value); drawManual(); });
  aobInput.addEventListener('change', () => aobInput.blur());

  function drawManual() {
    [...tabs.children].forEach((b, i) => b.classList.toggle('on', Ships.CLASSES[i] === cls));
    $('classData').textContent = `Mast ${cls.mastFt} ft · ${cls.length * 3} ft long · ${cls.speedMin}–${cls.speedMax} kt`;
    $('aobOut').textContent = aobText(aob);
    const dpr = window.devicePixelRatio || 1;
    const W = manual.clientWidth;
    const H = manual.clientHeight;
    manual.width = Math.round(W * dpr);
    manual.height = Math.round(H * dpr);
    const ctx = manual.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const wy = H - 14;
    ctx.fillStyle = '#cfd6d3';
    ctx.fillRect(0, 0, W, wy);
    ctx.fillStyle = '#7e959c';
    ctx.fillRect(0, wy, W, H - wy);
    const s = Math.min((W - 24) / cls.length, (wy - 8) / cls.height);
    Ships.draw(ctx, cls, aob, W / 2, wy, s);
  }

  // ---- read-outs -------------------------------------------------------
  const cache = {};
  function set(id, text) {
    if (cache[id] === text) return;
    cache[id] = text;
    $(id).textContent = text;
  }
  const gyroText = (g) => (Math.abs(g) < 0.05 ? '000.0°' : `${g > 0 ? 'R' : 'L'} ${Math.abs(g).toFixed(1)}°`);

  const tubesEl = $('tubes');
  for (let i = 0; i < S.OWN.tubes; i++) tubesEl.append(document.createElement('i'));

  function readouts() {
    const o = world.own;
    const d = world.tdc;
    set('clock', clock(world.t));
    set('rBrg', deg1(scope.bearing));
    set('rRel', deg(scope.bearing - o.heading));
    set('rPow', scope.power === 6 ? '6×' : '1.5×');
    const sr = scope.stadRange(cls.mastFt);
    set('rStad', scope.stadOn ? (sr != null && sr < 30000 ? `${yd(sr)} (${cls.mastFt} ft mast)` : '—') : 'off');

    const bar = $('riskBar');
    const det = world.target.alerted ? 1 : world.detection;
    bar.style.width = `${Math.round(det * 100)}%`;
    bar.className = det >= 1 ? 'hot' : det > 0.6 ? 'mid' : '';

    set('pCourse', fit ? deg(fit.course) : '—');
    set('pSpeed', fit ? `${fit.speed.toFixed(1)} kt` : '—');
    set('pFixes', String(world.obs.filter((x) => x.used && x.range != null).length));

    set('tCourse', deg(d.course));
    set('tSpeed', `${d.speed.toFixed(1)} kt`);
    set('tSpread', `${signed(spread, 1)}°`);
    if (d.has) {
      const b = S.bearing(o, d);
      set('gBrg', deg1(b));
      set('gRng', yd(S.dist(o, d)));
      set('gAob', aobText(S.aobFromCourse(b, d.course)));
    } else {
      set('gBrg', '—'); set('gRng', '—'); set('gAob', '—');
    }
    if (sol && sol.impact) {
      set('gGyro', gyroText(sol.gyro));
      set('gTrack', `${Math.round(sol.trackAngle)}° ${sol.trackSide === 'S' ? 'stbd' : 'port'}`);
      set('gRun', `${yd(sol.run)} · ${Math.round(sol.t)} s`);
    } else {
      set('gGyro', '—'); set('gTrack', '—'); set('gRun', '—');
    }
    const light = $('solLight');
    const txt = sol && sol.valid ? 'Solution' : sol ? sol.reason : '';
    set('solLight', world.tubes === 0 ? 'Tubes empty' : txt);
    light.classList.toggle('ok', !!(sol && sol.valid && world.tubes > 0));
    [...tubesEl.children].forEach((el, i) => el.classList.toggle('empty', i < S.OWN.tubes - world.tubes));

    set('hCourse', deg(o.orderedCourse));
    set('hHead', deg(o.heading));
    set('hSpeed', `${o.speed.toFixed(1)} kt`);
  }

  // ---- loop ------------------------------------------------------------
  let last = performance.now();
  function frame(nowMs) {
    const dt = Math.min(0.1, Math.max(0, (nowMs - last) / 1000));
    last = nowMs;

    const fast = shift ? 4 : 1;
    const turn = scope.fov * 0.2 * fast * dt;
    if (keys.has('ArrowLeft')) scope.rotate(-turn);
    if (keys.has('ArrowRight')) scope.rotate(turn);
    if (scope.stadOn) {
      if (keys.has('ArrowUp')) scope.adjustStad(20 * fast * dt);
      if (keys.has('ArrowDown')) scope.adjustStad(-20 * fast * dt);
    }

    S.step(world, dt * timeScale);
    Sound.update(world, { timeScale });
    for (const ev of world.events) log(ev.text, ev.kind, ev.t);
    world.events.length = 0;
    if (world.over && !debriefed) debrief();

    sol = S.solution(world);
    coach.update(nowMs);
    scope.draw(world, nowMs / 1000, dt);
    plot.draw(world, { scopeBearing: scope.bearing, solution: sol, fit, reveal: $('reveal').checked || !!world.over });
    readouts();
    requestAnimationFrame(frame);
  }

  // ---- tutorial ---------------------------------------------------------
  function relayout() { scope.resize(); plot.resize(); drawManual(); }

  function startTutorial() {
    store.set('fc.tutorialSeen', '1');
    document.body.classList.add('coaching');
    relayout();
    // Start with the manual and the angle dial set wrong, so there is something to do.
    cls = Ships.CLASSES[1];
    aob = -60;
    aobInput.value = String(aob);
    drawManual();
    newGame(1, { scenario: Tutorial.SCENARIO, lookouts: 0, ownSpeed: 0, scopeOffset: 35, frameRange: 4500, tutorial: true });
    coach.start();
  }

  function stopTutorial() {
    if (!coach.active) return;
    coach.stop();
    document.body.classList.remove('coaching');
    relayout();
    world.lookouts = lookoutRate();
    if (timeScale === 0) setTimeScale(1);
  }

  function newContact() {
    stopTutorial();
    newGame(Math.floor(Math.random() * 1e6));
  }

  coach = Tutorial.create({
    get world() { return world; },
    get cls() { return cls; },
    get aob() { return aob; },
    get sol() { return sol; },
    get timeScale() { return timeScale; },
    scope,
    flags,
    refit,
    setTimeScale,
    restart: startTutorial,
    finish: newContact,
    exit: stopTutorial,
  });

  window.addEventListener('resize', relayout);

  // First visit goes straight into the walk-through. A ?seed= link goes straight to that contact.
  const seedParam = Number(new URLSearchParams(location.search).get('seed'));
  if (seedParam > 0) newGame(Math.floor(seedParam));
  else if (!store.get('fc.tutorialSeen')) startTutorial();
  else newGame(Math.floor(Math.random() * 1e6));
  drawManual();
  requestAnimationFrame(frame);

  // Handy when poking at the prototype from the console.
  window.game = { get world() { return world; }, scope, plot, coach, startTutorial };
})();
