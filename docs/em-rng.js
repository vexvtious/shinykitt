// Shinykitt Emerald: the RNG maths behind the HUNT screen, in plain JavaScript so it runs on the phone, in a worker
// and in the unit tests (tests/em_rng_test.mjs checks it against Thomas's PokeTargets sheet and against PokéFinder).
//
// Gen 3 uses one RNG: state = state * 0x41C64E6D + 0x6073 (mod 2^32). Each "call" steps it once and uses the top 16 bits.
// Emerald reseeds it when you view a painting (Lilycove museum): the new state is the 16-bit frame count since boot,
// so seed 2A91 means "view the painting 10,897 frames after you turn it on". An "advance" is one step from there.
//
// Static encounters (legends, gifts):
//   Static 1 (Method 1): PID low, PID high, IV1 (HP/Atk/Def), IV2 (Spe/SpA/SpD) on four calls in a row.
//   Static 4 (Method 4): the same, with one skipped call between IV1 and IV2 (same PID, same first three IVs).
// Wild (Sweet Scent, used to check which seed and advance you're on): slot, level, nature, then PID low/high until the
// PID's nature matches, then the IVs (Wild 1 in a row, Wild 2 with a skip before IV1, Wild 4 with a skip between).
// IVs are always given in the sheet's order: HP, Atk, Def, SpA, SpD, Spe.

export const MULT = 0x41c64e6d, ADD = 0x6073;
const RMULT = 0xeeb9eb65, RADD = 0x0a3561a1;
export const next = (s) => (Math.imul(s, MULT) + ADD) >>> 0;
export const prev = (s) => (Math.imul(s, RMULT) + RADD) >>> 0;
export const hi = (s) => s >>> 16;

export function jump(s, n) {
  // n steps forward in O(log n): the same sum-of-powers trick PokéFinder uses.
  let a = MULT, c = ADD;
  let x = s >>> 0;
  n = Math.floor(n);
  while (n > 0) {
    if (n & 1) { x = (Math.imul(x, a) + c) >>> 0; }
    c = (Math.imul(c, a) + c) >>> 0; a = Math.imul(a, a) >>> 0;
    n = Math.floor(n / 2);
  }
  return x;
}

export const NATURES = ['Hardy', 'Lonely', 'Brave', 'Adamant', 'Naughty', 'Bold', 'Docile', 'Relaxed', 'Impish', 'Lax', 'Timid', 'Hasty', 'Serious', 'Jolly', 'Naive', 'Modest', 'Mild', 'Quiet', 'Bashful', 'Rash', 'Calm', 'Gentle', 'Sassy', 'Careful', 'Quirky'];
export const STATS = ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'];
export const HIDDEN = ['Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel', 'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark'];

export const isShiny = (pid, tid, sid) => ((tid ^ sid ^ (pid >>> 16) ^ (pid & 0xffff)) >>> 0) < 8;
export function hiddenPower(ivs) {
  // ivs in sheet order HP Atk Def SpA SpD Spe; the formula wants HP Atk Def Spe SpA SpD.
  const o = [ivs[0], ivs[1], ivs[2], ivs[5], ivs[3], ivs[4]];
  let t = 0, p = 0;
  o.forEach((v, i) => { t += (v & 1) << i; p += ((v >> 1) & 1) << i; });
  return { type: HIDDEN[Math.floor(t * 15 / 63)], power: Math.floor(p * 40 / 63) + 30 };
}
const ivsFrom = (iv1, iv2) => [iv1 & 31, (iv1 >> 5) & 31, (iv1 >> 10) & 31, (iv2 >> 5) & 31, (iv2 >> 10) & 31, iv2 & 31];

// One static Pokémon from the state just before its first call. method 1 or 4.
export function staticAt(f, method = 1) {
  const s1 = next(f), s2 = next(s1), s3 = next(s2);
  const s4 = method === 4 ? next(next(s3)) : next(s3);
  const pid = ((hi(s2) << 16) | hi(s1)) >>> 0;
  return { pid, nature: pid % 25, ivs: ivsFrom(hi(s3), hi(s4)) };
}

// Every static result from `seed`, advances `from`..`to`, that passes `keep(r)`. Stops after `limit` matches.
export function generateStatic(seed, from, to, method, keep = () => true, limit = 500) {
  const out = [];
  let f = jump(seed, from);
  for (let a = from; a <= to; a++, f = next(f)) {
    const r = staticAt(f, method);
    if (keep(r)) { out.push({ advance: a, state: f, ...r }); if (out.length >= limit) break; }
  }
  return out;
}

// ------------------------------------------------------------ searching for a spread (Ten Lines' Searcher)
// For IV1 and IV2 we know the top 15 bits of two states (the 16th bit is unused) and need the low 16 bits of the first.
// With next = a*s + c, the low half L has to make (a*L - t) mod 2^32 fall below 2^16 for a known t. Bucketing every L
// by the top half of a*L finds the one or two answers straight away, so a search costs a few steps per IV combination.
const buckets = new Map();
function bucketFor(a) {
  if (buckets.has(a)) return buckets.get(a);
  const head = new Int32Array(65536).fill(-1), link = new Int32Array(65536);
  for (let L = 0; L < 65536; L++) { const u = Math.imul(a, L) >>> 16; link[L] = head[u]; head[u] = L; }
  const b = { head, link };
  buckets.set(a, b);
  return b;
}
// Multiplier and increment for `steps` steps.
function affine(steps) { let a = 1, c = 0; for (let i = 0; i < steps; i++) { c = (Math.imul(c, MULT) + ADD) >>> 0; a = Math.imul(a, MULT) >>> 0; } return { a, c }; }
const STEP1 = affine(1), STEP2 = affine(2);

function* statesFor(h3, h4, step) {
  // States s with top half h3 whose state `step` steps later has top half h4.
  const { a, c } = step, { head, link } = bucketFor(a);
  const base = (h3 << 16) >>> 0;
  const t = ((h4 << 16) - (Math.imul(a, base) + c)) >>> 0;
  const T = t >>> 16;
  for (const u of [T, (T + 1) & 0xffff]) {
    for (let L = head[u]; L !== -1; L = link[L]) {
      const s = (base | L) >>> 0;
      if (((Math.imul(a, s) + c) >>> 16) === h4) yield s;
    }
  }
}

const range = (lo, hiV) => { const r = []; for (let v = lo; v <= hiV; v++) r.push(v); return r; };
export function comboCount(ivMin, ivMax) { return ivMin.reduce((p, lo, i) => p * Math.max(0, ivMax[i] - lo + 1), 1); }

// Spreads (frame states) that give the wanted Pokémon. opts: { ivMin[6], ivMax[6], natures (array or null),
// shiny (bool), tid, sid, method 1|4, limit }. Returns { results: [{ state, pid, nature, ivs, shiny }], capped }.
export function searchSpreads(opts) {
  const { ivMin, ivMax, natures = null, shiny = false, tid = 0, sid = 0, method = 1, limit = 2000 } = opts;
  if (comboCount(ivMin, ivMax) > 4e6) throw new Error('Too many IV combinations. Narrow the IVs a little (fewer than 4 million combinations).');
  const want = natures && natures.length ? new Set(natures) : null;
  const step = method === 4 ? STEP2 : STEP1;
  const x1 = [], x2 = [];
  for (const hp of range(ivMin[0], ivMax[0])) for (const at of range(ivMin[1], ivMax[1])) for (const de of range(ivMin[2], ivMax[2])) x1.push(hp | (at << 5) | (de << 10));
  for (const sa of range(ivMin[3], ivMax[3])) for (const sd of range(ivMin[4], ivMax[4])) for (const sp of range(ivMin[5], ivMax[5])) x2.push(sp | (sa << 5) | (sd << 10));
  const results = [];
  let capped = false;
  outer:
  for (const a of x1) for (const b of x2) for (let t1 = 0; t1 < 2; t1++) for (let t2 = 0; t2 < 2; t2++) {
    for (const s3 of statesFor(a | (t1 << 15), b | (t2 << 15), step)) {
      const s2 = prev(s3), s1 = prev(s2), f = prev(s1);
      const pid = ((hi(s2) << 16) | hi(s1)) >>> 0;
      const nature = pid % 25;
      if (want && !want.has(nature)) continue;
      const sh = isShiny(pid, tid, sid);
      if (shiny && !sh) continue;
      results.push({ state: f, pid, nature, ivs: ivsFrom(a, b), shiny: sh });
      if (results.length >= limit) { capped = true; break outer; }
    }
  }
  return { results, capped };
}

// Painting seeds that reach `state`: walk back from it and note every 16-bit state on the way.
// Returns [{ seed, advance }] with the nearest (smallest advance) first, for advances minAdv..maxAdv and seeds of at
// least minSeed frames (a seed needs time to load the game and walk to the painting).
export function paintingSeeds(state, { minAdv = 0, maxAdv = 1000000, minSeed = 0, maxSeed = 0xffff } = {}) {
  const out = [];
  let s = state >>> 0;
  for (let n = 0; n <= maxAdv; n++, s = prev(s)) {
    if (s <= 0xffff && n >= minAdv && s >= minSeed && s <= maxSeed) out.push({ seed: s, advance: n });
  }
  return out;
}

// ------------------------------------------------------------ timing (EonTimer's maths, as in the Timer tab)
export const FPS = { gba: 16777216 / 280896, ndsslot2: 59.6555 };
export function roundHalfEven(v) { const l = Math.floor(v), u = Math.ceil(v); if (l === u) return l; const dl = v - l, du = u - v; if (Math.abs(dl - du) < 1e-9) return l % 2 === 0 ? l : u; return dl < du ? l : u; }
export const msPerFrame = (c) => 1000 / (FPS[c] || FPS.ndsslot2);
export const framesToMs = (c, frames) => roundHalfEven(msPerFrame(c) * frames);
export const msToFrames = (c, ms) => roundHalfEven(ms / msPerFrame(c));
export function fmtWait(ms) {
  const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${String(r).padStart(2, '0')}s` : `${r}s`;
}

// ------------------------------------------------------------ stats to IVs (Ten Lines' IV calculator)
// Gen 3 stats with no EVs (a Pokémon you just caught). Natures raise and lower one of Atk, Def, Spe, SpA, SpD.
const NATURE_ORDER = ['Atk', 'Def', 'Spe', 'SpA', 'SpD'];
export function natureMods(n) {
  const up = NATURE_ORDER[Math.floor(n / 5)], down = NATURE_ORDER[n % 5];
  const m = { HP: 1, Atk: 1, Def: 1, SpA: 1, SpD: 1, Spe: 1 };
  if (up !== down) { m[up] = 1.1; m[down] = 0.9; }
  return m;
}
// base: { HP, Atk, Def, SpA, SpD, Spe }.
export function statFor(base, stat, iv, level, nature, ev = 0) {
  const core = Math.floor((2 * base[stat] + iv + Math.floor(ev / 4)) * level / 100);
  if (stat === 'HP') return base.HP === 1 ? 1 : core + level + 10;
  const m = natureMods(nature)[stat];
  return Math.floor((core + 5) * (m === 1.1 ? 110 : m === 0.9 ? 90 : 100) / 100);
}
// stats in sheet order. Returns { min[6], max[6], exact (bool) } or null when a stat can't be reached with any IV.
export function ivRanges(base, level, nature, stats) {
  const min = [], max = [];
  for (let i = 0; i < 6; i++) {
    const ok = [];
    for (let iv = 0; iv < 32; iv++) if (statFor(base, STATS[i], iv, level, nature) === stats[i]) ok.push(iv);
    if (!ok.length) return null;
    min.push(ok[0]); max.push(ok[ok.length - 1]);
  }
  return { min, max, exact: min.every((v, i) => v === max[i]) };
}
const fits = (ivs, r) => ivs.every((v, i) => v >= r.min[i] && v <= r.max[i]);

// What did I hit? Static: every advance near `center` on `seed` with this nature and IVs in range.
export function findStaticHit({ seed, center, window = 3000, method = 1, nature, ranges }) {
  const from = Math.max(0, center - window);
  return generateStatic(seed, from, center + window, method, (r) => r.nature === nature && fits(r.ivs, ranges), 50)
    .map((r) => ({ ...r, off: r.advance - center })).sort((a, b) => Math.abs(a.off) - Math.abs(b.off));
}

// ------------------------------------------------------------ wild (the Sweet Scent check)
// Emerald land/cave slot from a 0-99 roll: 20 20 10 10 10 10 5 5 4 4 1 1.
const GRASS = [20, 20, 10, 10, 10, 10, 5, 5, 4, 4, 1, 1];
const SLOT = new Uint8Array(100);
{ let k = 0; GRASS.forEach((w, i) => { for (let j = 0; j < w; j++) SLOT[k++] = i; }); }
// area.slots: [{ species, level (fixed in caves), gender (female ratio 0-254, 255 = genderless) }, ...12].
export function wildAt(f, area, method = 1) {
  let s = next(f); const slot = SLOT[hi(s) % 100];
  s = next(s); // level (fixed levels still take a call)
  s = next(s); const nature = hi(s) % 25;
  let pid;
  do { s = next(s); const low = hi(s); s = next(s); pid = ((hi(s) << 16) | low) >>> 0; } while (pid % 25 !== nature);
  if (method === 2) s = next(s);
  s = next(s); const iv1 = hi(s);
  if (method === 4) s = next(s);
  s = next(s); const iv2 = hi(s);
  const mon = area.slots[slot];
  const g = mon.gender;
  const gender = g === 255 ? 2 : g === 254 ? 1 : g === 0 ? 0 : (pid & 0xff) < g ? 1 : 0;
  return { slot, species: mon.species, level: mon.level, nature, pid, ivs: ivsFrom(iv1, iv2), gender };
}
// Which seed and advance gave this wild Pokémon? Seeds seed-spread..seed+spread, advances from..to, Wild 1/2/4.
export function findWildHit({ seed, spread = 0, from = 0, to = 4000, area, species, level, nature, ranges, gender = null, methods = [1, 2, 4], limit = 60 }) {
  const out = [];
  for (let d = -spread; d <= spread; d++) {
    const sd = seed + d; if (sd < 0 || sd > 0xffff) continue;
    let f = jump(sd, from);
    for (let a = from; a <= to; a++, f = next(f)) {
      // Cheap checks first: slot and nature come before the PID loop.
      const s1 = next(f); const slot = SLOT[hi(s1) % 100];
      const mon = area.slots[slot];
      if (mon.species !== species || (level && mon.level !== level)) continue;
      if (hi(next(next(s1))) % 25 !== nature) continue;
      for (const m of methods) {
        const r = wildAt(f, area, m);
        if (!fits(r.ivs, ranges) || (gender !== null && gender !== 2 && r.gender !== gender)) continue;
        out.push({ seed: sd, advance: a, method: m, ...r });
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}
