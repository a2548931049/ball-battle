/**
 * The roster.
 *
 * A character is a stat block plus trait parameters plus the art and captions
 * that go with it. Everything here is plain data: it drops straight into a
 * match config, survives `JSON.stringify`, and is the only file that knows a
 * character by name. `sim.js` sees stats and trait parameters; `traits.js` sees
 * trait parameters; the renderer sees strings that arrive on events.
 *
 * Balance notes for anything added here are in `docs/balance.md`. The short
 * version: tune for contested time, not for a 50% win rate, and never express a
 * character as a flat HP or damage edge.
 */

export const CHARACTERS = {
  /** The unmodified fighter everything else is measured against. */
  stock: {
    id: 'stock',
    name: 'Stock',
    display: 'Stock',
    color: { fill: '#f7d231', outline: '#6b5406' },
    stats: {},
    art: {},
  },

  /**
   * 深度求索娘 — the whale maid who freeloads.
   *
   * Design and sourcing in `docs/characters/deepseek-chan.md`. The one mechanic
   * is 「服务器繁忙，请稍后再试」, and the whole character turns on reading that
   * line literally: it says *retry*, not *free pass*. So the hit is queued, not
   * cancelled, and she pays it back with interest on the next one. She never
   * attacks — her damage is the opponent running into a whale that is eating.
   *
   * Measured against stock over 20,000 out-of-sample seeds:
   *   win 49.4% ±0.7   length 31.5 / 38.5s (stock: 31.7 / 40.5)
   *   collisions 0.455/s (stock 0.421)     contested 97.4% (stock 99.9%)
   *   reversals 96.4% (stock 75.6%)        photo finish 84.1% (stock 96.1%)
   *   blowouts 0.2% (stock 0.0%)           0 timeouts
   * She is not fragile to being tuned off centre: anywhere from an 18% to a 96%
   * win rate still keeps the bars together. See balance.md section 2.
   */
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    display: '深度求索娘',
    color: { fill: '#2f55a4', outline: '#101f3f' },
    stats: {
      // Big, because 大肥鱼 is the joke, and slow, because she is lazy — but the
      // pair has to be tuned on collisions per second, not on the adjectives.
      // 240/300 is "big and slow" and lands *below* stock's density; 280/320 is
      // also "big and slow" and lands above it.
      size: 280,
      speed: 320,
      // The price tag for the mechanic, and nothing more. It is close to stock
      // because deferring damage only moves it — it never removes it.
      damage: 44.3,
      lastStandText: '系统繁忙，请稍后再试',
      traits: {
        defer: {
          chance: 0.30,
          maxRun: 1,
          scriptFirst: true,
          busyText: '服务器繁忙，请稍后再试',
          retryText: '请求已重试',
        },
      },
    },
    art: {
      idle: 'assets/deepseek-front.png',
      win: 'assets/deepseek-singing.png',
    },
  },
};

/** A fighter spec for `createMatch`, from a character id. */
export function fighterFrom(id, overrides = {}) {
  const character = CHARACTERS[id];
  if (!character) throw new Error(`unknown character: ${id}`);
  return { name: character.name, ...character.stats, ...overrides };
}

export const CHARACTER_IDS = Object.keys(CHARACTERS);
