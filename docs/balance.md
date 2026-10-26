# What the engine does to characters

Measured, not guessed. Every number below comes from `tools/simulate.mjs` or a
headless sweep over 300–400 seeds against the stock fighters
(`hp 1000, size 190, speed 450, damage 46`). Read this before designing a
character, because the engine has one property that decides almost every
design question.

## The baseline

```
400 seeds, two stock fighters

match length     median 30.8s   p95 40.7s
hits per match   median 13
win split        49% / 51%, 6 draws, 0 timeouts
```

## 1. Both fighters always take exactly the same number of hits

`applyHit` damages *both* fighters on every body collision, so a "hit" is
always an exchange. Over 200 seeds, `hitsTaken` was identical for the two
fighters in **200 of 200 matches**. There is no such thing as landing more
hits than your opponent.

That single fact drives everything else: a match is not a contest of hits, it
is a race between two HP pools drained at a fixed, shared cadence. Who wins is
decided by the ratio `hp / opponent damage`, and the only noise in it is
`damageJitter`.

## 2. 75% of matches end on the last-stand rule

```
last stand fired        299/400  (75%)
K.O. landed in overtime 400/400  (100%)
winner's leftover HP    median 1,  p75 1,  max 112
```

Because the two health pools drain in lockstep and overtime multiplies damage
hard, both fighters usually cross zero on the same blow. `drawBreaker` then
saves whichever one went into that blow with more health, on 1 HP.

So the real win condition is not "drain the other pool first". It is:

> **have more HP than your opponent at the moment of the final exchange.**

The README calls last stand "the best moment in the format", and it is — but at
75% it is not a moment any more, it is the ending. Three out of four videos
would finish on the identical beat.

## 3. Flat stats are not a balance lever, they are a win switch

Give one fighter a permanent edge and the matchup stops being a fight:

| A's HP (B has 1000) | 980 | 995 | 1000 | 1005 | 1010 | 1020 | 1050 | 1100 |
|---|---|---|---|---|---|---|---|---|
| A wins | 31% | 44% | 49% | 54% | 59% | 67% | 88% | 99% |

| A's damage (B has 46) | 44 | 45 | 46 | 46.5 | 47 | 48 | 52 |
|---|---|---|---|---|---|---|---|
| A wins | 17% | 31% | 49% | 58% | 67% | 81% | 100% |

**+2% HP is worth ~18 points of win rate. +4% damage is worth ~32.** A fair
matchup needs HP matched to about ±0.5% and damage to about ±0.2 — which is
another way of saying you cannot express a character as a stat line.

Speed and size are the exception, and they are nearly free:

| | speed 150 | 300 | 450 | 600 | 800 |
|---|---|---|---|---|---|
| A wins | 51% | 48% | 49% | 52% | 51% |
| median length | 35.6s | 35.4s | 30.8s | 31.3s | 28.0s |

| | size 120 | 150 | 190 | 240 | 300 |
|---|---|---|---|---|---|
| A wins | 50% | 54% | 49% | 55% | 54% |
| median length | 36.0s | 33.4s | 30.8s | 28.2s | 26.1s |

Speed and size move pacing by ten seconds and win rate by at most five points.
They are the dials for *feel*; they cannot carry a gimmick.

A fighter parked at `speed 0` still loses or wins about half the time (48%) and
never deadlocks the match — the opponent's wall bounces curve toward it. Standing
still is safe to build on.

## 4. Variance is the only thing that buys an advantage back

`damageJitter` is the engine's existing variance dial, and it is strong enough
to drag a decisive edge back toward a coin flip. A fighter with +10% HP
(a 99% matchup) pulled back by widening only its own damage roll:

| A's damageJitter | 0 | 0.18 | 0.4 | 0.7 | 1.0 |
|---|---|---|---|---|---|
| A wins (with +10% HP) | 100% | 99% | 89% | 76% | 66% |

## 5. But variance only counts if it does not average out

There are ~13 exchanges in a match, so anything rolled once per exchange
averages away and behaves like a flat stat. A charge mechanic — "the longer
she goes without landing a hit, the harder the next one lands" — was
prototyped and measured:

| base damage with +0.12/s charge | 46 | 30 | 24 |
|---|---|---|---|
| A wins | 100% | 6% | 0% |
| lead changes (median) | 0 | 0 | 0 |

The gaps between hits *are* variable (median 1.67s, p90 5.25s, coefficient of
variation 0.89), but summed over 13 of them the total is near-constant. The
mechanic is a flat damage multiplier wearing a costume, and it produces the
same knife-edge win curve as section 3 — plus zero lead changes.

**A mechanic creates drama only if it is heavy-tailed: rare, large, and timed.**

Negating one whole exchange is exactly that, because of the overtime ramp:

| time | 15s | 23s | 31s | 39s | 47s |
|---|---|---|---|---|---|
| damage multiplier | 1.6x | 2.56x | 4.10x | 6.55x | 10.49x |
| one hit, as % of max HP | 7% | 12% | **19%** | **30%** | **48%** |

The median K.O. is at 31s. Preventing a single exchange there is worth ~19% of
a health bar; at 39s it is worth 30%. That is a swing nothing else in the
engine can produce.

## 6. The last stand has no frame of its own

`applyHit` restores the survivor to 1 HP and *then* filters for downed
fighters, so the K.O. is declared on the same tick. Measured over the 299
matches that had a last stand: the gap between the `laststand` event and the
`ko` event was **0 ticks in all 299**.

The survivor does not fight on. It survives and wins in the same instant, and
on screen the `LAST STAND` banner, the arena dim, the `K.O.` stamp and (0.55s
later) `WINNER WINS` all stack onto the same frames. The moment the README
calls "the best moment in the format" is never shown on its own.

This is a render-layer problem with a render-layer fix: when `fx.lastStand` is
set, hold the K.O. overlay for ~0.6s so the banner gets clear frames before the
stamp lands. `koOutro` is already 2.5s, so there is room. The simulation does
not need to change, which keeps it pure.

It is worth fixing before anything else here: it improves three out of four
matches at today's numbers, and it costs nothing.

## 7. Latent: sudden death is a damage *cut*

`damageMultiplier()` returns `suddenDeathFactor` (12x) for `time >= 70`, but the
normal ramp passes 12x at t=55s and reaches 26.8x by t=63s. If a match ever
reached 70 seconds, damage would **drop by half** at the moment sudden death
engaged.

No current configuration gets near it — by 63s a single hit does 123% of a full
health bar, and 0 of 400 matches reached even 50s. It is latent, not live. It
is worth fixing as `Math.max(ramp, suddenDeathFactor)` the first time a slower
character pushes the length distribution up.

## Design rules that follow

1. **Never give a character a flat HP or damage edge.** It is a 95–100% win
   switch, not flavour.
2. **Express a character as a conditional mechanic, and pay for it with a flat
   stat.** The mechanic supplies the variance and the identity; the stat is the
   price tag, and it is a precise one.
3. **Prefer mechanics that negate or duplicate a whole exchange**, late in the
   match, rarely. Per-hit percentage tweaks average out.
4. **Breaking the "equal hits taken" symmetry is a feature.** It is the only
   thing that makes the two health bars diverge, and the only thing that moves
   the last-stand rate off 75%.
5. **Every character must ship with its measured win rate against stock**, over
   at least 300 seeds, in the 45–55% band, with the length distribution and
   timeout count alongside it.
