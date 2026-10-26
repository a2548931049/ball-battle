#!/usr/bin/env node
/**
 * Headless match runner — the tuning and sanity-check tool.
 *
 * Runs a batch of seeds with no rendering and reports what the matchup looks
 * like. Use it to land a character on a watchable fight before touching the
 * visuals, and to prove no seed deadlocks or runs to the time limit.
 *
 *   node tools/simulate.mjs                            # stock vs stock
 *   node tools/simulate.mjs --a deepseek --b stock
 *   node tools/simulate.mjs --a deepseek --b deepseek --seeds 20000
 *   node tools/simulate.mjs --a deepseek --seed 7      # one match, as JSON
 *   node tools/simulate.mjs --damage 60 --speed 520    # override both fighters
 *
 * Read `docs/balance.md` before trusting a small run. Two things from it are
 * built into the report below:
 *
 *  - **Win rate is not the target.** It is a guardrail. The number that decides
 *    whether a matchup is watchable is contested time, and a 95%-win matchup can
 *    be perfectly good video while a 93%-win one is over in five seconds.
 *  - **n=600 proves nothing.** The 95% interval on a win rate at 600 seeds is
 *    ±4 points, wider than most differences people try to read. The simulation
 *    does ~5,000 matches a second; use 20,000 and sweep on one seed range
 *    (`--seeds`) before confirming on another (`--from`).
 */

import { createMatch, step, drainEvents, runHeadless, TICK_HZ } from '../src/sim.js';
import { CHARACTERS, CHARACTER_IDS, fighterFrom } from '../src/characters.js';

const args = parseArgs(process.argv.slice(2));

if (args.list) {
  for (const id of CHARACTER_IDS) {
    const c = CHARACTERS[id];
    console.log(`  ${id.padEnd(12)} ${c.display}${Object.keys(c.stats.traits || {}).length ? '  [' + Object.keys(c.stats.traits).join(', ') + ']' : ''}`);
  }
  process.exit(0);
}

const overrides = {};
for (const key of ['hp', 'size', 'speed', 'damage']) {
  if (args[key] !== undefined) overrides[key] = Number(args[key]);
}

const aId = String(args.a ?? 'stock');
const bId = String(args.b ?? 'stock');
for (const id of [aId, bId]) {
  if (!CHARACTERS[id]) {
    console.error(`unknown character "${id}" — try one of: ${CHARACTER_IDS.join(', ')}`);
    process.exit(2);
  }
}
const fighters = [fighterFrom(aId, overrides), fighterFrom(bId, overrides)];
// Two of the same character need distinguishable names in the report.
if (aId === bId) {
  fighters[0] = { ...fighters[0], name: `${fighters[0].name} 1` };
  fighters[1] = { ...fighters[1], name: `${fighters[1].name} 2` };
}

if (args.seed !== undefined) {
  console.log(JSON.stringify(runHeadless({ seed: Number(args.seed), fighters }), null, 2));
  process.exit(0);
}

const count = Number(args.seeds ?? 2000);
const from = Number(args.from ?? 1);
const report = sweep(fighters, count, from);
print(report);

/* ------------------------------------------------------------------- run */

function sweep(spec, n, from) {
  const stats = {
    wins: [0, 0], draws: 0, timeouts: 0, truncated: 0,
    lastStand: 0, photo: 0, blowout: 0, reversal: 0, over70: 0,
    lens: [], hits: [], collisions: [], numbers: [], toasts: [],
    leads: [], contested: [],
  };

  for (let i = 0; i < n; i++) {
    const state = createMatch({ seed: from + i, fighters: spec });
    let guard = Math.ceil((state.rules.maxSeconds + state.rules.koOutro + 5) * TICK_HZ);
    let leader = null, leadChanges = 0, frames = 0, close = 0;
    let hits = 0, numbers = 0, toasts = 0, sawLastStand = false;
    let ledA = false, ledB = false;

    while (state.status !== 'done' && guard-- > 0) {
      step(state);
      for (const event of drainEvents(state)) {
        if (event.type === 'hit') {
          hits += 1;
          numbers += (event.damage[0] ? 1 : 0) + (event.damage[1] ? 1 : 0);
        } else if (event.type === 'trait') toasts += 1;
        else if (event.type === 'laststand') sawLastStand = true;
      }
      if (state.status !== 'running') continue;

      const [a, b] = state.fighters;
      const gap = (a.hp - b.hp) / a.maxHp;
      if (a.hp > b.hp) ledA = true; else if (b.hp > a.hp) ledB = true;
      const now = a.hp === b.hp ? leader : a.hp > b.hp ? 0 : 1;
      if (leader !== null && now !== leader) leadChanges += 1;
      leader = now;
      frames += 1;
      if (Math.abs(gap) < 0.10) close += 1;
    }

    if (state.status !== 'done') stats.truncated += 1;
    if (state.winner === null) stats.draws += 1; else stats.wins[state.winner] += 1;
    if (state.endedBy === 'timeout') stats.timeouts += 1;
    if (sawLastStand) stats.lastStand += 1;
    if (state.winner !== null && ((state.winner === 0 && ledB) || (state.winner === 1 && ledA))) stats.reversal += 1;

    const seconds = state.koAt ?? state.time;
    stats.lens.push(seconds);
    if (seconds >= 70) stats.over70 += 1;
    stats.hits.push(hits);
    stats.collisions.push(hits);
    stats.numbers.push(numbers);
    stats.toasts.push(toasts);
    stats.leads.push(leadChanges);
    stats.contested.push(frames ? close / frames : 0);

    const leftover = Math.max(state.fighters[0].hp, state.fighters[1].hp);
    if (leftover <= 50) stats.photo += 1;
    if (leftover >= 200) stats.blowout += 1;
  }

  stats.n = n;
  stats.from = from;
  stats.lens.sort((x, y) => x - y);
  stats.hits.sort((x, y) => x - y);
  return stats;
}

/* ---------------------------------------------------------------- report */

function print(s) {
  const n = s.n;
  const pct = (k) => ((k / n) * 100);
  const ci = (k) => 1.96 * Math.sqrt((k / n) * (1 - k / n) / n) * 100;
  const meanLen = mean(s.lens);

  console.log(`fighters         ${fighters[0].name}  vs  ${fighters[1].name}`);
  console.log(`seeds            ${n}  (${s.from}..${s.from + n - 1})`);
  console.log('');
  console.log(`win rate         ${fighters[0].name} ${fmt(pct(s.wins[0]))}% ±${ci(s.wins[0]).toFixed(1)}   ${fighters[1].name} ${fmt(pct(s.wins[1]))}%   draws ${fmt(pct(s.draws))}%`);
  console.log(`match length     median ${fmt(pctl(s.lens, 0.5))}s  p95 ${fmt(pctl(s.lens, 0.95))}s  p99.9 ${fmt(pctl(s.lens, 0.999))}s`);
  console.log(`collisions       median ${pctl(s.hits, 0.5)}   ${(mean(s.collisions) / meanLen).toFixed(3)} per second`);
  console.log(`on-screen        ${(mean(s.numbers) / meanLen).toFixed(3)} damage numbers/s   ${((mean(s.numbers) + mean(s.toasts)) / meanLen).toFixed(3)} readable events/s`);
  console.log('');
  console.log(`contested time   ${fmt(mean(s.contested) * 100)}%        health bars within 10% of each other`);
  console.log(`reversal rate    ${fmt(pct(s.reversal))}% ±${ci(s.reversal).toFixed(1)}   the eventual loser led at some point`);
  console.log(`lead changes     ${mean(s.leads).toFixed(2)} per match`);
  console.log(`photo finish     ${fmt(pct(s.photo))}%        winner ends on <=5% of a bar`);
  console.log(`blowout          ${fmt(pct(s.blowout))}%        winner ends on >=20%`);
  console.log(`last stand       ${fmt(pct(s.lastStand))}%`);
  console.log('');
  console.log(`timeouts         ${s.timeouts}`);

  // The thresholds come from docs/balance.md. Win rate is deliberately not one
  // of them: a character is allowed to be strong, it is not allowed to be dull.
  const problems = [];
  if (s.truncated) problems.push(`${s.truncated} match(es) hit the guard without finishing — the result is incomplete, not a draw`);
  if (s.timeouts) problems.push(`${s.timeouts} match(es) ran to the time limit instead of a K.O.`);
  if (s.over70) problems.push(`${s.over70} match(es) passed 70s, where the sudden-death floor engages`);
  if (mean(s.contested) * 100 < 85) problems.push(`contested time ${fmt(mean(s.contested) * 100)}% — under 85% the bars come apart and it stops being a fight`);
  if (pct(s.photo) < 50) problems.push(`photo finish ${fmt(pct(s.photo))}% — the close ending is this format's signature`);
  if (pct(s.blowout) > 5) problems.push(`blowout ${fmt(pct(s.blowout))}% — over 5% the endings start to deflate`);
  if (pctl(s.lens, 0.5) > 40) problems.push('median match is over 40s — long for a short');
  if (pctl(s.hits, 0.5) < 6) problems.push('median match is under 6 collisions — reads as a fluke, not a fight');
  if (n < 2000) problems.push(`${n} seeds gives a +/-${ci(s.wins[0]).toFixed(1)} point interval on the win rate — use --seeds 20000 before deciding anything`);

  if (problems.length) {
    console.log('\nwarnings:');
    for (const problem of problems) console.log(`  - ${problem}`);
    process.exitCode = 1;
  }
}

function mean(arr) {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function pctl(sorted, p) {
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
