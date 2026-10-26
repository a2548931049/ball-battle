/**
 * Character behaviour.
 *
 * A trait is a named entry here plus a block of parameters on a fighter, so a
 * whole match stays JSON-serialisable and `sim.js` never learns the name of any
 * character. `characters.js` is the only place that knows which trait belongs
 * to whom.
 *
 * There is exactly one hook, and it is deliberately wide:
 *
 *   exchange(state, ex, self, params)
 *
 * It is called once per body collision, after both damage rolls are drawn and
 * before either is applied, and it may rewrite either number. A narrower set of
 * hooks (one for incoming, one for outgoing) was tried first and covered only
 * one of six candidate mechanics — half of them need to see the whole exchange,
 * write the *other* fighter, or run before the draw-breaker comparison. One
 * wide hook also resists growing a seventh: there is nowhere to add one.
 *
 * Two rules a trait may not break:
 *
 *  1. **Roll on `self.traitRng`, never on `state.rng`.** The physics stream is a
 *     single sequence; one extra draw from it re-rolls every stored seed.
 *  2. **Do not touch `hp` directly.** Express everything as damage, and let
 *     `applyHit` apply it — the draw-breaker and the K.O. check both read `hp`
 *     immediately afterwards.
 */

/** Set up whatever per-match state a fighter's traits need. */
export function initTraits(fighter) {
  for (const name of Object.keys(fighter.traits)) {
    const trait = TRAITS[name];
    if (!trait) throw new Error(`unknown trait: ${name}`);
    if (trait.init) trait.init(fighter, fighter.traits[name]);
  }
}

/**
 * Hand the whole exchange to both fighters' traits, in index order, and return
 * the final damage pair. `ex.delivered[i]` says fighter i was not gated by
 * i-frames; `ex.damage[i]` is what it is about to take.
 */
export function runExchangeTraits(state, ex) {
  for (const self of ex.fighters) {
    for (const name of Object.keys(self.traits)) {
      TRAITS[name].exchange(state, ex, self, self.traits[name]);
    }
  }
  return ex.damage;
}

function emit(state, self, label, text, amount) {
  state.events.push({
    type: 'trait',
    time: state.time,
    fighter: self.index,
    label,
    text,
    amount,
    // The renderer cannot reach the character data, so an effect has to arrive
    // carrying everything it needs to draw itself, position included.
    x: self.x,
    y: self.y,
  });
}

export const TRAITS = {
  /**
   * Defer the hit instead of taking it: it goes on a queue and settles, at face
   * value, together with the next hit actually taken.
   *
   * The obvious version of this mechanic deletes the hit outright. Measured over
   * 20,000 matches that is much worse: deleting an exchange pulls the two health
   * bars apart, and the photo-finish rate — the winner ending on a sliver, which
   * is this format's signature — falls from 96% to 47% while blowouts climb from
   * 0% to 16%. Queueing the same damage at the same rate keeps the bars together
   * (contested time 97%) and still triples the lead changes. Rearranging damage
   * in time beats removing it.
   *
   * params:
   *   chance      probability an incoming hit is deferred
   *   maxRun      how many may be deferred back to back before one must settle.
   *               1 gives a strict defer-then-settle rhythm and caps what a
   *               single settlement can be worth; without it a run of deferrals
   *               compounds into a one-shot and blowouts come back.
   *   scriptFirst force the very first one, so the gag lands on the opening
   *               collision (~0.4s) instead of a median of 4.6s in
   *               and never at all in 1 match in 50
   *   busyText    caption while it is queued
   *   retryText   caption when it settles
   */
  defer: {
    init(fighter) {
      fighter.defer = { owed: 0, run: 0, seen: 0 };
    },

    exchange(state, ex, self, params) {
      const i = self.index;
      if (!ex.delivered[i]) return;

      const queue = self.defer;
      const capped = queue.run >= (params.maxRun ?? 1);
      const scripted = params.scriptFirst && queue.seen === 0;
      queue.seen += 1;

      if (!capped && (scripted || self.traitRng() < params.chance)) {
        queue.owed += ex.damage[i];
        queue.run += 1;
        ex.damage[i] = 0;
        emit(state, self, 'BUSY', params.busyText, queue.owed);
        return;
      }

      queue.run = 0;
      if (queue.owed > 0) {
        ex.damage[i] += queue.owed;
        emit(state, self, 'RETRY', params.retryText, queue.owed);
        queue.owed = 0;
      }
    },
  },
};
