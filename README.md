# Ball Battle

A deterministic bounce-battle simulator for short-form video — the "two fighters
bounce around a box like a DVD screensaver and knock each other's health bar
down" format (Earclacks / SpennTF2 style).

Status: **the game works.** Character artwork is not wired in yet; fighters draw
as coloured placeholder squares, and the renderer already accepts cut-out PNGs
through `setSprites()`.

## Run it

ES modules need a real origin, so `file://` will not work:

```bash
python3 -m http.server 8080
# open http://localhost:8080/
```

Tune the numbers without rendering anything:

```bash
node tools/simulate.mjs --seeds 300
node tools/simulate.mjs --seed 42            # one match, full detail as JSON
node tools/simulate.mjs --damage 60 --speed 520 --hp 1500
```

## Why it is built this way

The physics in this format is about twenty lines. Everything that makes it
usable is around the edges, so the shape of the code is driven by two decisions.

**1. The simulation is deterministic and headless.**
`src/sim.js` has no DOM, no timers, no wall-clock time and no `Math.random` —
only a seeded PRNG and a fixed 1/60s step. Same seed plus same config gives the
same match, frame for frame, in the browser and in Node.

That is what makes the thing usable for video rather than just fun to watch. You
can run a match with no rendering, read off *who won, at what second and in how
many frames*, and only then decide the title card, the music and the cut. You
can re-roll seeds until you get the finish you want, and the render will match
the preview exactly. A real-time sim plus OBS gives you none of that.

**2. The renderer is a pure reader.**
`src/render.js` never writes to simulation state. Effects live in `src/fx.js`
and are driven entirely by events the simulation emits (`hit`, `wall`,
`laststand`, `ko`). The simulation runs in a fixed 1000x1000 unit arena that the
renderer scales onto whatever stage it is drawing, so a 540x960 preview and a
1080x1920 render are the identical fight at different pixel sizes.

```
src/rng.js      seeded PRNG (mulberry32)
src/sim.js      the simulation — the only thing that owns match state
src/fx.js       render-only effects, fed by simulation events
src/theme.js    colours and stage geometry
src/render.js   canvas renderer
index.html      live preview + controls
tools/simulate.mjs   headless batch runner, for tuning
```

## What the simulation actually does

Per tick: move, bounce off walls, resolve a body collision, apply damage, ramp
overtime. The parts that are not obvious, and the reason each exists:

**No gravity, no friction, constant speed.** This is a screensaver, not a
physics toy. Velocity is re-normalised to the fighter's configured speed on
every bounce, so float drift cannot make a fighter slowly speed up or grind to a
halt over a long match.

**Walls use `v = ±Math.abs(v)`, not `v *= -1`.** A fighter already travelling
away from a wall cannot be flipped back into it and stick there.

**Every bounce is jittered, and wall bounces curve toward the opponent.**
The jitter (±0.25 rad) stops the path settling into a repeating loop. The
opponent bias (16–40% of the angle to the other fighter) is the part that is
easy to miss: without it the two settle into separate orbits and the fight has
long dead stretches where nothing happens. Body collisions deliberately skip the
bias — steering them back together right after a hit makes them chain-hit.

**Headings are kept off the axes.** A fighter travelling exactly horizontally
ping-pongs between two walls forever and never meets anyone. `minAxisAngle`
forces the heading at least ~10° off any axis.

**Damage only fires on the approach frame.** Body collision resolves on the
shallower overlap axis, pushes each fighter out half the overlap, and swaps the
velocity component on that axis. Damage is applied only when the two were
actually closing (`(b.v - a.v) * dir < 0`), which is a natural i-frame — while
they are overlapping but separating, nothing is dealt. `hitCooldown` is a
belt-and-braces second guard.

**Hitstop.** On a landed hit the whole simulation freezes for 70ms while the
clock keeps running. This is most of what makes a hit feel like a hit.

**Overtime guarantees the match ends.** Damage multiplies 1.6x every 8s after
15s, with a sudden-death backstop at 70s and a hard cap at 120s. Without a ramp
two tanky fighters can trade for minutes, which is unusable as a short.

**Last stand.** Both fighters trade damage on every hit, so two evenly-matched
fighters tend to cross zero on the same blow — the first version drew 76% of
matches. Now the fighter that went into the fatal blow with more health survives
on 1 HP instead, which also happens to be the best moment in the format. Set
`rules.drawBreaker = false` to allow genuine double K.O.s.

Measured over 300 seeds at the default numbers:

```
match length     min 16.4s  median 31.0s  p95 40.8s  max 46.0s
hits per match   min 7  median 13  max 21
win split        145 / 150, 5 draws, 0 matches hit the time cap
```

## Credit

Mechanics were studied from [`genericperson123456/guy-maker`](https://github.com/genericperson123456/guy-maker),
the character editor for the battle sim this format comes from. **That
repository ships no licence, so no code from it is used here** — this is an
original implementation. What was taken is design knowledge, and it was worth
taking: the 1000 default HP, the cross-shaped health badge over the head, the
`±abs` wall bounce, the opponent-biased bounce variation, resolving a body
collision on the shallower axis, and the insight that gating damage on the
approach frame removes the need for a separate i-frame system.

The arena blue (`#0b8fd1`) and the black-framed square arena with caption bands
above and below are measured off the reference frame this project started from.

## Next

- Cut-out PNG fighters (`renderer.setSprites([img, img])` already works; the
  preview has file pickers). Needs sprite-aware sizing and a flip-toward-the-
  opponent option.
- Weapons / moves: an attack is a timeline of nodes (hitbox, projectile, wait,
  velocity, loop) hung off a collision, which is how the original gets its
  variety. The event system is already the right shape for it.
- Headless frame renderer: drive `step()` + `draw()` from Node with the same
  fixed tick, write PNGs, hand them to ffmpeg. This is the reason the simulation
  is deterministic, and it is a small file away.

## License

The original Ball Battle code and documentation are available under the
[MIT License](LICENSE). You may use, modify, distribute, and sell them.
Include the copyright and permission notices in all copies or substantial
portions of the software.

Character artwork, third-party designs, and trademarks are outside the
scope of this license. The [DeepSeek-chan design notes](https://github.com/a2548931049/ball-battle/blob/27f307b561068a04dcfbe737b3213ce733f6afc8/docs/characters/deepseek-chan.md)
credit 上善无形 for the original character 溟月 and flag possible
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
terms. Check the rights and attribution requirements for the artwork
separately before reusing it, especially in commercial projects.
