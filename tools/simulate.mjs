#!/usr/bin/env node
/**
 * Headless match runner — the tuning and sanity-check tool.
 *
 * Runs a batch of seeds with no rendering and reports the distribution of match
 * lengths, hit counts and outcomes. Use it to land the damage/speed numbers on
 * a watchable length before touching the visuals, and to prove no seed
 * deadlocks or runs to the time limit.
 *
 *   node tools/simulate.mjs                  # 200 seeds, default fighters
 *   node tools/simulate.mjs --seeds 500
 *   node tools/simulate.mjs --seed 7 --verbose
 *   node tools/simulate.mjs --damage 60 --speed 520 --hp 1500
 */

import { runHeadless, DEFAULT_FIGHTER, TICK_HZ } from '../src/sim.js';

const args = parseArgs(process.argv.slice(2));

const fighterOverrides = {};
for (const key of ['hp', 'size', 'speed', 'damage']) {
  if (args[key] !== undefined) fighterOverrides[key] = Number(args[key]);
}

const fighters = [
  { name: 'Red', ...fighterOverrides },
  { name: 'Yellow', ...fighterOverrides },
];

if (args.seed !== undefined) {
  const result = runHeadless({ seed: Number(args.seed), fighters });
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

const count = Number(args.seeds ?? 200);
const results = [];
for (let seed = 1; seed <= count; seed++) results.push(runHeadless({ seed, fighters }));

const seconds = results.map((r) => r.koSeconds).sort((a, b) => a - b);
const hits = results.map((r) => r.hitCount).sort((a, b) => a - b);
const timeouts = results.filter((r) => r.endedBy === 'timeout');
const draws = results.filter((r) => r.winner === null);
const wins = [0, 1].map((i) => results.filter((r) => r.winner === i).length);

console.log(`seeds            ${count}`);
console.log(`fighters         hp=${fighters[0].hp ?? DEFAULT_FIGHTER.hp} size=${fighters[0].size ?? DEFAULT_FIGHTER.size} speed=${fighters[0].speed ?? DEFAULT_FIGHTER.speed} damage=${fighters[0].damage ?? DEFAULT_FIGHTER.damage}`);
console.log('');
console.log(`match length     min ${fmt(seconds[0])}s  p25 ${fmt(pct(seconds, 0.25))}s  median ${fmt(pct(seconds, 0.5))}s  p75 ${fmt(pct(seconds, 0.75))}s  p95 ${fmt(pct(seconds, 0.95))}s  max ${fmt(seconds[seconds.length - 1])}s`);
console.log(`hits per match   min ${hits[0]}  median ${pct(hits, 0.5)}  max ${hits[hits.length - 1]}`);
console.log(`frames to K.O.   median ${Math.round(pct(seconds, 0.5) * TICK_HZ)} @ ${TICK_HZ}fps`);
console.log('');
console.log(`win split        ${fighters[0].name} ${wins[0]}  |  ${fighters[1].name} ${wins[1]}  |  draws ${draws.length}`);
console.log(`hit the cap      ${timeouts.length}${timeouts.length ? `  (seeds ${timeouts.slice(0, 8).map((r) => r.seed).join(', ')}${timeouts.length > 8 ? ', …' : ''})` : ''}`);

if (args.verbose) {
  console.log('\nfirst 10 matches:');
  for (const r of results.slice(0, 10)) {
    const hp = r.fighters.map((f) => `${f.name} ${f.hp}`).join(' / ');
    console.log(`  seed ${String(r.seed).padStart(10)}  ${fmt(r.koSeconds)}s  ${String(r.hitCount).padStart(3)} hits  winner ${r.winnerName ?? 'draw'}  (${hp})`);
  }
}

const problems = [];
if (timeouts.length) problems.push(`${timeouts.length} match(es) ran to the ${results[0] && 'time limit'} instead of a K.O.`);
if (pct(seconds, 0.5) > 60) problems.push('median match is over a minute — too long for a short');
if (hits[0] < 3) problems.push('some matches end in under 3 hits — reads as a fluke, not a fight');
if (problems.length) {
  console.log('\nwarnings:');
  for (const problem of problems) console.log(`  - ${problem}`);
  process.exitCode = 1;
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

function fmt(value) {
  return (value ?? 0).toFixed(1);
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}
