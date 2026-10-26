/**
 * Deterministic ball-battle simulation.
 *
 * No DOM, no timers, no `Math.random`, no wall-clock time. Same seed + same
 * config => same match, frame for frame, in the browser and in Node. The
 * renderer is a pure reader of this state; everything it needs to spark an
 * effect arrives as an event.
 *
 * Co-ordinates: a fixed 1000x1000 arena in simulation units, y growing
 * downward. The renderer scales that onto whatever stage size it draws at, so a
 * 540x960 preview and a 1080x1920 render run the identical simulation.
 *
 * Mechanics studied from genericperson123456/guy-maker (the editor for the
 * battle sim these videos come from). That repo ships no licence, so nothing is
 * copied — see README.md for what was learned and re-implemented here.
 */

import { makeRng, hashSeed } from './rng.js';
import { initTraits, runExchangeTraits } from './traits.js';

export const TICK_HZ = 60;
export const TICK = 1 / TICK_HZ;

export const DEFAULT_RULES = {
  arena: { w: 1000, h: 1000 },

  /** Freeze the whole simulation briefly on a landed hit. This is most of the "punch". */
  hitstop: 0.07,
  /** Belt-and-braces i-frames. The approach check below already prevents most double-hits. */
  hitCooldown: 0.12,
  /** How long a fighter reads as "just got hit". Short and hard beats long and soft. */
  flash: 0.1,

  /** Width of the random angle nudge applied on every bounce, in radians. */
  bounceJitter: 0.5,
  /** How hard a *wall* bounce curves back toward the opponent, as [min, max]. */
  seekBias: [0.16, 0.4],
  /** Keep a fighter at least this far (radians) off a pure horizontal/vertical path. */
  minAxisAngle: 0.18,

  /**
   * Both fighters trade damage on every body hit, so two evenly-matched
   * fighters tend to cross zero on the same blow. A draw is almost never what
   * you want on camera, so the one that went into the blow with more health
   * survives on 1 HP instead — which also happens to be the best moment in the
   * whole format. Set false to allow genuine double K.O.s.
   */
  drawBreaker: true,

  /** Damage ramp, so a match can never stall out into an unwatchable stalemate. */
  overtimeAt: 15,
  overtimeStep: 8,
  overtimeFactor: 1.6,
  /** Hard backstop: past this, every hit is close to fatal. */
  suddenDeathAt: 70,
  suddenDeathFactor: 12,
  /** Absolute cap. If this is ever reached, the healthier fighter is declared the winner. */
  maxSeconds: 120,
  /**
   * A floor under the ramp past `suddenDeathAt`, not a replacement for it. The
   * default ramp overtakes this at t=55s, so at these numbers it never binds.
   */

  /** How long the simulation keeps ticking after the K.O., for the outro. */
  koOutro: 2.5,
};

export const DEFAULT_FIGHTER = {
  name: 'Fighter',
  hp: 1000,
  /** Side length in simulation units. ~19% of the arena, matching the reference frame. */
  size: 190,
  /** Simulation units per second. */
  speed: 450,
  /** Damage dealt to the opponent on a body hit, before the overtime multiplier. */
  damage: 46,
  /** Fraction either side of `damage` the roll can land, so numbers do not look canned. */
  damageJitter: 0.18,
  /** Degrees per second of spin. 0 reads best for cut-out people. */
  rotateSpeed: 0,
  /**
   * Character behaviour, as plain data so a match config stays JSON. Keys are
   * looked up in `traits.js`; the simulation itself knows nothing about any
   * particular character. See `characters.js` for the presets.
   */
  traits: {},
  /** Optional caption for this fighter's last stand, in place of "LAST STAND". */
  lastStandText: '',
};

/* ------------------------------------------------------------------ setup */

export function createMatch(config = {}) {
  const rules = {
    ...DEFAULT_RULES,
    ...config.rules,
    arena: { ...DEFAULT_RULES.arena, ...(config.rules && config.rules.arena) },
    seekBias: [...((config.rules && config.rules.seekBias) || DEFAULT_RULES.seekBias)],
  };

  const seed = hashSeed(config.seed ?? 1);
  const rng = makeRng(seed);

  const state = {
    seed,
    rng,
    rules,
    tick: 0,
    time: 0,
    status: 'running', // 'running' | 'ko' | 'done'
    hitstop: 0,
    koAt: null,
    winner: null, // index, or null for a draw
    loser: null,
    endedBy: null, // 'ko' | 'timeout'
    events: [],
    fighters: [],
  };

  const specs = config.fighters && config.fighters.length ? config.fighters : [{}, {}];
  state.fighters = specs.slice(0, 2).map((spec, index) => makeFighter(spec, index, state));
  return state;
}

function makeFighter(spec, index, state) {
  const base = { ...DEFAULT_FIGHTER, ...spec };

  // Object spread copies `undefined` keys, so DEFAULT_FIGHTER does not backstop
  // a stat that arrives undefined or NaN from a text input or a CLI flag. One
  // NaN propagates into hp and then every downstream comparison reads false,
  // which used to surface as an unrelated crash several functions later.
  for (const key of ['hp', 'size', 'speed', 'damage', 'damageJitter', 'rotateSpeed']) {
    if (!Number.isFinite(base[key])) {
      throw new TypeError(`fighter ${index} has a non-finite ${key}: ${base[key]}`);
    }
  }

  const maxHp = Math.max(1, Math.round(base.hp));
  const fighter = {
    index,
    name: base.name || `Fighter ${index + 1}`,
    size: base.size,
    speed: base.speed,
    damage: base.damage,
    damageJitter: base.damageJitter,
    rotateSpeed: base.rotateSpeed,
    hp: maxHp,
    maxHp,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    rotation: 0,
    flashUntil: -1,
    hitCooldownUntil: -1,
    hitsDealt: 0,
    hitsTaken: 0,
    damageDealt: 0,
    traits: base.traits || {},
    lastStandText: base.lastStandText || '',
    /**
     * Traits roll on their own stream, never on `state.rng`. The physics stream
     * is a single sequence and every draw from it shifts everything downstream,
     * so a trait drawing from it would silently re-roll every stored seed. With
     * a private stream per fighter, a match whose fighters have no traits
     * replays frame for frame against the version before traits existed.
     */
    traitRng: makeRng(state.seed ^ Math.imul(0x9e3779b9, index + 1)),
  };
  initTraits(fighter);
  place(fighter, index, state);
  return fighter;
}

/**
 * Opposite corners, aimed roughly at each other — the reference frame opens with
 * one fighter high-right and one low-left.
 */
function place(fighter, index, state) {
  const { arena } = state.rules;
  const anchors = [
    { x: 0.3, y: 0.7, heading: -Math.PI / 4 },
    { x: 0.7, y: 0.3, heading: (3 * Math.PI) / 4 },
  ];
  const anchor = anchors[index % anchors.length];
  const half = fighter.size / 2;

  fighter.x = clamp(arena.w * (anchor.x + (state.rng() - 0.5) * 0.08), half, arena.w - half);
  fighter.y = clamp(arena.h * (anchor.y + (state.rng() - 0.5) * 0.08), half, arena.h - half);

  const angle = anchor.heading + (state.rng() - 0.5) * 0.9;
  fighter.vx = Math.cos(angle) * fighter.speed;
  fighter.vy = Math.sin(angle) * fighter.speed;
}

/* ------------------------------------------------------------- simulation */

/** Advance exactly one tick. The only way time moves. */
export function step(state) {
  if (state.status === 'done') return state;

  state.tick += 1;
  state.time = state.tick * TICK;

  if (state.status === 'ko') {
    if (state.time >= state.koAt + state.rules.koOutro) state.status = 'done';
    return state;
  }

  // Hitstop freezes the fight but not the clock — that is what sells the impact.
  if (state.hitstop > 0) {
    state.hitstop = Math.max(0, state.hitstop - TICK);
    return state;
  }

  moveAndBounceWalls(state);
  resolveBodyCollision(state);
  enforceTimeLimit(state);
  return state;
}

/** Run `seconds` of simulation. Returns the number of ticks actually taken. */
export function advance(state, seconds) {
  const ticks = Math.max(0, Math.round(seconds * TICK_HZ));
  for (let i = 0; i < ticks && state.status !== 'done'; i++) step(state);
  return ticks;
}

/** Take the events queued since the last call. The renderer drives its effects off these. */
export function drainEvents(state) {
  if (!state.events.length) return [];
  const events = state.events;
  state.events = [];
  return events;
}

function moveAndBounceWalls(state) {
  const { arena } = state.rules;

  for (let i = 0; i < state.fighters.length; i++) {
    const fighter = state.fighters[i];
    if (fighter.hp <= 0) continue;
    const opponent = state.fighters[1 - i];
    const half = fighter.size / 2;

    fighter.x += fighter.vx * TICK;
    fighter.y += fighter.vy * TICK;
    fighter.rotation += (fighter.rotateSpeed * Math.PI) / 180 * TICK;

    let hitX = false;
    let hitY = false;

    // `±Math.abs(v)` rather than `v *= -1`: a fighter already travelling away
    // from the wall cannot be flipped back into it and stick there.
    if (fighter.x - half < 0) {
      fighter.x = half;
      fighter.vx = Math.abs(fighter.vx);
      hitX = true;
    } else if (fighter.x + half > arena.w) {
      fighter.x = arena.w - half;
      fighter.vx = -Math.abs(fighter.vx);
      hitX = true;
    }

    if (fighter.y - half < 0) {
      fighter.y = half;
      fighter.vy = Math.abs(fighter.vy);
      hitY = true;
    } else if (fighter.y + half > arena.h) {
      fighter.y = arena.h - half;
      fighter.vy = -Math.abs(fighter.vy);
      hitY = true;
    }

    if (hitX || hitY) {
      varyBounce(state, fighter, opponent, hitX, hitY);
      state.events.push({
        type: 'wall',
        time: state.time,
        fighter: i,
        x: fighter.x,
        y: fighter.y,
        axisX: hitX,
        axisY: hitY,
      });
    }
  }
}

/**
 * Re-aim a fighter after a bounce.
 *
 * Three jobs, and all three matter:
 *  1. Random jitter, so the path never settles into a repeating loop.
 *  2. On a *wall* bounce, curve back toward the opponent — without this the two
 *     drift into separate orbits and the fight has long dead stretches. Passing
 *     no opponent (a body collision) skips the bias, otherwise they would be
 *     steered straight back into each other and chain-hit.
 *  3. Re-normalise to the configured speed, so float drift cannot make a
 *     fighter slowly speed up or grind to a halt over a long match.
 */
function varyBounce(state, fighter, opponent, lockX = false, lockY = false) {
  const rules = state.rules;
  const speed = fighter.speed;
  const signX = Math.sign(fighter.vx) || 1;
  const signY = Math.sign(fighter.vy) || 1;

  let angle = Math.atan2(fighter.vy, fighter.vx) + (state.rng() - 0.5) * rules.bounceJitter;

  if (opponent && opponent.hp > 0) {
    const want = Math.atan2(opponent.y - fighter.y, opponent.x - fighter.x);
    const delta = Math.atan2(Math.sin(want - angle), Math.cos(want - angle));
    const [low, high] = rules.seekBias;
    angle += delta * (low + state.rng() * (high - low));
  }

  let vx = Math.cos(angle) * speed;
  let vy = Math.sin(angle) * speed;

  // A bounce may never send the fighter back through the wall it just touched.
  if (lockX && Math.sign(vx) !== signX) vx = -vx;
  if (lockY && Math.sign(vy) !== signY) vy = -vy;

  const unflattened = unflatten(vx, vy, speed, rules.minAxisAngle);
  fighter.vx = unflattened.vx;
  fighter.vy = unflattened.vy;
}

/**
 * Keep the heading off the axes. A fighter travelling exactly horizontally will
 * ping-pong between two walls forever and never meet anyone — the single most
 * common way one of these simulations deadlocks.
 */
function unflatten(vx, vy, speed, minAngle) {
  let angle = Math.atan2(vy, vx);
  const axis = Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
  const offset = angle - axis;
  if (Math.abs(offset) < minAngle) angle = axis + (offset < 0 ? -minAngle : minAngle);
  return { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed };
}

/**
 * Body collision between the two fighters: AABB overlap, resolved on the
 * shallower axis (the one they actually came in through), each pushed out half
 * the overlap, and the velocity component on that axis swapped — equal-mass
 * elastic, which is what reads as a clean "bonk".
 */
function resolveBodyCollision(state) {
  const [a, b] = state.fighters;
  if (a.hp <= 0 || b.hp <= 0) return;

  const reach = a.size / 2 + b.size / 2;
  const overlapX = reach - Math.abs(b.x - a.x);
  const overlapY = reach - Math.abs(b.y - a.y);
  if (overlapX <= 0 || overlapY <= 0) return;

  let approaching;

  if (overlapX < overlapY) {
    const dir = Math.sign(b.x - a.x) || 1;
    a.x -= (dir * overlapX) / 2;
    b.x += (dir * overlapX) / 2;
    approaching = (b.vx - a.vx) * dir < 0;
    if (approaching) {
      const swap = a.vx;
      a.vx = b.vx;
      b.vx = swap;
    }
  } else {
    const dir = Math.sign(b.y - a.y) || 1;
    a.y -= (dir * overlapY) / 2;
    b.y += (dir * overlapY) / 2;
    approaching = (b.vy - a.vy) * dir < 0;
    if (approaching) {
      const swap = a.vy;
      a.vy = b.vy;
      b.vy = swap;
    }
  }

  // Still overlapping but already separating: push apart, do not count a hit.
  // This is the natural i-frame — damage only ever fires on the approach frame.
  if (!approaching) return;

  varyBounce(state, a, null);
  varyBounce(state, b, null);
  applyHit(state, a, b);
}

function applyHit(state, a, b) {
  const rules = state.rules;
  const multiplier = damageMultiplier(state);
  const hpBefore = [a.hp, b.hp];

  /**
   * Three passes, and the split is load-bearing.
   *
   * Pass one rolls both directions and nothing else, in the same order and with
   * the same number of `state.rng()` draws as before traits existed — that is
   * what keeps stored seeds replaying identically. Pass two hands the whole
   * exchange to the traits, which may rewrite either number but roll only on
   * their own streams. Pass three applies the result.
   *
   * `delivered` is "this direction was not gated by i-frames", which is a
   * different question from "this direction did damage": a trait is allowed to
   * zero a hit, and such a hit still has to arm the cooldown. Skipping that
   * re-rolls the same physical collision ~7 ticks later, when hitstop has ended
   * but the cooldown has not, and is worth about nine points of win rate.
   */
  const delivered = [false, false];
  const draft = [0, 0];

  for (const [attacker, defender] of [[a, b], [b, a]]) {
    if (state.time < defender.hitCooldownUntil) continue;
    const roll = 1 + (state.rng() - 0.5) * 2 * attacker.damageJitter;
    delivered[defender.index] = true;
    draft[defender.index] = Math.max(1, Math.round(attacker.damage * roll * multiplier));
  }

  if (!delivered[0] && !delivered[1]) return;

  const dealt = runExchangeTraits(state, { fighters: [a, b], delivered, damage: draft, multiplier });

  for (const [attacker, defender] of [[a, b], [b, a]]) {
    const i = defender.index;
    if (!delivered[i]) continue;
    defender.hitCooldownUntil = state.time + rules.hitCooldown;
    if (!dealt[i]) continue;
    defender.hp = Math.max(0, defender.hp - dealt[i]);
    defender.flashUntil = state.time + rules.flash;
    defender.hitsTaken += 1;
    attacker.hitsDealt += 1;
    attacker.damageDealt += dealt[i];
  }

  // Last stand: pull one fighter back from a double K.O.
  if (rules.drawBreaker && a.hp <= 0 && b.hp <= 0 && hpBefore[0] !== hpBefore[1]) {
    const survivor = hpBefore[0] > hpBefore[1] ? a : b;
    survivor.hp = 1;
    state.events.push({
      type: 'laststand',
      time: state.time,
      fighter: survivor.index,
      text: survivor.lastStandText,
      x: survivor.x,
      y: survivor.y,
    });
  }

  // The hitstop and the impact fire for any delivered exchange, even one both
  // fighters shrugged off. They bounce apart either way, and an exchange with
  // no shake, no ring and no sparks reads as the renderer having dropped a
  // frame — which is exactly what a mirror match of two cancelling fighters
  // used to produce, about 1.7 times a match.
  state.hitstop = rules.hitstop;
  state.events.push({
    type: 'hit',
    time: state.time,
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    damage: dealt,
    /** Where each fighter stood, so a damage number can land clear of both bodies. */
    at: [{ x: a.x, y: a.y }, { x: b.x, y: b.y }],
    multiplier,
    overtime: multiplier > 1,
  });

  const downed = state.fighters.filter((fighter) => fighter.hp <= 0);
  if (downed.length) declareEnd(state, downed.length === 2 ? null : 1 - downed[0].index, 'ko');
}

/**
 * The ramp that guarantees every match ends. Without it a pair of tanky
 * fighters can trade for minutes, which is unusable as a short.
 */
function damageMultiplier(state) {
  const rules = state.rules;
  if (state.time < rules.overtimeAt) return 1;
  const steps = Math.floor((state.time - rules.overtimeAt) / rules.overtimeStep) + 1;
  const ramp = Math.pow(rules.overtimeFactor, steps);
  // A floor, not an override. At the default numbers the ramp passes 12x at
  // t=55s and reaches 26.8x by t=63s, so returning `suddenDeathFactor` flat
  // meant damage *dropped* to 44.7% the moment sudden death engaged. Identical
  // below 70s, so no stored seed moves.
  if (state.time >= rules.suddenDeathAt) return Math.max(ramp, rules.suddenDeathFactor);
  return ramp;
}

function enforceTimeLimit(state) {
  if (state.status !== 'running') return;
  if (state.time < state.rules.maxSeconds) return;
  const [a, b] = state.fighters;
  const winner = a.hp === b.hp ? null : a.hp > b.hp ? 0 : 1;
  declareEnd(state, winner, 'timeout');
}

function declareEnd(state, winnerIndex, endedBy) {
  state.status = 'ko';
  state.koAt = state.time;
  state.winner = winnerIndex;
  state.loser = winnerIndex === null ? null : 1 - winnerIndex;
  state.endedBy = endedBy;
  state.hitstop = 0;
  state.events.push({
    type: 'ko',
    time: state.time,
    winner: winnerIndex,
    loser: state.loser,
    endedBy,
    x: winnerIndex === null ? state.rules.arena.w / 2 : state.fighters[1 - winnerIndex].x,
    y: winnerIndex === null ? state.rules.arena.h / 2 : state.fighters[1 - winnerIndex].y,
  });
}

/* --------------------------------------------------------------- headless */

/**
 * Run a whole match with no rendering and report what happened.
 *
 * This is the piece that makes the thing usable for video: simulate first, read
 * off the winner and the exact frame count, then build the cut around it.
 */
export function runHeadless(config = {}) {
  const state = createMatch(config);
  const hits = [];
  // Off `state.rules`, not the defaults: a match with a raised `maxSeconds` used
  // to run out of guard and return a half-finished result with `endedBy: null`,
  // which reads as "no timeout" in the tooling.
  let guard = Math.ceil((state.rules.maxSeconds + state.rules.koOutro + 5) * TICK_HZ);

  while (state.status !== 'done' && guard-- > 0) {
    step(state);
    for (const event of drainEvents(state)) if (event.type === 'hit') hits.push(event);
  }

  return {
    seed: state.seed,
    /** True if the guard ran out before the match finished — never expected. */
    truncated: state.status !== 'done',
    winner: state.winner,
    winnerName: state.winner === null ? null : state.fighters[state.winner].name,
    endedBy: state.endedBy,
    koSeconds: state.koAt,
    koTick: state.koAt === null ? null : Math.round(state.koAt * TICK_HZ),
    totalTicks: state.tick,
    totalSeconds: state.time,
    hitCount: hits.length,
    fighters: state.fighters.map((f) => ({
      name: f.name,
      hp: f.hp,
      maxHp: f.maxHp,
      hitsDealt: f.hitsDealt,
      hitsTaken: f.hitsTaken,
      damageDealt: f.damageDealt,
    })),
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
