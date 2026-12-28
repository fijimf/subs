# Fire Control

A prototype to find out whether WWII US submarine torpedo fire control is fun as a game.
You are the approach party: look through the periscope, work out the target's range,
bearing, course and speed, feed the Torpedo Data Computer, and shoot.

## Run

No build step and no dependencies. Either open `index.html` directly, or:

```
npm start        # serves http://127.0.0.1:8642
npm test         # unit tests for the simulation maths (Node 20+)
```

Add `?seed=42` to the URL to replay a particular contact.

## Tutorial and difficulty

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

## How to play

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

After the attack the plot shows her actual track and the log compares each shot's solution
with the truth.

## What is modelled

- Target on a steady course until alerted. Four merchant classes with different sizes,
  masthead heights and speeds.
- Periscope with correct angular sizes: 32° field at 1.5×, 8° at 6×. The ship is a small 3D
  model drawn at her true aspect, so angle on the bow is something you actually have to read.
- Split-image stadimeter, telemeter reticle, bearing ring.
- TDC position keeper (carries the target forward on the set course and speed) and angle
  solver (gyro angle, track angle, torpedo run).
- Mark 14 at 46 knots, 4,500 yards, 400-yard arming run.

Observation error is not simulated with dice. It all comes from your own hand and eye.

## What is not (yet)

- Torpedoes turn onto their gyro course instantly: no reach, turning circle or parallax.
- No duds, depth settings, or magnetic exploders. No escorts, no counter-attack.
- No stern tubes, no reloads, no battery or depth control.
- No speed estimate from propeller turn count or bow wave.

## Layout

```
index.html         page and panel layout
css/style.css
js/sim.js          world, target behaviour, torpedoes, TDC maths (no DOM; tested in Node)
js/ships.js        ship classes and the silhouette renderer
js/periscope.js    periscope view
js/plot.js         plotting board
js/tutorial.js     the coach: tutorial steps and their checks
js/main.js         game loop, controls, read-outs
test/sim.test.js
```
