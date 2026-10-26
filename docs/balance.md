# What the engine does to characters

Measured, not guessed. Read this before designing a character.

**The one-line version: the thing to tune for is not a 50% win rate, it is a
health bar that stays close.** Those are different, and the difference is the
most useful thing in this document — see section 2.

## How these numbers were produced

The simulation runs about 5,000 matches per second headless, so there is no
excuse for a small sample. Everything below is n ≥ 20,000 unless stated.

Three rules, learned the hard way after an earlier draft of this file got
several things wrong at n=400:

1. **Put a confidence interval on every rate.** At n=600 the 95% interval on a
   win rate is ±4 points — wider than most of the differences people try to
   read off these tables.
2. **Sweep on one batch of seeds, confirm on another.** Configurations that
   share a seed batch share a ±2-point common-mode error (their errors
   correlate at r ≈ 0.86 within a family), so the best-looking row in a sweep is
   usually the luckiest one, not the best one. Sweep at n ≥ 2,000, then re-run
   the finalists on fresh seeds at n ≥ 10,000.
3. **Only compare drama metrics between matchups with similar win rates.** A
   96%-win matchup has almost no lead changes *by arithmetic*, with or without a
   mechanic. Measuring "drama" on an unbalanced matchup measures the imbalance.

Seeds 1..N are fine as independent samples (variance ratio 1.03 against theory,
zero autocorrelation). `hashSeed` is the identity on numbers, so an integer seed
goes straight into mulberry32 — the mixing is all in the generator, and it is
good enough.

## The baseline

```
n = 100,000, two stock fighters (hp 1000, size 190, speed 450, damage 46)

win split        49.6% / 49.5%, 0.9% draws
match length     median 31.6s   p95 40.4s   p99.9 50.0s   max 60.9s
                 98 of 100,000 matches reach 50s; none reaches 70s
collisions       0.423 per second
damage numbers   0.845 per second
contested time   99.8% of frames with the two bars within 10% of each other
reversal rate    75.6% of matches, the eventual loser led at some point
HP gap swing     0.052 of a health bar
photo finish     96.1% (winner ends on <=5% of a bar)
blowout           0.0% (winner ends on >=20%)
last stand       75%
```

## 1. Both fighters always take exactly the same number of hits

`applyHit` damages *both* fighters on every body collision, so a "hit" is always
an exchange. `hitCooldown` is a match-level rule, not a per-fighter one, so the
cooldown `continue` fires for both directions or neither.

**This is a property of the code, not a statistic.** It holds for every
configuration — 24,000 matches across twelve extreme configurations (hp 3000,
damage 5, damage 200, size 60, size 400, speed 0, speed 2000, jitter 0, jitter
1.5) produced zero exceptions, as it must.

There is no such thing as landing more hits than your opponent. A match is a race
between two pools drained at a shared cadence, and the only noise in it is
`damageJitter`.

## 2. Win rate is a bad target. Contested time is the real one.

This is the most load-bearing measurement here. Two characters, both winning
about 95% of the time against stock:

| | win | contested time | reversal rate | lead changes | photo finish |
|---|---|---|---|---|---|
| deferral mechanic at `damage 49` | 95.7% | **90.9%** | 43.2% | 1.40 | 66.0% |
| flat stats, `hp 1600 / speed 220 / damage 30` | 93.4% | **6.8%** | 6.5% | 0.04 | 87.0% |

Same win rate. One of them is a fight that happens to end the same way most
times; the other is over in the first five seconds and then runs for another
thirty. **The win rate cannot tell them apart. Contested time can.**

How far a matchup can be pushed before it stops being watchable, using one
character and changing only its damage (n = 10,000 each):

| damage | win | contested | reversal | photo | blowout |
|---|---|---|---|---|---|
| 40 | 18.2% | 89.7% | 99.9% | 53.8% | 0.3% |
| 42 | 30.9% | 96.1% | 99.7% | 73.2% | 0.1% |
| 44.3 | 50.4% | 97.2% | 95.9% | 83.7% | 0.2% |
| 45.5 | 64.8% | 96.2% | 88.3% | 82.9% | 0.7% |
| 47 | 82.8% | 94.3% | 71.1% | 78.2% | 1.4% |
| 49 | 95.7% | 90.9% | 43.2% | 66.0% | 3.2% |
| 52 | 99.8% | 81.5% | 14.7% | 39.7% | 9.1% |
| 56 | 100.0% | 64.6% | 2.8% | 13.1% | 22.7% |

**Anything from an 18% to a 96% win rate still makes watchable video** with this
mechanic. It only falls apart past 99%, where the bars finally come apart. A
roster does not need every character at 50%; it needs every character to keep
the bars together while it wins or loses.

So: tune for **contested time ≥ ~85%, photo finish ≥ ~50%, blowout ≤ ~5%**, and
treat win rate as a sanity check rather than a target. Where a character *does*
need to be centred — a mirror-of-the-week, a "who wins?" format — the band is
narrow and expensive to hit, so hit it with the protocol at the top, not by eye.

## 3. Flat stats are a win switch, and they are the boring kind of strong

| A's HP (B has 1000) | 980 | 995 | 1000 | 1005 | 1010 | 1020 | 1050 | 1100 |
|---|---|---|---|---|---|---|---|---|
| A wins | 31.8% | 45.1% | 49.9% | 54.4% | 59.0% | 67.6% | 87.2% | 99% |

| A's damage (B has 46) | 45 | 46 | 46.5 | 47 | 48 |
|---|---|---|---|---|---|
| A wins | 31.6% | 49.9% | 59.1% | 67.8% | 81% |

**+2% HP is worth ~18 points of win rate.** This is half structural: both sides
lose the same amount on every exchange, so the initial HP difference is nearly
conserved all the way to the final blow.

What makes flat stats the wrong tool is not the steepness — it is the table in
section 2. A flat-stat advantage pulls the bars apart from the first exchange
and never lets them back together, so it buys a win and spends the whole match.

**Speed and size, by contrast, have no effect on who wins at all** (n = 20,000
each; stock is 49.78 ± 0.69):

| | speed 150 | 300 | 600 | 800 | size 120 | 150 | 240 | 300 |
|---|---|---|---|---|---|---|---|---|
| A wins | 49.4% | 49.4% | 49.4% | 49.7% | 49.6% | 49.5% | 49.9% | 50.0% |
| collisions/s | 0.333 | 0.340 | 0.466 | 0.549 | 0.334 | 0.369 | 0.498 | 0.613 |
| median length | 35.5s | 35.5s | 30.9s | 28.0s | 35.2s | 33.6s | 28.9s | 25.9s |

(An earlier draft reported these as moving the win rate "by at most five
points". That was n=400 noise. The real figure is zero, which makes them *more*
useful, not less.)

They are the pacing dials, and they fight each other: a bigger body raises
collisions per second, a lower speed lowers it. **Tune the pair on
collisions/second, not on vibes** — `size 240 / speed 300` lands at 0.391, below
stock's 0.423, while `size 280 / speed 320` lands at 0.456, above it. Both sound
like "big and slow".

A fighter parked at `speed 0` still wins 49.3% and never deadlocks — the
opponent's wall bounces curve toward it. Standing still is safe to build on.

## 4. What actually moves the ending

The 75% last-stand rate is not a fixed property of the engine. It is mostly
`damageJitter = 0.18` — a window narrow enough to keep the two bars nearly
synchronised, but not zero (at zero, every match is a draw):

| both fighters' damageJitter | 0 | 0.18 | 0.5 | 1.0 |
|---|---|---|---|---|
| last stand | 0% | 75.9% | 43.8% | 24.4% |
| draws | 100% | 0.9% | 0.3% | 0.1% |
| **photo finish** | 100% | **96.3%** | **66.7%** | **39.1%** |

So widening the jitter does move the last-stand rate — **by wrecking the photo
finish.** It makes endings different, not better. That distinction is the whole
game: a mechanic is worth something only if it changes the *shape* of the ending
while keeping the bars together, and the jitter dial cannot do that.

## 5. Variance only counts if it does not average out

There are ~13 exchanges per match, so anything rolled once per exchange averages
away. Every candidate below was **first tuned to ~50% win**, then measured on
fresh seeds at n = 20,000 — which is the only way these comparisons mean
anything:

| mechanic | tuned damage | win | lead | reversal | swing | contested | photo | last stand |
|---|---|---|---|---|---|---|---|---|
| stock vs stock | — | 49.6% | 1.80 | 75.6% | 0.052 | 99.9% | 96.1% | 75% |
| charge: idle time buffs next hit | 35.9 | 50.7% | 1.75 | 83.6% | 0.090 | 96.6% | 79.1% | 55% |
| heal back 50% of damage taken | 33.4 | 50.2% | 0.41 | **49.1%** | 0.167 | **73.6%** | 94.9% | 72% |
| enrage ×2 below 30% HP | 39.1 | 49.7% | 0.50 | **56.7%** | 0.127 | 89.8% | 93.0% | 68% |
| negate 30% of incoming | 30.5 | 49.3% | 2.43 | 87.0% | 0.238 | 80.1% | **46.3%** | 30% |
| **defer 30% of incoming** | 44.3 | 49.7% | **5.12** | **96.2%** | 0.127 | **97.4%** | 84.2% | 59% |

Reading this honestly:

- **Healing and enraging are worse than doing nothing.** Both drop the reversal
  rate *below* stock. Healing correlates perfectly with the opponent's output,
  so it locks the bars rather than separating them; enraging only engages in the
  last exchange or two, where overtime has already decided things.
- **The charge mechanic is not the dud an earlier draft called it.** Tuned
  properly it beats stock slightly (reversal 83.6% vs 75.6%). It was previously
  "measured" only at 100% and 6% win rates, where the lead-change count is zero
  by arithmetic. The earlier conclusion was right by luck and the evidence was
  invalid; the honest verdict is "a small real improvement, much weaker than
  deferring".
- **Negating an exchange and deferring it are nothing alike.** Deleting the
  damage separates the bars (swing 0.238) and costs half the photo finishes.
  Queueing the same damage and settling it with the next hit keeps the bars
  together (contested 97.4%) *and* triples the lead changes. **Prefer
  rearranging damage in time over removing it.**

The overtime ramp is what gives a moved exchange its weight:

| time | 15s | 23s | 31s | 39s | 47s |
|---|---|---|---|---|---|
| damage multiplier | 1.6x | 2.56x | 4.10x | 6.55x | 10.49x |
| one hit, as % of max HP | 7% | 12% | **19%** | **30%** | **48%** |

## 6. The last stand has no frame of its own

`applyHit` restores the survivor to 1 HP and *then* filters for downed fighters,
so the K.O. is declared on the same tick — **0 ticks apart in all 299 matches
that had one.** The survivor does not fight on; it survives and wins in the same
instant, and the `LAST STAND` banner, the white flash, the arena dim, the `K.O.`
stamp and (0.55s later) `WINNER WINS` all land on the same frames.

Render-layer fix: when `fx.lastStand` is set, hold the K.O. overlay ~0.6s.
`koOutro` is already 2.5s, so there is room, and the simulation does not change.
Worth doing before anything else here — it improves three matches in four.

## 7. Sudden death is a damage *cut*, and it is reachable

`damageMultiplier()` returns `suddenDeathFactor` (12x) for `time >= 70`, but the
ramp passes 12x at **t = 55.02s** and reaches **26.84x** by t = 63s. Past 70
seconds, damage **falls to 44.7% of what it had been.**

It is not hypothetical. Over 20,000 mirror matches, a character built on
*negating* 30% of incoming damage put **3 matches past 70 seconds**. (The
deferral build does not: 0 in 100,000, across every configuration tried, with a
shorter tail than stock — p99.9 of 44.0s against stock's 50.0s.) So whether this
bug is live depends on the character, which is the worst kind of latent.

`Math.max(ramp, rules.suddenDeathFactor)` fixes it and is bit-identical below
70s, so it cannot disturb any existing seed. Side effect: with the default ramp,
`suddenDeathFactor: 12` then becomes dead config. Either raise it to something
that is actually a backstop (40+) or change its comment to say it is a floor.

## Known issues found while measuring

**The hit flash on a sprite is a rectangle, not a silhouette.** `drawFighter`
sets `globalCompositeOperation = 'source-atop'` and fills the sprite's rect, but
the destination is the opaque arena, so the fill lands everywhere inside that
rect — transparent pixels included. Diffing a flash-on frame against a flash-off
one: **99% of the drawn image's rectangle changes, versus 2% of the margins
outside it.** The hit flash is the most frequent effect in the format, so this
blocks sprite characters generally. Fix: build the white-out on an offscreen
transparent layer, where `source-atop` masks to the artwork's own alpha, and
stamp that down.

**Sprites are fitted by `min`, so the hitbox is wider than the art.** A 440×578
cut-out in a 240-unit box draws 183 units wide — **24% of the hitbox is
phantom**, and two such fighters bounce apart with ~58 units of visible air
between them. Fit by width instead and let tall art overhang.

**Non-finite stats crash with an unhelpful error.** `sim.js:405` reads
`state.fighters.find((f) => f.hp > 0).index`, unreachable with valid input but
throwing `Cannot read properties of undefined` as soon as one fighter's `hp` or
`damage` is `NaN`/`undefined` — object spread copies `undefined` keys, so
`DEFAULT_FIGHTER` does not backstop them. Reachable from `index.html`
(`Number("abc")`) and `tools/simulate.mjs --damage abc`. Validate in
`makeFighter`, and use `1 - downed[0].index`.

**`runHeadless`'s guard reads `DEFAULT_RULES`.** With a per-match `maxSeconds`
above the default it returns a half-finished match with `endedBy: null`, which
`tools/simulate.mjs` does not count as a timeout — so a "0 timeouts" check
passes on a truncated run.

**The same collision is resolved twice.** `hitstop` is 4.2 ticks, `hitCooldown`
7.2, so a still-overlapping pair is re-resolved while the cooldown is active:
631 occurrences over 300 matches, all at a gap of 6 or 7 ticks. No damage, but
`varyBounce` runs again and burns two `state.rng` draws. This is why the next
item matters, and why a trait that cancels damage must still arm
`hitCooldownUntil` — not doing so re-rolls the same collision and is worth 9
points of win rate.

**An exchange where neither side takes damage is completely silent.** The
`if (!dealt[0] && !dealt[1]) return;` guard sits *after* `varyBounce` but
*before* `state.hitstop` and the `hit` event, so the two bounce apart with no
hitstop, shake, ring or sparks. Never happens between stock fighters; happens
**1.71 times per match** in a mirror of two fighters who can cancel incoming
damage. Push the `hit` event and the hitstop *before* the guard with
`damage: [0, 0]` — `fx.js` already skips zero-damage popups.

## Design rules that follow

1. **Tune for contested time, not for 50%.** ≥85% contested, ≥50% photo finish,
   ≤5% blowout. A character is allowed to be strong; it is not allowed to pull
   the bars apart.
2. **Never express a character as a flat HP or damage edge.** It is the one kind
   of strong that is also boring, and it is a 95–100% switch besides.
3. **Rearrange damage in time rather than deleting it.**
4. **Tune size and speed together on collisions/second.** They cancel.
5. **Measure three densities, not one**: collisions/second, damage numbers per
   second, and readable events per second (numbers plus whatever the mechanic
   puts on screen). A mechanic that removes a number has to put something back.
6. **Follow the protocol at the top of this file**: CIs on everything, sweep and
   confirm on different seeds, drama metrics only at matched win rates, and
   p99.9 rather than max for anything about length.
