// Unit tests for docs/em-rng.js, the HUNT tab's maths. Run: node tests/em_rng_test.mjs
// 1. Thomas's PokeTargets sheet: every finished Emerald static row, and his Lugia/Ho-Oh targets. (His TID and SID stay
//    out of this public repo; a test ID that makes Lugia's PID shiny stands in for them.)
// 2. His six Lugia results from Jan 1, 2027 (nature and stats at Lv 70), each found at the advance he actually hit.
// 3. PokéFinder (ShinyKitt's engine) on Victory Road 1F wild and Static 4 (tests/fixtures/em-engine.json).
import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as R from '../docs/em-rng.js';
import { BASE, GENDER, VR1F, STATICS, NAMES, NATURES_JA, BANK_JPN } from '../docs/em-data.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const hex8 = (n) => n.toString(16).toUpperCase().padStart(8, '0');
const base = (sp) => { const b = BASE[sp]; return { HP: b[0], Atk: b[1], Def: b[2], SpA: b[3], SpD: b[4], Spe: b[5] }; };
let n = 0; const t = (name, fn) => { fn(); n++; };
const TID = 0, SID = 0xCF4A ^ 0x0B26; // shiny for Lugia's PID CF4A0B26, like Thomas's IDs

t('the RNG steps forward and back, and jumps', () => {
  let s = 0x2A91; for (let i = 0; i < 5000; i++) s = R.next(s);
  assert.equal(R.jump(0x2A91, 5000), s);
  assert.equal(R.prev(R.next(0xDEADBEEF)), 0xDEADBEEF);
  assert.equal(R.jump(0, 0), 0);
});

t('the sheet: every finished row and the current targets, Static 1', () => {
  const rows = [
    ['Groudon', 0x0B1A, 219346, 'AE636A0B', 'Calm', [17, 14, 23, 10, 29, 4]],
    ['Kyogre', 0x0B1A, 224839, 'D7AE13C7', 'Quiet', [29, 13, 31, 10, 14, 0]],
    ['Rayquaza', 0x0B1A, 304364, '0646C22B', 'Careful', [31, 28, 6, 17, 18, 30]],
    ['Latios', 0x1084, 197403, 'EC1C2871', 'Serious', [25, 27, 30, 25, 30, 30]],
    ['Latias', 0x26BF, 4307, 'BBB77FDB', 'Hasty', [25, 31, 28, 31, 26, 28]],
    ['Lugia', 0x2A91, 72393, 'CF4A0B26', 'Bold', [27, 30, 31, 31, 26, 31]],
    ['Ho-Oh', 0x2A91, 259683, '04CBC0A2', 'Hasty', [26, 23, 28, 25, 27, 26]],
  ];
  for (const [name, seed, adv, pid, nat, ivs] of rows) {
    const r = R.staticAt(R.jump(seed, adv), 1);
    assert.equal(hex8(r.pid), pid, name);
    assert.equal(R.NATURES[r.nature], nat, name);
    assert.deepEqual(r.ivs, ivs, name);
  }
  assert.equal(hex8(R.jump(0x2A91, 72393)), '241120F8'); // the sheet's Deoxys "seed" is this frame's state
});

t('searching finds the Lugia spread and its painting seeds, quickest first', () => {
  const iv = [27, 30, 31, 31, 26, 31];
  const out = R.searchSpreads({ ivMin: iv, ivMax: iv, natures: [5], shiny: true, tid: TID, sid: SID, method: 1 });
  assert.equal(out.results.length, 1);
  assert.equal(hex8(out.results[0].state), '241120F8');
  assert.equal(hex8(out.results[0].pid), 'CF4A0B26');
  const seeds = R.paintingSeeds(0x241120F8, { maxAdv: 200000 });
  assert.deepEqual(seeds.map((s) => [s.seed, s.advance]), [[0x2A91, 72393], [0xE3AB, 105951], [0xD5AF, 142763], [0x1865, 186469]]);
  // A wide shiny search finishes and every result really is what was asked for.
  const wide = R.searchSpreads({ ivMin: [25, 0, 25, 25, 25, 25], ivMax: [31, 31, 31, 31, 31, 31], natures: [5, 10], shiny: true, tid: 12345, sid: 54321, method: 4 });
  assert.ok(wide.results.length > 0);
  for (const r of wide.results) {
    const g = R.staticAt(r.state, 4);
    assert.equal(g.pid, r.pid); assert.deepEqual(g.ivs, r.ivs);
    assert.ok([5, 10].includes(g.nature) && R.isShiny(g.pid, 12345, 54321) && g.ivs[0] >= 25 && g.ivs[1] <= 31);
  }
  assert.throws(() => R.searchSpreads({ ivMin: [0, 0, 0, 0, 0, 0], ivMax: [31, 31, 31, 31, 31, 31] }), /Narrow the IVs/);
});

t("stats to IVs and the hit finder: Thomas's six Lugia results", () => {
  const hits = [['Relaxed', [236, 147, 223, 145, 225, 158], 73045], ['Hasty', [239, 152, 185, 133, 229, 194], 72386],
    ['Mild', [236, 133, 172, 156, 227, 180], 72384], ['Quirky', [230, 137, 205, 152, 240, 159], 72397],
    ['Docile', [246, 133, 195, 133, 237, 170], 72387], ['Relaxed', [250, 152, 225, 150, 236, 155], 72394]];
  for (const [nat, stats, want] of hits) {
    const nature = R.NATURES.indexOf(nat);
    const ranges = R.ivRanges(base(249), 70, nature, stats);
    assert.ok(ranges, nat);
    const found = R.findStaticHit({ seed: 0x2A91, center: 72393, window: 5000, method: 1, nature, ranges });
    assert.equal(found[0].advance, want, `${nat} ${stats}`);
  }
  // Stats made from known IVs come back to ranges that hold them.
  const r = R.ivRanges(base(249), 70, 5, R.STATS.map((s, i) => R.statFor(base(249), s, [27, 30, 31, 31, 26, 31][i], 70, 5)));
  [27, 30, 31, 31, 26, 31].forEach((v, i) => assert.ok(r.min[i] <= v && v <= r.max[i]));
  assert.equal(R.ivRanges(base(249), 70, 5, [1, 1, 1, 1, 1, 1]), null);
  // Natures: Bold raises Defense and lowers Attack; Hardy changes nothing.
  assert.deepEqual(R.natureMods(5), { HP: 1, Atk: 0.9, Def: 1.1, SpA: 1, SpD: 1, Spe: 1 });
  assert.deepEqual(R.natureMods(0), { HP: 1, Atk: 1, Def: 1, SpA: 1, SpD: 1, Spe: 1 });
});

t('the same as PokéFinder: Victory Road 1F wild (Wild 1, 2, 4) and Static 4', () => {
  const fx = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'em-engine.json'), 'utf8'));
  const area = { slots: VR1F.map(([s, l]) => ({ species: s, level: l, gender: GENDER[s] })) };
  assert.ok(fx.wild.length > 2000);
  for (const [seed, adv, m, slot, sp, lv, pid, ivs, g] of fx.wild) {
    const r = R.wildAt(R.jump(seed, adv), area, m);
    assert.deepEqual([r.slot, r.species, r.level, hex8(r.pid), r.ivs.join('/'), r.gender], [slot, sp, lv, pid, ivs, g], `${seed} ${adv} Wild ${m}`);
  }
  for (const [, , adv, pid, ivs] of fx.static4) {
    const r = R.staticAt(R.jump(0x2A91, adv), 4);
    assert.deepEqual([hex8(r.pid), r.ivs.join('/')], [pid, ivs], 'Static 4 ' + adv);
  }
});

t('the Sweet Scent finder gives back the seed and advance a Golbat came from', () => {
  const area = { slots: VR1F.map(([s, l]) => ({ species: s, level: l, gender: GENDER[s] })) };
  let f = R.jump(0x2A8F, 2400), got = null, a = 2400;
  for (; a < 3000; a++, f = R.next(f)) { const r = R.wildAt(f, area, 1); if (r.species === 42 && r.level === 40) { got = r; break; } }
  const stats = R.STATS.map((s, i) => R.statFor(base(42), s, got.ivs[i], 40, got.nature));
  const ranges = R.ivRanges(base(42), 40, got.nature, stats);
  const rows = R.findWildHit({ seed: 0x2A91, spread: 64, from: 0, to: 4000, area, species: 42, level: 40, nature: got.nature, ranges });
  assert.ok(rows.some((r) => r.seed === 0x2A8F && r.advance === a && r.method === 1));
});

t('timing: EonTimer frame rates and the painting wait', () => {
  assert.equal(R.framesToMs('ndsslot2', 0x2A91), 182665);
  assert.equal(R.framesToMs('gba', 3000), 50228);
  assert.equal(R.msToFrames('ndsslot2', R.framesToMs('ndsslot2', 2348)), 2348);
  assert.equal(R.fmtWait(182665), '3m 03s');
});

t('data: Emerald statics, Japanese natures, Bank notes', () => {
  assert.equal(NAMES[249], 'Lugia'); assert.deepEqual(BASE[249], [106, 90, 130, 90, 154, 110]);
  assert.ok(STATICS.some(([s, lv]) => s === 250 && lv === 70));
  assert.equal(NATURES_JA.length, 25); assert.equal(NATURES_JA[5][0], 'ずぶとい');
  assert.equal(BANK_JPN[386][0], false); assert.equal(BANK_JPN[249][0], true); assert.equal(BANK_JPN[151][0], true);
});

console.log(`em-rng: ${n} tests OK`);
