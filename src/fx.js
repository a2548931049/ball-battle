/**
 * Render-only effects: screen shake, impact sparks, damage popups, hit rings,
 * the K.O. timeline.
 *
 * None of this feeds back into the simulation — it is driven entirely by the
 * events the simulation emits. It is still seeded and advanced on the same
 * fixed tick as the simulation, so a headless frame-by-frame render produces
 * the same sparks in the same places as the live preview.
 *
 * Effects are where the format lives. The physics is twenty lines; the reason
 * a hit *reads* as a hit is the hitstop (in sim.js), the flash, the shake and
 * the number flying off the top of someone's head.
 */

import { makeRng, hashSeed } from './rng.js';

const POPUP_LIFE = 0.95;
const SPARK_LIFE = 0.55;
const RING_LIFE = 0.42;
const TOAST_LIFE = 1.0;
/**
 * How long the K.O. overlay waits when a last stand fired on the same tick.
 *
 * It always does: `applyHit` restores the survivor to 1 HP and then declares the
 * K.O., so the two events are 0 ticks apart in every match that has one. Without
 * a hold, the banner, the white flash, the dim and the giant K.O. stamp all land
 * on the same frames and the moment is never actually shown. `koOutro` is 2.5s,
 * so this is borrowed from slack.
 */
const KO_HOLD = 0.6;

export function createFx(seed = 1, colors = []) {
  const rng = makeRng(hashSeed(seed) ^ 0x5bf03635);

  return {
    rng,
    colors,
    time: 0,
    shake: 0,
    shakeX: 0,
    shakeY: 0,
    flash: 0,
    ko: null, // { t, winner, loser, endedBy }
    pendingKo: null, // a K.O. waiting out KO_HOLD so the last stand gets its own frames
    lastStand: null, // { t, fighter, text }
    popups: [],
    sparks: [],
    rings: [],
    toasts: [],

    ingest(events) {
      for (const event of events) ingestOne(this, event);
    },

    update(dt) {
      this.time += dt;

      // Exponential decay reads better than linear — a sharp jolt that settles.
      this.shake *= Math.exp(-dt * 13);
      if (this.shake < 0.02) this.shake = 0;
      this.shakeX = (this.rng() - 0.5) * 2 * this.shake;
      this.shakeY = (this.rng() - 0.5) * 2 * this.shake;

      this.flash = Math.max(0, this.flash - dt * 7);

      advance(this.popups, dt, (popup) => {
        popup.y += popup.vy * dt;
        popup.vy *= 0.9;
      });
      advance(this.sparks, dt, (spark) => {
        spark.x += spark.vx * dt;
        spark.y += spark.vy * dt;
        spark.vy += 1500 * dt;
        spark.vx *= 0.97;
      });
      advance(this.rings, dt, null);
      advance(this.toasts, dt, (toast) => {
        toast.y += toast.vy * dt;
        toast.vy *= 0.86;
      });

      if (this.pendingKo) {
        this.pendingKo.wait -= dt;
        if (this.pendingKo.wait <= 0) {
          this.ko = this.pendingKo.ko;
          this.pendingKo = null;
        }
      }
      if (this.ko) this.ko.t += dt;
      if (this.lastStand) {
        this.lastStand.t += dt;
        if (this.lastStand.t > 1.6) this.lastStand = null;
      }
    },

    reset() {
      this.time = 0;
      this.shake = 0;
      this.shakeX = 0;
      this.shakeY = 0;
      this.flash = 0;
      this.ko = null;
      this.pendingKo = null;
      this.lastStand = null;
      this.popups.length = 0;
      this.sparks.length = 0;
      this.rings.length = 0;
      this.toasts.length = 0;
    },
  };
}

function ingestOne(fx, event) {
  if (event.type === 'hit') {
    const heavy = event.multiplier > 1;
    fx.shake = Math.min(26, fx.shake + (heavy ? 20 : 13));
    fx.flash = Math.max(fx.flash, heavy ? 0.34 : 0.2);

    fx.rings.push({ x: event.x, y: event.y, born: fx.time, life: RING_LIFE, from: 26, to: 210 });
    burst(fx, event.x, event.y, heavy ? 22 : 15, heavy ? 1300 : 1000);

    // One number per fighter that lost health, thrown clear of the bodies on
    // the side away from the impact — a number sitting on top of a fighter is
    // unreadable, and tinting it that fighter's colour makes it worse.
    for (let i = 0; i < event.damage.length; i++) {
      if (!event.damage[i]) continue;
      const spot = (event.at && event.at[i]) || { x: event.x, y: event.y };
      const away = Math.sign(spot.x - event.x) || (i === 0 ? -1 : 1);
      fx.popups.push({
        x: spot.x + away * 175,
        y: spot.y + 20,
        vy: -230,
        born: fx.time,
        life: POPUP_LIFE,
        text: `-${event.damage[i]}`,
        color: '#ffffff',
        scale: heavy ? 1.3 : 1,
      });
    }
    return;
  }

  if (event.type === 'wall') {
    fx.shake = Math.min(26, fx.shake + 2.4);
    burst(fx, event.x, event.y, 4, 420, 0.34);
    return;
  }

  if (event.type === 'trait') {
    // Generic by construction: the effect layer never learns which character
    // sent this, it just draws the string the simulation handed it.
    const settling = event.label === 'RETRY';
    fx.toasts.push({
      x: event.x,
      y: event.y,
      vy: -150,
      born: fx.time,
      life: TOAST_LIFE,
      text: event.text || event.label,
      amount: event.amount,
      accent: settling,
    });
    if (settling) fx.shake = Math.min(26, fx.shake + 6);
    return;
  }

  if (event.type === 'laststand') {
    fx.lastStand = { t: 0, fighter: event.fighter, text: event.text || '', x: event.x, y: event.y };
    // The payoff gets the frame to itself; a system toast left over from two
    // exchanges ago is just clutter on top of it.
    fx.toasts.length = 0;
    fx.shake = Math.min(30, fx.shake + 22);
    fx.flash = Math.max(fx.flash, 0.5);
    fx.rings.push({ x: event.x, y: event.y, born: fx.time, life: 0.7, from: 30, to: 340 });
    burst(fx, event.x, event.y, 26, 1500);
    return;
  }

  if (event.type === 'ko') {
    const ko = { t: 0, winner: event.winner, loser: event.loser, endedBy: event.endedBy };
    // Hold the stamp if a last stand just fired, so that beat gets clear frames.
    if (fx.lastStand && fx.lastStand.t < 0.001) fx.pendingKo = { wait: KO_HOLD, ko };
    else fx.ko = ko;
    fx.shake = 30;
    fx.flash = 0.95;
    fx.rings.push({ x: event.x, y: event.y, born: fx.time, life: 0.8, from: 40, to: 460 });
    burst(fx, event.x, event.y, 34, 1600);
  }
}

function burst(fx, x, y, count, speed, lifeScale = 1) {
  for (let i = 0; i < count; i++) {
    const angle = fx.rng() * Math.PI * 2;
    const velocity = speed * (0.35 + fx.rng() * 0.65);
    fx.sparks.push({
      x,
      y,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity - 90,
      size: 11 + fx.rng() * 18,
      born: fx.time,
      life: SPARK_LIFE * lifeScale * (0.6 + fx.rng() * 0.7),
    });
  }
}

function advance(list, dt, mutate) {
  for (let i = list.length - 1; i >= 0; i--) {
    const item = list[i];
    item.age = (item.age ?? 0) + dt;
    if (item.age >= item.life) {
      list.splice(i, 1);
      continue;
    }
    if (mutate) mutate(item, dt);
  }
}

function colorFor(fx, index) {
  const entry = fx.colors[index];
  return (entry && entry.fill) || '#ffffff';
}

/** 0 -> 1 over an item's lifetime. */
export function progress(item) {
  return Math.min(1, (item.age ?? 0) / item.life);
}
