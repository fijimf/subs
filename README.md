# Fire Control

A prototype to find out whether WWII US submarine torpedo fire control is fun as a game.
You are the approach party: look through the periscope, work out the target's range,
bearing, course and speed, feed the Torpedo Data Computer, and shoot.

- [Run](#run)
- [Playing](#playing)
- [Architecture](#architecture)
- [Historical basis and references](#historical-basis-and-references)
- [What is not modelled](#what-is-not-modelled)

## Run

No build step and no dependencies. Either open `index.html` directly, or:

```
npm start        # serves http://127.0.0.1:8642 (python3 tools/serve.py)
npm test         # unit tests for the simulation maths (Node 20+)
```

Add `?seed=42` to the URL to replay a particular contact.

## Playing

### Tutorial and difficulty

The first visit starts a guided attack, and the **Tutorial** button restarts it any time.
The coach panel watches what you do: each step moves on by itself once you have done it
properly, and tells you what is off if you have not (wire not on her, ghost too low, wrong
side for the angle on the bow, and so on). A bad mark is struck off the plot with the
reason. The training contact is a freighter that passes 1,500 yards ahead, the boat is
stopped, her lookouts are asleep, and the clock is held until you have met the instruments.

**Lookouts** (top bar) sets how quickly she spots the periscope:

| Setting | Scope-up time before she bolts, at 3,000 yd, boat at 2 kt |
| --- | --- |
| Asleep | never |
| Dozy (default) | about 10 minutes |
| Alert | about 4 minutes |
| Sharp | under 2 minutes |

It halves at 2,100 yards and quarters at 1,500. The choice is remembered.

### Weather and light

Each contact is found in its own conditions, announced in the log. They change what you
can see through the glass and how easily her lookouts can see you. **Conditions** (above
the periscope) picks one by hand; *As found* goes back to the luck of the draw. The
tutorial is always run in clear weather.

| Conditions | What you see | Her lookouts |
| --- | --- | --- |
| Clear | Scattered cloud, sharp horizon, sunlit paintwork | as the table above |
| Tropical haze | Glassy calm with reflections; she is a pale ghost beyond two miles | a little sharper (a feather on flat water shows) |
| Overcast | Flat grey light, whitecaps | slightly duller |
| Low sun | Long orange light and a glitter path; she may be a black cut-out against it | about 1.4× your scope time |
| Rain squall | Three miles' visibility, seas washing over the lens | twice your scope time |
| Moonlight | Silhouette against the moon path, lit reticle | nearly three times your scope time |

### An attack, step by step

1. **Up scope** (`P`). Sound gives you a rough bearing to start from. Train the scope with
   `←` `→` or by dragging. `Z` switches between 1.5× (search) and 6× (attack).
2. **Identify her.** Pick the class in the recognition manual. This matters: the stadimeter
   turns an angle into a range using that class's masthead height, so the wrong class gives
   you a confidently wrong range.
3. **Range.** Turn on the stadimeter (`S`). A ghost copy of the ship appears; lift it with
   `↑` `↓` or the scroll wheel until its waterline sits on the real masthead.
4. **Mark** (`Space`) with the crosshair on her. That drops a fix on the plot and sets the
   TDC's idea of where she is.
5. **Course and speed.** Two ways:
   - Slide the angle-on-the-bow dial until the manual's picture matches what you see, then
     *Course from AoB → TDC*. Quick, good from a single look, gives you no speed.
   - Take more marks a minute or so apart. The plot draws the best straight line through
     your fixes and reads off course and speed. *Plot → TDC* sends them across.
6. **Check.** Every later mark reports how far the TDC's prediction was from what you just
   saw. Small errors mean the solution is good.
7. **Shoot** (`F`) when the light says Solution. Spread offset swings each fish a little
   either side. Six bow tubes, no reloads.

Leaving the scope up fills the exposure meter, faster at close range and at high own-ship
speed. If she spots you she turns away, speeds up and starts zigzagging, and your carefully
built plot is worth nothing. `[` and `]` change time compression.

The exposure meter runs on game time, so with the clock at 8× it fills eight times as fast
as you can watch it. Asking for the scope at anything above 1× brings up a warning first:
`P` again slows to 1× and raises it, *Raise at 8×* goes ahead regardless, `Esc` stays down.
Speeding the clock up with the scope already raised asks the same way: `P` lowers the scope
and then speeds up, or you can run fast with it up, or `Esc` leaves the clock where it was.

After the attack the plot shows her actual track and the log compares each shot's solution
with the truth.

### Sound

Audio is on by default; the toggle and volume slider are at the top of the Conn log, and
`M` mutes. You hear the tube fire and the torpedo run out, a stopwatch ticking while a fish
is in the water, and, if it hits, the explosion arriving a second or so after you see the
column of water. Water hisses off the head window as the scope comes up. With the
scope up, a heartbeat starts once the exposure meter is about a third full and quickens as
it fills, so you can keep your eye on the lens.

### Keys

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `P` | Scope up / down | `Space` | Mark bearing (and range) |
| `←` `→` | Train the scope (`Shift` is faster) | `F` | Fire |
| `Z` | 1.5× / 6× | `[` `]` | Slower / faster clock |
| `S` | Stadimeter on / off | `+` `-` | Zoom the plot |
| `↑` `↓` | Lift / lower the stadimeter ghost | `Esc` | Dismiss a warning |
| `M` | Audio on / off | | |

## Architecture

About 4,300 lines of plain JavaScript, HTML and CSS. No framework, no bundler, no image or
sound files: every picture is drawn at run time on a 2D canvas and every sound is
synthesised with the Web Audio API.

### Principles

- **The simulation knows nothing about the screen.** `js/sim.js` has no DOM access and no
  wall-clock time. It loads unchanged in the browser and in Node, which is how it is tested.
- **One mutable world object.** Everything that is true about a contact lives in the object
  `Sim.newWorld()` returns. The renderers read it and never write to it; only `sim.js` and
  the controller in `main.js` change it.
- **The player's errors are real, not rolled.** A fix is wrong because the wire was off her
  or the ghost was off the masthead. The only dice are in scenario generation, the sound
  operator's bearing, and how long a ship takes to sink.
- **Deterministic contacts.** A seed fixes the target, her track and the weather, so
  `?seed=` links replay exactly.
- **Classic scripts, not modules.** Each file is an IIFE that hangs one name on the global
  object. That keeps `index.html` openable from `file://`, which ES modules do not allow.

### Modules

Loaded in this order by `index.html`; each depends only on those above it.

| File | Global | Lines | Responsibility |
| --- | --- | --- | --- |
| `js/sim.js` | `Sim` | 395 | World state, own-ship and target motion, detection, torpedoes, TDC maths, plot fit |
| `js/weather.js` | `Weather` | 324 | Weather presets, sky colour model, procedural textures (cloud, sea, smoke, grain, lens dirt) |
| `js/ships.js` | `Ships` | 589 | Ship class data and the ship renderer (flat silhouette, or lit with range-dependent detail) |
| `js/periscope.js` | `Periscope` | 779 | The periscope view: sky, sea, target, damage, lens effects, reticle, stadimeter |
| `js/plot.js` | `Plot` | 299 | The plotting board: pan, zoom, pick, and drawing of tracks, fixes and solution |
| `js/tutorial.js` | `Tutorial` | 318 | The coach: 18 steps, each a predicate over game state |
| `js/audio.js` | `Sound` | 356 | Synthesised sound: watches the world each frame and plays what changed |
| `js/main.js` | `game` (debug) | 552 | Game loop, input, read-outs, log, debrief, persistence, safety prompts |

```
            index.html + css/style.css
                       │
                    main.js ───────────── tutorial.js
        (loop, input, read-outs, log)     (reads state, coaches)
          │            │           │
     periscope.js   plot.js     audio.js
       │      │        │    (reads state, plays)
   ships.js  weather.js│           │
       └──────┴────────┴───────────┘
                    sim.js
        (pure state and maths; also runs in Node)
```

Other files: `test/sim.test.js` (ten tests, `node --test`), `tools/serve.py` (static server
that sends `Cache-Control: no-store`, so a reload always picks up edits), `tools/harness.js`
(console helpers for posing any ship at any range in any weather; not loaded by the game).

### Conventions

| Quantity | Convention |
| --- | --- |
| Position | `x` east, `y` north, in yards. Own ship starts at the origin heading north. |
| Angles | Degrees true, clockwise from north. `norm360` and `norm180` wrap them. |
| Speed | Knots. `KT = 2025.372 / 3600` converts to yards per second. |
| Time | Seconds of game time since contact. |
| Angle on the bow | Signed: positive is starboard, negative is port. |
| Ship coordinates | `a` yards forward of amidships, `b` yards to starboard, `z` yards above the waterline. |

### One frame

`main.js` runs this on every `requestAnimationFrame`:

1. Measure real `dt`, capped at 0.1 s so a stalled tab cannot jump the world.
2. Apply held keys: train the scope, move the stadimeter.
3. `Sim.step(world, dt × timeScale)`. The step is cut into sub-steps of at most 0.2 s, so
   16× time compression integrates as accurately as 1×.
4. Drain `world.events` into the conn log. The simulation reports by pushing messages onto
   this queue; it never touches the page.
5. If `world.over` has just been set, write the debrief.
6. `Sim.solution(world)` for the TDC read-outs and the Solution light.
7. `coach.update()`, `scope.draw()`, `plot.draw()`, then the text read-outs.

### World state

`Sim.newWorld(seed, classes, opts)` returns:

| Field | Contents |
| --- | --- |
| `t`, `seed`, `rnd`, `over` | Clock, seed, its PRNG (mulberry32), and how the contact ended (`sunk`, `expended`, `escaped`) |
| `own` | Position, heading, speed, ordered course and speed, track history |
| `target` | Class, position, course, speed, ordered values, hit points, `state` (`steaming`, `sinking`, `sunk`), `alerted`, hits, track history |
| `scopeUp`, `detection` | Whether the scope is raised, and exposure from 0 to 1 |
| `lookouts`, `spotting` | Difficulty and weather multipliers on detection |
| `tdc` | What the position keeper believes: target `x`, `y`, `course`, `speed` |
| `obs` | Every periscope mark: time, own position, bearing, range, the fix, and a `used` flag |
| `torps`, `shots`, `tubes` | Fish in the water, a record of each firing against the truth, tubes left |
| `events` | Outgoing messages for the log |

`opts.scenario` pins any part of the set-up (class, closest point of approach, speed). The
tutorial uses it to get the same obliging freighter every time.

### Simulation (`js/sim.js`)

**Scenario.** A point of closest approach is chosen within 50° of the bow and 900 to 2,700
yards off. The target's course crosses there, skewed up to 15°, and she is started 5,000 to
7,000 yards back along it. A test checks all of seeds 1 to 200 start in sight and pass
within torpedo reach.

**Own ship.** Turns toward the ordered course at up to 2°/s (less when nearly stopped) and
changes speed at 0.08 kt/s. Helm bells are 0, 2, 4, 6 and 8.5 knots.

**Target.** Holds course and speed until alerted. Then she turns 55° away from the side the
submarine is on, goes to her class's top speed, and zigs 25° either side of the new base
course every 150 to 270 seconds. A hit that does not sink her halves her speed and alerts
her. Hit points are 1 to 3 by class; a sinking takes 60 to 120 seconds.

**Detection.** While the scope is up and she is unalerted, exposure grows each second by

```
lookouts × spotting × 0.012 × (1500 / range)² × (1 + ownSpeed / 4)
```

and she is alerted when it reaches 1. This formula is a game mechanic tuned by feel. It is
not taken from any source.

**Torpedoes.** Each runs straight on its gyro course at 46 knots from the boat's position.
The target is a rectangle, length by beam, in her own axes. A torpedo that enters it hits
(or is a dud inside 400 yards of run). One that crosses her centreline outside it is logged
as a miss ahead or astern by so many yards, which is the feedback that tells the player
whether speed was over- or under-estimated.

### Fire control maths

| Step | What the code does | Where |
| --- | --- | --- |
| Range | `range = mastheadHeight / tan(stadimeterAngle)`, using the masthead height of the class *the player selected* | `Periscope.stadRange` |
| Fix | Own position plus `range` along the marked bearing | `Sim.addObservation` |
| Course from angle on the bow | `course = bearing + 180° − AoB` | `Sim.courseFromAob` |
| Course and speed from the plot | Least-squares straight line through the fixes in use, as separate regressions of `x` and `y` on time; refused if the fixes are too close together in time | `Sim.fitTrack` |
| Position keeper | Carries the believed target position forward on the set course and speed every sub-step. A new mark re-seats bearing (and range if there was one) and reports the difference as the "TDC check" | `substep`, `addObservation` |
| Angle solver | Finds the time `t` at which torpedo and target are in the same place: solve the quadratic `|R + V·t| = S·t` for its positive root, with `R` the relative position, `V` the target velocity and `S` torpedo speed. Gyro angle is the bearing of that point less own heading; track angle is the torpedo's bearing off the target's bow at impact | `Sim.solve` |
| Validity | No solution light if the run exceeds 4,500 yards, is inside 400, or the gyro angle is past 90° | `Sim.solve` |
| Spread | An offset in degrees added to the gyro angle for that one shot | `Sim.fire` |

The classical check is the sine rule, `sin(lead) = (target speed / torpedo speed) ×
sin(angle on the bow)`. A test fires at a 10-knot target crossing at 90° and confirms the
lead comes out near the 12.6° that gives.

### Periscope view (`js/periscope.js`)

**Projection.** The field is 32° at 1.5× and 8° at 6×, so pixels-per-degree is the lens
diameter over the field. A yard at range `r` subtends `(180/π) / r` degrees, so a ship is
drawn at `ppd × (180/π) / r` pixels per yard. That makes angular sizes correct and the
stadimeter honest. Her waterline
sits `atan(eyeHeight / r)` below the horizon. The eye is 1.2 yards (about four feet) above
the mean surface.

**Draw order**, back to front:

1. Sky gradient from `Weather.skyAt`, stars, sun or moon disc, a slice of the cloud
   panorama, sun glare.
2. Flat sea out to the horizon and a band of horizon haze.
3. The sea proper: 23 crest lines at distances from 3 to about 700 yards (each 1.28× the
   last). Every crest is displaced by the same world-space swell, so near water looms,
   slides with parallax when the scope trains, and can hide a hull. The ship is inserted
   between the two crest lines that bracket her range.
4. Reflection on calm water, a tiled light-and-shade texture mapped onto the sea plane in
   perspective, far-water haze, the sun or moon glitter path, rain.
5. Everything the instrument adds: the surface streaming off as the scope rises, a sea
   washing over the head window, droplets (each showing the scene inverted), reticle and
   bearing ring, lens dirt, film grain, vignette, and the circular mask.

Steps 1 to 4 are drawn under a small rotation and jitter (roll in a seaway, vibration above
3.5 knots); step 5 is fixed to the glass.

**Swell.** Seven sinusoids from 70 yards down to under a yard, each travelling off the wind
at its deep-water phase speed (`ω = √(g·k)`) with sharpened crests. Amplitude scales with
the weather's sea state. The scope's own height above the water bobs with the same field,
but the target's waterline uses the constant eye height so the stadimeter stays exact.

**The target.** Haze is `1 − exp(−range / visibility)`, fading her toward the sky colour on
her bearing. Lighting is ambient plus a Lambert term from the sun's direction expressed in
the ship's own axes, so the sunlit side and the shadowed side change as she turns. Funnel
smoke is a ribbon of sprites advected by wind minus her own velocity. A hit adds a water
column, fire and an oil-smoke plume at the point of impact.

**Stadimeter.** A second, translucent copy of the ship drawn `stadDeg` higher. The reticle
ticks are etched at one degree apart at 1.5× and a quarter of a degree at 6×.

### Ships (`js/ships.js`)

A class is data: dimensions, speeds, hit points, and a list of parts. A part is an extruded
prism (hull section, deckhouse, bridge, funnel) or a thin line (mast, boom, stay) in ship
coordinates. From periscope height no deck is ever visible, so drawing reduces to the
vertical walls that face the viewer, sorted far to near.

`Ships.draw` has two modes sharing the same geometry:

- **Plain** (the recognition manual): flat greys, no light. This is the silhouette.
- **Lit and detailed** (the periscope): sun and ambient light, then fittings that switch on
  as the pixels-per-yard scale passes thresholds, so a ship gains detail as she closes
  without her outline changing. Parts wrapped in `fit(minScale, …)` (rigging, boats, vents,
  hatches) appear the same way.

| Detail | Appears at about (pixels per yard) |
| --- | --- |
| Waterline foam | 0.7 |
| Rust streaks, bridge window band | 1.15 to 1.2 |
| Scuttles, portholes, ensign | 1.45 to 1.5 |
| Staining, anchor | 1.7 to 1.8 |
| Plating seams | 2.1 |
| Guard rails | 2.4 |

| Class | Length | Masthead | Cruising speed | Hits to sink |
| --- | --- | --- | --- | --- |
| Medium freighter | 435 ft | 100 ft | 8 to 11 kt | 2 |
| Large tanker | 495 ft | 75 ft | 10 to 12.5 kt | 2 |
| Coastal freighter | 255 ft | 60 ft | 7 to 9 kt | 1 |
| Passenger-cargo liner | 510 ft | 120 ft | 12 to 15 kt | 3 |

To add a class, write another function like `freighter()` and add it to `CLASSES`. The
manual tab, the stadimeter and scenario generation all pick it up from there.

### Weather (`js/weather.js`)

A preset is a table of numbers: sky colours (optionally different toward and away from the
sun), sun or moon elevation and colour, cloud cover and softness, sea colours, foam and sea
state, visibility in yards, light levels, smoke colour, and the detection multiplier `spot`.

- `roll(seed)` picks a preset by weight and a sun and wind bearing. It uses its own PRNG
  stream, so adding weather did not change any seed's target.
- `assets(preset)` builds and caches the textures for it: a 360° cloud panorama, three
  tileable sea-surface tiles at different scales, and smoke, soot and spray sprites. All
  come from periodic value noise summed in octaves.
- `common()` builds the film grain, the lens-dirt overlay and the fire sprite once.

To add a preset, add an entry to `PRESETS`. The Conditions menu is filled from that table.

### Plotting board (`js/plot.js`)

A north-up plot with its own pan and zoom (`cx`, `cy`, pixels per yard). Layers, in order:
1,000-yard grid, own track and line of sight, the true target track (debrief or the *Show
actual track* box), bearing lines and fixes, the fitted track run on to the present, the
TDC's target and heading, the firing solution out to the point of impact, torpedoes, own
ship with range rings, north arrow and scale bar. Clicking a fix toggles its `used` flag
and the fit is recomputed.

### The coach (`js/tutorial.js`)

`STEPS` is an array of 18 objects with a title, body text, an optional live `status(c)`
line, and a `done(c)` predicate. Each frame the coach builds a context `c` (true bearing,
range and angle on the bow, how far the wire is off her, the stadimeter's current reading,
which fixes are good) and advances when `done` is true. Because it has the truth, it can
say *what* is wrong: "the ghost is too low", "she is 1.3° to the left". Marks more than 1°
out in bearing or 8% out in range are struck off the plot with the reason. It talks to the
game only through the small `api` object `main.js` passes to `Tutorial.create`.

### Sound (`js/audio.js`)

There are no audio files. Each sound is a *voice*: a function `(context, destination,
startTime, …)` that schedules oscillators and filtered noise. Because a voice takes its
context as an argument, the same code plays live or renders into an `OfflineAudioContext`,
which is how levels and durations were checked (`Sound.render`).

The game never calls a sound. `Sound.update(world, { timeScale })` runs once a frame and
compares the world with what it saw last time:

| Change seen | Sound |
| --- | --- |
| A torpedo that was not there before | Tube firing; then, at 1× only, the torpedo's screws fading over about 13 seconds |
| Any torpedo still running, at 1× | A stopwatch tick each game second |
| A torpedo's state becomes `hit` | Explosion, delayed by range ÷ 1,640 yd/s (the speed of sound in sea water) and quieter with range |
| A torpedo's state becomes `dud` | A dull clang, delayed the same way |
| `scopeUp` becomes true | Water streaming off the head window as the scope clears the surface. Lowering it is silent |
| Scope up and exposure above 0.3 | A heartbeat, from 44 a minute and quiet up to 150 a minute and loud as exposure nears 1 |

Running sounds (screws, stopwatch) are dropped when the clock is above 1×, since they
belong to real time. One-off events and the heartbeat play at any speed; nothing plays
while paused. A new contact is adopted silently. Browsers only allow sound after a click or
key press, so the audio context is created on the first one. Output goes through a master
gain (the volume slider) and a limiter.

To add a sound, write a voice in `V` and a rule in `update()`. `Sound.play('explosion')`
in the console auditions any voice.

### Controller (`js/main.js`)

Holds the UI-side state the simulation does not need: selected class, the angle-on-the-bow
dial, spread, time scale, the current plot fit. It owns input (keys, drag, wheel, buttons),
the read-outs, the log and the debrief, and it remembers two things in `localStorage`: the
Lookouts setting and whether the tutorial has been seen.

Clock changes made by the player go through `requestTimeScale`, and scope changes through
`toggleScope`; these are where the "scope up with a fast clock" prompts live. The game's
own clock changes (new contact, tutorial steps) call `setTimeScale` directly and never ask.

### Tests

`npm test` runs `test/sim.test.js` against `sim.js` and the class data in `ships.js`:

- Course and angle on the bow are inverses.
- The solver's lead on a crossing target matches the sine rule.
- A perfect solution hits on every one of 200 scenario seeds.
- A wrong speed estimate misses ahead or astern as expected.
- The plot fit recovers course and speed from clean fixes.
- Scope exposure alerts the target, and scales with the Lookouts and weather multipliers.
- A pinned scenario is exactly what was asked for, and random ones start in sight and pass
  within reach.

The renderers have no automated tests. They were checked by eye with `tools/harness.js`.
Sound was checked by rendering each voice offline and measuring it, and by counting which
voices the game triggers in a scripted attack. Nobody has tuned it by ear yet.

## Historical basis and references

**How the sources were used.** The procedures and figures in this prototype were set from
general knowledge of the subject while the code was being written; no manual was open at
the time and nothing was transcribed from one. The documents below are where the real
equipment and procedures are described. Each was looked up afterwards (December 2026) to
confirm it exists and, where the table says so, to check a specific figure. That check
found one disagreement, noted below. Treat the game as *inspired by* these sources, not as
a faithful implementation of any of them.

### What the game takes from real practice

| In the game | Real counterpart | Checked against a source? |
| --- | --- | --- |
| TDC with a position keeper and an angle solver | Torpedo Data Computer Mark 3, built by Arma Corporation, which has exactly those two sections [1][2] | Yes: structure and names |
| Angle on the bow, gyro angle, track angle | Defined in the Submarine Torpedo Fire Control Manual [3] | Yes: definitions match the code's |
| "TDC check" after each mark; a good solution after three or four looks | How the position keeper was corrected by successive observations [2] | Yes: the museum's description |
| *Course from AoB → TDC* | Turning a bearing and an angle on the bow into target course, done on a hand-held circular calculator (the "Is-Was") | **No.** From memory. [5] and [6] are related hand angle solvers, not that device |
| Split-image stadimeter; telemeter scale in the reticle | Built into the attack periscope [4] | Yes: both exist as described |
| 1.5× and 6× power, 32° and 8° fields | Attack periscope optics [4] | **No.** From memory; not confirmed in the pages found |
| Range depends on a known masthead height, so misidentification gives a wrong range | Recognition manuals gave ship dimensions for use with the stadimeter [8] | Only that the manual exists. That it lists masthead heights is from memory |
| Mark 14 at 46 knots to 4,500 yards | Mark 14 high-speed setting [9][10] | Yes |
| 400-yard arming run | Mark 14 arming distance | **Disagrees.** One source gives 450 yards [10]. The game's 400 is unverified |
| Six bow tubes | Fleet-boat forward torpedo room | No. From memory |
| 8.5-knot flank bell submerged | Fleet-boat submerged speed | No. From memory |
| Log phrases such as "Bearing, mark!" | Standard submarine phraseology [7] | Only that the document exists; the wording was not compared |
| Mast, funnel and island arrangements used to tell classes apart | Merchant ship recognition practice [8] | No. The four classes are generic inventions, not entries from the manual |

### What is invented or simplified

- **The detection model** (range squared, own speed, the Lookouts and weather multipliers)
  is a game mechanic. It has no source.
- **The plot fit** is a least-squares line. A plotting party drew its line by eye.
- **Torpedoes** leave from the boat's centre and are on course at once. The real gyro angle
  included corrections for tube position and the torpedo's turn onto course [3], which the
  TDC computed and this game ignores.
- **The Mark 14's wartime faults** (deep running, premature and dud exploders) [9][10] are
  left out. Every fish that arrives armed goes off.
- **The stadimeter** here lifts a whole second image. The real one read range from a dial
  after the masthead height was set, and could also estimate course from the target's
  apparent length [4]. Neither is modelled.
- **The bearing ring** in the lens reads true bearing for convenience. A real
  periscope's ring is believed to have read relative bearing; this was not checked.
- **No radar or sonar ranging.** Sound gives a rough bearing only.
- **Sea and sky** follow textbook physics (deep-water wave dispersion, exponential haze,
  Lambert shading), not any naval source.
- **Target behaviour** when alerted (turn away, speed up, zigzag) is plausible but tuned
  for play, not drawn from convoy or merchant instructions.

### References

Primary documents, all transcribed or scanned online:

1. *Torpedo Data Computer Mark 3, Mods 5 to 12 inclusive*, Ordnance Pamphlet 1056, Bureau
   of Ordnance, June 1944. <https://legacy.maritime.org/doc/tdc/index.php>
2. "Torpedo Data Computer", USS *Pampanito* technical pages, San Francisco Maritime
   National Park Association. <https://www.maritime.org/tech/tdc.php>
3. *Submarine Torpedo Fire Control Manual*, US Navy.
   <https://legacy.maritime.org/doc/attack/index.php>
4. *Submarine Periscope Manual*, NavPers 16165, June 1946, in the series *The Fleet Type
   Submarine*. <https://maritime.org/doc/fleetsub/pscope/index.php>
5. *Torpedo Angle Solver Mark VIII Operating Instructions* (the "banjo").
   <https://maritime.org/doc/banjo/index.php>
6. *Torpedo Angle Solvers Mark 7 and Mods., Description and Instructions for Use*.
   <https://legacy.maritime.org/doc/pt/mk7iswas/index.php>
7. *Standard Submarine Phraseology*. <https://legacy.maritime.org/doc/subphrase/>
8. ONI 208-J, *Japanese Merchant Ship Recognition Manual*, Office of Naval Intelligence,
   with supplements. Index at <https://www.ibiblio.org/hyperwar/USN/ref/ONI/>

Secondary sources:

9. "Mark 14 torpedo", Wikipedia. <https://en.wikipedia.org/wiki/Mark_14_torpedo>
10. "Technical Report: Mk XIV Torpedo, Lessons for Today", *Naval History*, US Naval
    Institute, December 1992.
    <https://www.usni.org/magazines/naval-history/1992/december/technical-report-mk-xiv-torpedo-lessons-today>

Further reading, not consulted but the natural next sources if the model is taken further:

- *Current Doctrine, Submarines*, Naval History and Heritage Command.
  <https://history.navy.mil/research/library/online-reading-room/title-list-alphabetically/c/current-doctrine-submarines.html>
- Terry Lindell's Torpedo Data Computer page, USS *Cod* Submarine Memorial.
  <https://www.usscod.org/tdc.html>
- US torpedo data tables at NavWeaps. <https://www.navweaps.com/Weapons/WTUS_WWII.php>

## What is not modelled

- Torpedoes turn onto their gyro course instantly: no reach, turning circle or parallax.
- No duds, depth settings, or magnetic exploders. No escorts, no counter-attack.
- No stern tubes, no reloads, no battery or depth control.
- No speed estimate from propeller turn count or bow wave.
- No radar, no surface attacks, no convoys: one ship, one submerged approach.
