'use strict';
// Sound. Everything is synthesised with the Web Audio API; there are no audio files.
//
// The game never tells this module that something happened. Sound.update() is
// handed the world once a frame and works out for itself what changed: a new
// torpedo, a hit, the scope going up, exposure building. That keeps the
// simulation free of any knowledge that sound exists.
//
// Each voice is a function (context, destination, startTime, ...) that schedules
// its own oscillators and noise, so the same code plays live or renders into an
// OfflineAudioContext for checking.
(function (root) {
  const AC = root.AudioContext || root.webkitAudioContext;
  const SOUND_SPEED = 1640; // yards per second through sea water
  const BEAT_FROM = 0.3; // exposure at which the heartbeat starts
  const HOIST_TIME = 0.9; // seconds; matches the periscope's rise
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // ---- building blocks ----------------------------------------------------
  function noiseBuffer(c) {
    if (!c._noise) {
      const n = Math.floor(c.sampleRate * 2);
      c._noise = c.createBuffer(1, n, c.sampleRate);
      const d = c._noise.getChannelData(0);
      let s = 22222;
      for (let i = 0; i < n; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        d[i] = s / 2147483648 - 1;
      }
    }
    return c._noise;
  }

  // Rise to `peak` in `attack` seconds, then die away over `decay`.
  function pulse(param, t, attack, peak, decay) {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  // A pitched thump or ping: an oscillator gliding from f0 to f1.
  function tone(c, out, t, o) {
    const osc = c.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + (o.glide || 0.1));
    const g = c.createGain();
    const attack = o.attack || 0.005;
    pulse(g.gain, t, attack, o.peak, o.decay);
    let node = osc;
    if (o.lp) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lp;
      node.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + attack + o.decay + 0.05);
    osc.onended = () => g.disconnect();
  }

  // Filtered noise: air, water, rumble.
  function hiss(c, out, t, o) {
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = o.filter || 'lowpass';
    f.frequency.setValueAtTime(o.f0, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + (o.glide || 0.5));
    f.Q.value = o.q || 0.7;
    const g = c.createGain();
    const attack = o.attack || 0.005;
    pulse(g.gain, t, attack, o.peak, o.decay);
    src.connect(f);
    f.connect(g);
    g.connect(out);
    src.start(t, (t * 0.37) % 1.5);
    src.stop(t + attack + o.decay + 0.05);
    src.onended = () => g.disconnect();
  }

  // Fade a running voice out quickly (its bus gain is what the voice returned).
  function kill(bus, now) {
    if (!bus) return;
    bus.gain.cancelScheduledValues(now);
    bus.gain.setTargetAtTime(0, now, 0.03);
  }

  // ---- voices -------------------------------------------------------------
  const V = {
    // The tube firing: the thump of the impulse, air venting, water flooding back.
    fire(c, out, t) {
      tone(c, out, t, { type: 'triangle', f0: 130, f1: 42, glide: 0.2, peak: 0.9, decay: 0.4, lp: 500 });
      hiss(c, out, t, { filter: 'bandpass', f0: 1200, f1: 320, glide: 0.5, q: 0.9, attack: 0.015, peak: 0.5, decay: 0.75 });
      hiss(c, out, t + 0.1, { f0: 460, f1: 180, glide: 1.2, attack: 0.2, peak: 0.28, decay: 1.4 });
    },

    // The torpedo's screws heard through the hull, fading and dulling as it runs out.
    whine(c, out, t) {
      const life = 13;
      const bus = c.createGain();
      bus.connect(out);
      const env = c.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(0.34, t + 0.35);
      env.gain.exponentialRampToValueAtTime(0.07, t + 5);
      env.gain.exponentialRampToValueAtTime(0.0001, t + life);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(3200, t);
      lp.frequency.exponentialRampToValueAtTime(500, t + life);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 720;
      bp.Q.value = 0.8;
      // The blades chop the note at a steady rate.
      const chop = c.createGain();
      chop.gain.value = 0.72;
      const lfo = c.createOscillator();
      lfo.frequency.value = 31;
      const depth = c.createGain();
      depth.gain.value = 0.28;
      lfo.connect(depth);
      depth.connect(chop.gain);
      const oscs = [[1, 0.5], [1.503, 0.25]].map(([mult, level]) => {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(330 * mult, t);
        o.frequency.exponentialRampToValueAtTime(255 * mult, t + life);
        const g = c.createGain();
        g.gain.value = level;
        o.connect(g);
        g.connect(chop);
        return o;
      });
      chop.connect(bp);
      bp.connect(lp);
      lp.connect(env);
      env.connect(bus);
      for (const o of [lfo, ...oscs]) { o.start(t); o.stop(t + life + 0.1); }
      lfo.onended = () => bus.disconnect();
      return bus;
    },

    // The stopwatch in the approach officer's hand.
    tick(c, out, t, alt) {
      hiss(c, out, t, { filter: 'bandpass', f0: alt ? 3300 : 3900, q: 4, attack: 0.001, peak: 0.6, decay: 0.025 });
      tone(c, out, t, { f0: alt ? 1900 : 2400, attack: 0.001, peak: 0.1, decay: 0.03 });
    },

    // A warhead going off a mile away, as it arrives through the water and the hull.
    explosion(c, out, t, level = 1) {
      const L = level * 0.62;
      hiss(c, out, t, { f0: 1500, f1: 300, glide: 0.1, attack: 0.003, peak: 0.6 * L, decay: 0.2 });
      tone(c, out, t, { type: 'triangle', f0: 150, f1: 46, glide: 0.8, attack: 0.008, peak: 0.9 * L, decay: 2.4, lp: 480 });
      tone(c, out, t, { f0: 62, f1: 28, glide: 1, attack: 0.01, peak: 0.8 * L, decay: 3 });
      hiss(c, out, t, { f0: 800, f1: 80, glide: 3.5, attack: 0.04, peak: 0.9 * L, decay: 5.5 });
      // The same blow coming back off the surface and the bottom.
      tone(c, out, t + 0.42, { type: 'triangle', f0: 110, f1: 40, glide: 0.6, attack: 0.02, peak: 0.4 * L, decay: 2, lp: 340 });
      hiss(c, out, t + 0.42, { f0: 460, f1: 60, glide: 2.4, attack: 0.05, peak: 0.35 * L, decay: 3.5 });
    },

    // A torpedo striking without exploding: a dull clang on her plating.
    dud(c, out, t) {
      for (const [f, peak, decay] of [[430, 0.16, 0.34], [687, 0.11, 0.26], [1130, 0.07, 0.2], [1570, 0.04, 0.15]]) {
        tone(c, out, t, { f0: f, attack: 0.002, peak, decay });
      }
      hiss(c, out, t, { filter: 'bandpass', f0: 2500, q: 1.5, attack: 0.001, peak: 0.14, decay: 0.03 });
    },

    // The periscope hoist: a motor running up (or down), the clunk as the scope
    // seats, and going up, water streaming off the head.
    hoist(c, out, t, up, dur = HOIST_TIME) {
      const bus = c.createGain();
      bus.connect(out);
      const f0 = up ? 58 : 86;
      const f1 = up ? 88 : 56;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1100;
      const env = c.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(0.17, t + 0.07);
      env.gain.setValueAtTime(0.17, t + dur - 0.06);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.03);
      const oscs = [['sawtooth', 1, 0.55], ['sawtooth', 2.01, 0.3], ['square', 0.5, 0.2]].map(([type, mult, level]) => {
        const o = c.createOscillator();
        o.type = type;
        o.frequency.setValueAtTime(f0 * mult, t);
        o.frequency.linearRampToValueAtTime(f1 * mult, t + dur);
        const g = c.createGain();
        g.gain.value = level;
        o.connect(g);
        g.connect(lp);
        o.start(t);
        o.stop(t + dur + 0.08);
        return o;
      });
      lp.connect(env);
      env.connect(bus);
      hiss(c, bus, t, { filter: 'bandpass', f0: 2200, q: 0.6, attack: 0.06, peak: 0.05, decay: dur });
      tone(c, bus, t + dur, { type: 'triangle', f0: 150, f1: 60, glide: 0.07, attack: 0.003, peak: 0.45, decay: 0.16, lp: 600 });
      hiss(c, bus, t + dur, { f0: 900, attack: 0.002, peak: 0.2, decay: 0.05 });
      if (up) hiss(c, bus, t + dur - 0.15, { filter: 'highpass', f0: 2600, f1: 1300, glide: 1.2, attack: 0.08, peak: 0.13, decay: 1.3 });
      oscs[0].onended = () => setTimeout(() => bus.disconnect(), 2000);
      return bus;
    },

    // One heartbeat: lub, dub.
    heartbeat(c, out, t, level = 1) {
      // Pitched above a true heartbeat so that it still carries on laptop speakers.
      tone(c, out, t, { type: 'triangle', f0: 150, f1: 78, glide: 0.09, attack: 0.008, peak: 0.8 * level, decay: 0.17, lp: 420 });
      tone(c, out, t + 0.15, { type: 'triangle', f0: 172, f1: 90, glide: 0.08, attack: 0.008, peak: 0.55 * level, decay: 0.14, lp: 460 });
    },
  };

  // ---- live output --------------------------------------------------------
  let ctx = null;
  let master = null;
  let volume = 0.7;
  let muted = false;
  let wakingAt = -1e9;

  const applyVolume = () => { if (master) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.02); };

  // Browsers only let a page make sound after the player has clicked or pressed a key.
  function unlock() {
    if (!AC) return;
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.ratio.value = 6;
      master.connect(limiter);
      limiter.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') {
      wakingAt = performance.now();
      ctx.resume();
    }
  }
  if (AC && root.addEventListener) {
    root.addEventListener('pointerdown', unlock, true);
    root.addEventListener('keydown', unlock, true);
  }

  // A context takes a moment to start after the unlocking key or click. Counting it as
  // live during that moment means the very first P press still gets its hoist motor.
  const live = () => !!ctx && (ctx.state === 'running' || (ctx.state === 'suspended' && performance.now() - wakingAt < 400));

  // ---- watching the world -------------------------------------------------
  const st = { world: null, torps: new Map(), scopeUp: false, sec: -1, nextBeat: 0, whines: [], hoist: null };

  // Called once a frame. o.timeScale is the clock setting (0 = paused).
  function update(w, o) {
    const ts = o.timeScale;
    const on = live();
    const now = on ? ctx.currentTime : 0;

    if (w !== st.world) {
      // A new contact: take things as they are without announcing any of it.
      if (on) { for (const v of st.whines) kill(v.bus, now); kill(st.hoist, now); }
      st.world = w;
      st.torps = new Map(w.torps.map((tp) => [tp.id, tp.state]));
      st.scopeUp = w.scopeUp;
      st.whines = [];
      st.hoist = null;
      st.nextBeat = 0;
      return;
    }

    if (w.scopeUp !== st.scopeUp) {
      st.scopeUp = w.scopeUp;
      if (on) {
        kill(st.hoist, now);
        st.hoist = V.hoist(ctx, master, now, w.scopeUp);
      }
    }

    let running = false;
    for (const tp of w.torps) {
      const was = st.torps.get(tp.id);
      if (was !== tp.state) {
        st.torps.set(tp.id, tp.state);
        if (on && was === undefined) {
          V.fire(ctx, master, now);
          if (ts === 1) st.whines.push({ bus: V.whine(ctx, master, now + 0.25), end: now + 14 });
        } else if (on && (tp.state === 'hit' || tp.state === 'dud')) {
          // The sound takes its time getting back: about a second for every mile.
          const rng = Math.hypot(tp.x - w.own.x, tp.y - w.own.y);
          const at = now + rng / SOUND_SPEED / Math.max(1, ts);
          if (tp.state === 'hit') V.explosion(ctx, master, at, clamp(1.25 - rng / 5000, 0.5, 1));
          else V.dud(ctx, master, at);
        }
      }
      if (tp.state === 'running') running = true;
    }

    // Running sounds belong to real time, so they are dropped when the clock is run up.
    if (st.whines.length) {
      if (ts !== 1) {
        if (on) for (const v of st.whines) kill(v.bus, now);
        st.whines = [];
      } else {
        st.whines = st.whines.filter((v) => v.end > now);
      }
    }
    if (on && ts === 1 && running) {
      const sec = Math.floor(w.t);
      if (sec !== st.sec) {
        st.sec = sec;
        V.tick(ctx, master, now, sec & 1);
      }
    }

    // Exposure: a heartbeat that quickens and loudens as her lookouts close in on the scope.
    const g = w.target;
    const exposed = w.scopeUp && ts > 0 && g.state === 'steaming' && !g.alerted && w.detection >= BEAT_FROM;
    if (on && exposed) {
      const x = clamp((w.detection - BEAT_FROM) / (1 - BEAT_FROM), 0, 1);
      if (st.nextBeat < now) st.nextBeat = now + 0.03;
      while (st.nextBeat < now + 0.1) {
        V.heartbeat(ctx, master, st.nextBeat, 0.3 + 0.7 * x);
        st.nextBeat += 60 / (44 + 106 * x);
      }
    } else {
      st.nextBeat = 0;
    }
  }

  // Render one voice to samples without playing it. Used to check the synthesis.
  function render(name, seconds, ...args) {
    const rate = 44100;
    const oc = new root.OfflineAudioContext(1, Math.ceil(rate * seconds), rate);
    V[name](oc, oc.destination, 0.05, ...args);
    return oc.startRendering().then((buf) => buf.getChannelData(0));
  }

  root.Sound = {
    voices: V,
    available: !!AC,
    update,
    render,
    unlock,
    // Play one voice now, for auditioning from the console: Sound.play('explosion').
    play(name, ...args) {
      unlock();
      return V[name](ctx, master, ctx.currentTime + 0.05, ...args);
    },
    get ready() { return live(); },
    get volume() { return volume; },
    get muted() { return muted; },
    setVolume(v) { volume = clamp(Number(v) || 0, 0, 1); applyVolume(); },
    setMuted(m) { muted = !!m; applyVolume(); },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
