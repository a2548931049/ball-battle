/**
 * Seeded pseudo-random numbers.
 *
 * The whole point of this file: `Math.random()` is forbidden anywhere inside the
 * simulation. A match must replay identically from its seed — that is what lets
 * us simulate a fight first, look at the result ("who won, at what second, in how
 * many frames"), and only then decide the title card and the music. It is also
 * what makes a headless frame-by-frame render match the live preview exactly.
 */

/** mulberry32 — tiny, fast, and bit-identical across JS runtimes. */
export function makeRng(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Turn any string into a usable 32-bit seed, so seeds can be words. */
export function hashSeed(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value >>> 0;
  const text = String(value ?? '');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
