# What the engine does to characters

Measured, not guessed. Numbers come from headless sweeps of 300–800 seeds against
the stock fighters (`hp 1000, size 190, speed 450, damage 46`), plus a few things
found by driving the real renderer. Read this before designing a character,
because the engine has one property that decides almost every design question.

## The baseline

```
800 seeds, two stock fighters

match length       median 31.3s   p95 40.7s   max 49.4s
collisions         median 13      0.416 per second
win split          49% / 51%, 11 draws, 0 timeouts
lead changes       1.78 per match
winner's leftover  median 1 HP
photo finish       97%   (winner ends on <=5% of a health bar)
blowout             0%   (winner ends on >=20%)
last stand          75%
```

## 1. Both fighters always take exactly the same number of hits

`applyHit` damages *both* fighters on every body collision, so a "hit" is always
an exchange. `hitCooldown` is a match-level rule rather than a per-fighter one,
so the cooldown `continue` either fires for both directions or neither.

This is structural, not incidental. It was checked across nine configurations ×
400 seeds — asymmetric size/speed/hp, `drawBreaker: false`, `hitCooldown` at 0,
0.5 and 2.0 — with **zero counterexamples**, and instrumenting 4692 approach
collisions found **zero** cases where only one side was gated.

There is no such thing as landing more hits than your opponent. A match is not a
contest of hits; it is a race between two health pools drained at a shared
cadence, and the only noise in it is `damageJitter`.

## 2. The real win condition, and the shape of the ending

```
last stand fired          75% of matches
K.O. landed in overtime   100%
winner's leftover HP      median 1,  p75 1,  max 113
photo finish (<=5%)       97%
blowout (>=20%)            0%
```

Because the two pools drain in lockstep and overtime multiplies damage hard, both
fighters usually cross zero on the same blow, and `drawBreaker` saves whichever
went into it with more health. So the win condition is not "drain the other pool
first". It is:

> **have more HP than your opponent at the moment of the final exchange.**

And the *shape* of the ending is nearly fixed: **97% of matches end with the
winner on a sliver, and none end in a blowout.** That one-HP finish is this
format's signature, and it is the thing to protect. It is easy to read the 75%
last-stand figure as monotony and go looking for variety; the measurement that
matters is the photo-finish rate, and a mechanic that trades it away for
"different endings" is usually trading down.

(With `drawBreaker: false`, 305/400 matches are draws — 76%, matching the figure
the README records from the first version.)

## 3. Flat stats are not a balance lever, they are a win switch

| A's HP (B has 1000) | 980 | 995 | 1000 | 1005 | 1010 | 1020 | 1050 | 1100 |
|---|---|---|---|---|---|---|---|---|
| A wins | 31% | 44% | 49% | 54% | 59% | 67% | 88% | 99% |

| A's damage (B has 46) | 44 | 45 | 46 | 46.5 | 47 | 48 | 52 |
|---|---|---|---|---|---|---|---|
| A wins | 17% | 31% | 49% | 58% | 67% | 81% | 100% |

**+2% HP is worth ~18 points of win rate. +4% damage is worth ~32.** A fair
matchup needs HP matched to about ±0.5%, which is another way of saying you
cannot express a character as a stat line.

Speed and size are the exception, and they are nearly free on win rate while
moving pacing a lot:

| | speed 150 | 300 | 450 | 600 | 800 |
|---|---|---|---|---|---|
| A wins | 51% | 48% | 49% | 52% | 51% |
| median length | 35.6s | 35.4s | 30.8s | 31.3s | 28.0s |

| | size 120 | 150 | 190 | 240 | 300 |
|---|---|---|---|---|---|
| A wins | 50% | 54% | 49% | 55% | 54% |
| median length | 36.0s | 33.4s | 30.8s | 28.2s | 26.1s |

A bigger body shortens the match and raises collisions per second; a lower speed
lengthens it and lowers them. **They trade against each other, so a "big and
slow" character has to be tuned on the ratio, not on the vibe** — `size 240 /
speed 300` lands at 0.384 collisions/s (below stock), while `size 280 / speed
320` lands at 0.444 (above it).

A fighter parked at `speed 0` still wins about half the time (48%) and never
deadlocks the match — the opponent's wall bounces curve toward it. Standing still
is safe to build on.

## 4. Variance is the only thing that buys an advantage back

`damageJitter` is the engine's existing variance dial, and it is strong enough to
drag a decisive edge back toward a coin flip. A fighter with +10% HP (a 99%
matchup) pulled back by widening only its own damage roll:

| A's damageJitter | 0 | 0.18 | 0.4 | 0.7 | 1.0 |
|---|---|---|---|---|---|
| A wins (with +10% HP) | 100% | 99% | 89% | 76% | 66% |

## 5. But variance only counts if it does not average out

There are ~13 exchanges in a match, so anything rolled once per exchange averages
away and behaves like a flat stat. A charge mechanic — "the longer she goes
without landing a hit, the harder the next one lands" — was prototyped and
measured:

| base damage with +0.12/s charge | 46 | 30 | 24 |
|---|---|---|---|
| A wins | 100% | 6% | 0% |
| lead changes | 0 | 0 | 0 |

The gaps between hits *are* variable (median 1.67s, p90 5.25s, coefficient of
variation 0.89), but summed over 13 of them the total is near-constant. The
mechanic is a flat damage multiplier wearing a costume, and it produces the same
knife-edge win curve as section 3 — plus zero lead changes.

The same trap catches healing. "Heal back a fraction of the damage you take"
measured **zero lead changes in every configuration tried**, because the healing
correlates perfectly with the opponent's output and the two bars stay locked.

**A mechanic creates drama only if it decouples the two health bars.** The
overtime ramp is what gives a single decoupled exchange its weight:

| time | 15s | 23s | 31s | 39s | 47s |
|---|---|---|---|---|---|
| damage multiplier | 1.6x | 2.56x | 4.10x | 6.55x | 10.49x |
| one hit, as % of max HP | 7% | 12% | **19%** | **30%** | **48%** |

The median K.O. is at 31s. Moving a single exchange there is worth ~19% of a
health bar; at 39s it is worth 30%.

**But "decoupled" does not have to mean "deleted."** Deleting an exchange
outright spreads the two bars apart and costs the photo finish: measured over 800
seeds, a character who simply negates 30% of incoming hits drops the photo-finish
rate from 97% to 47% and raises blowouts from 0% to 17%. *Deferring* the same
damage — queue it, settle it together with the next hit actually taken — keeps the
bars close (photo finish 87%, blowouts 1%) while producing **5.2 lead changes per
match against stock's 1.78**. Same meme, same frequency, opposite effect on the
ending. Prefer rearranging damage in time over removing it.

## 6. The last stand has no frame of its own

`applyHit` restores the survivor to 1 HP and *then* filters for downed fighters,
so the K.O. is declared on the same tick. Over the 299 matches that had a last
stand, the gap between the `laststand` event and the `ko` event was **0 ticks in
all 299**.

The survivor does not fight on. It survives and wins in the same instant, and on
screen the `LAST STAND` banner, the arena dim, the white flash, the `K.O.` stamp
and (0.55s later) `WINNER WINS` all stack onto the same frames. The moment the
README calls "the best moment in the format" is never shown on its own.

Render-layer problem, render-layer fix: when `fx.lastStand` is set, hold the K.O.
overlay for ~0.6s so the banner gets clear frames before the stamp lands.
`koOutro` is already 2.5s, so there is room, and the simulation does not change.

It is worth doing before anything else here: it improves three out of four
matches at today's numbers, and it costs nothing.

## 7. Latent: sudden death is a damage *cut*

`damageMultiplier()` returns `suddenDeathFactor` (12x) for `time >= 70`, but the
normal ramp passes 12x at **t = 55.02s** and reaches **26.84x** by t = 63s. If a
match reached 70 seconds, damage would **fall to 44.7% of what it had been** at
the moment sudden death engaged.

No stock configuration gets near it (max 49.4s over 800 seeds), but it is one
knob away: a deferral mechanic at 30% keeps the mirror match under 45s, while the
same mechanic at 50% puts 2/400 mirror matches past 70s, and two fighters at
`damage 2` put 58/60 there.

`Math.max(ramp, rules.suddenDeathFactor)` fixes it and is **bit-identical below
70s**, so it cannot disturb any existing seed. Note the side effect: with the
default ramp, `suddenDeathFactor: 12` then becomes dead config — it only ever
binds if `overtimeFactor` is lowered or `overtimeStep` raised. Either raise it to
something that is actually a backstop (40+) or change its comment to say it is a
floor.

## Known issues found while measuring

Each of these was reproduced; none is caused by the character work.

**The hit flash on a sprite is a rectangle, not a silhouette.** `drawFighter`
sets `globalCompositeOperation = 'source-atop'` and fills the sprite's rect, but
the destination is the opaque arena, so the fill lands everywhere inside that
rect — transparent pixels included. Measured by diffing a flash-on against a
flash-off frame: **99% of the drawn image's rectangle changes, versus 2% of the
hitbox margins outside it.** The hit flash is the most frequent effect in the
format, so this blocks sprite characters generally, not just one of them.

**Sprites are fitted by `min`, so the hitbox is wider than the art.**
`drawFighter` scales artwork to fit inside the `size × size` box preserving
aspect, so a portrait cut-out fills the box vertically and leaves air at the
sides. For a 440×578 cut-out in a 240-unit box the drawn width is 183 units —
**24% of the hitbox is phantom**, and two such fighters bounce off each other
with ~58 units of visible air between them. README's "Next" already calls for
sprite-aware sizing; this is what it means numerically.

**Non-finite stats crash with an unhelpful error.** `sim.js:405` reads
`state.fighters.find((f) => f.hp > 0).index`, which is unreachable with valid
input but throws `Cannot read properties of undefined` as soon as one fighter's
`hp` or `damage` is `NaN`/`undefined` — object spread copies `undefined` keys, so
`DEFAULT_FIGHTER` does not backstop them. Reachable today from `index.html`
(`Number("abc")`) and from `tools/simulate.mjs --damage abc`. Validate in
`makeFighter`, and use `1 - downed[0].index` for the survivor.

**`runHeadless`'s guard reads `DEFAULT_RULES`, not the match's rules.** With a
per-match `maxSeconds` above the default, the loop runs out of guard and returns
a half-finished match with `endedBy: null` — which `tools/simulate.mjs` does not
count as a timeout, so the "0 timeouts" check silently passes. Read
`state.rules`, and mark truncation explicitly.

**The same collision is resolved twice.** `hitstop` is 4.2 ticks and
`hitCooldown` is 7.2, so a pair still overlapping when hitstop ends gets
re-resolved while the cooldown is active: 631 occurrences over 300 matches, all
at a gap of 6 or 7 ticks. No damage is dealt, but `varyBounce` runs again and
burns two `state.rng` draws. Harmless today; it is the reason the next item
matters.

**An exchange where neither side takes damage is completely silent.** The
`if (!dealt[0] && !dealt[1]) return;` guard sits *after* `varyBounce` but *before*
`state.hitstop` and the `hit` event, so the two bounce apart with no hitstop, no
shake, no ring, no sparks. This never happens between two stock fighters, but a
mirror match of two fighters who can cancel their incoming damage hits it **1.71
times per match**. Push the `hit` event and the hitstop *before* the guard, with
`damage: [0, 0]` — `fx.js` already skips zero-damage popups, so that buys back
the impact for free.

## Design rules that follow

1. **Never give a character a flat HP or damage edge.** It is a 95–100% win
   switch, not flavour.
2. **Express a character as a conditional mechanic, and pay for it with a flat
   stat.** The mechanic supplies the variance and the identity; the stat is the
   price tag, and it is a precise one.
3. **Rearrange damage in time rather than deleting it.** Deleting decouples the
   bars but spreads them; deferring decouples them and keeps them close.
4. **Tune size and speed together on collisions-per-second**, not separately.
5. **Every character ships with its measured numbers** against stock, over at
   least 300 seeds: win rate in the 45–55% band, 0 timeouts, median length no
   worse than ~40s, collisions/second no worse than stock's 0.416, and the
   photo-finish and blowout rates alongside them.
