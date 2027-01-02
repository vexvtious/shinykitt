// Shinykitt Emerald: where your hunts are kept (the HUNT tab).
// One record per hunt, keyed by its id, in localStorage under sk.em.hunts. Every save reads the stored copy first
// and changes only its own hunt, so two open copies of the app never undo each other's other hunts.
// The phone always saves first. Each changed hunt also waits in sk.em.out until blackbird has it
// (docs/em-sync.js sends it); a deleted hunt waits there as { gone: true, updated }.
export const KEY = 'sk.em.hunts';
export const OUT = 'sk.em.out';
export const STEPS = ['target', 'painting', 'check', 'record', 'position', 'approach', 'finish'];
const ID_RE = /^[a-z0-9-]{1,40}$/;
const MAX_LOG = 40;

function readObj(k) {
  try { const v = JSON.parse(localStorage.getItem(k) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
export const readHunts = () => readObj(KEY);
export const readOut = () => readObj(OUT);

const int = (v, lo, hiV, d = null) => (Number.isInteger(+v) && v !== '' && v !== null && +v >= lo && +v <= hiV ? +v : d);
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const hex8 = (v) => (typeof v === 'string' && /^[0-9A-F]{8}$/i.test(v) ? v.toUpperCase() : '');
const isoOr = (v, d) => (typeof v === 'string' && v.length < 40 && !Number.isNaN(Date.parse(v)) ? v : d);

// A clean hunt, or null when it isn't one. The same rules run on blackbird (huntsync.py keeps what this keeps).
export function cleanHunt(s) {
  if (!s || typeof s !== 'object' || !ID_RE.test(s.id || '')) return null;
  const ivs = Array.isArray(s.ivs) && s.ivs.length === 6 && s.ivs.every((v) => int(v, 0, 31) !== null) ? s.ivs.map(Number) : null;
  const log = (Array.isArray(s.log) ? s.log : []).slice(0, MAX_LOG).map((e) => ({
    t: isoOr(e?.t, ''), step: STEPS.includes(e?.step) ? e.step : '', aim: int(e?.aim, 0, 0x7fffffff), hit: int(e?.hit, 0, 0x7fffffff), note: str(e?.note, 200),
  })).filter((e) => e.t);
  const rec = {
    id: s.id,
    name: str(s.name, 40) || 'Hunt',
    species: int(s.species, 1, 386, 0),
    level: int(s.level, 1, 100, 0),
    method: s.method === 4 ? 4 : 1,
    nature: int(s.nature, 0, 24),
    ivs,
    pid: hex8(s.pid),
    state: hex8(s.state),
    shiny: s.shiny === true,
    tid: int(s.tid, 0, 65535, 0),
    sid: int(s.sid, 0, 65535, 0),
    seed: int(s.seed, 0, 0xffff),
    advance: int(s.advance, 0, 0x7fffffff),
    step: STEPS.includes(s.step) ? s.step : 'target',
    console: s.console === 'gba' ? 'gba' : 'ndsslot2',
    pre: int(s.pre, 0, 60000, 5000),
    seedCal: int(s.seedCal, -60000, 60000, 0),
    checkAdv: int(s.checkAdv, 0, 100000, 2500),
    posWait: int(s.posWait, 0, 100000, 800),
    ssDelay: int(s.ssDelay, 0, 5000, 260),
    margin: int(s.margin, 100, 100000, 2000),
    position: int(s.position, 0, 0x7fffffff),
    record: int(s.record, 0, 0x7fffffff),
    wait: int(s.wait, 0, 0x7fffffff),
    seedHit: s.seedHit === true,
    done: s.done === true,
    note: str(s.note, 400),
    log,
    updated: isoOr(s.updated, new Date().toISOString()),
  };
  return rec;
}

function announce() { try { window.dispatchEvent(new Event('sk-em')); } catch { /* not in a page */ } }

// Every change to a hunt gets a later time than the one before, so blackbird (newest wins) keeps the last one.
function later(t, prevT) {
  const a = Date.parse(t), b = Date.parse(prevT || '');
  return Number.isNaN(b) || a > b ? t : new Date(b + 1).toISOString();
}

// Save one hunt (a partial change is merged into the stored copy). Returns the saved hunt, or null when the phone
// refused to save (full or blocked); then nothing changed.
export function saveHunt(id, patch) {
  const all = readHunts(), out = readOut();
  const before = all[id];
  const rec = cleanHunt({ ...(before || {}), ...patch, id, updated: new Date().toISOString() });
  if (!rec) return null;
  rec.updated = later(rec.updated, [before?.updated, out[id]?.updated].filter(Boolean).sort().pop());
  all[id] = rec;
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { return null; }
  try { out[id] = rec; localStorage.setItem(OUT, JSON.stringify(out)); } catch {
    try { if (before) all[id] = before; else delete all[id]; localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* nothing more to do */ }
    return null;
  }
  announce();
  return rec;
}

export function addLog(id, entry) {
  const h = readHunts()[id]; if (!h) return null;
  return saveHunt(id, { log: [{ t: new Date().toISOString(), ...entry }, ...(h.log || [])].slice(0, MAX_LOG) });
}

export function deleteHunt(id) {
  const all = readHunts(), out = readOut();
  if (!all[id]) return true;
  const when = later(new Date().toISOString(), [all[id].updated, out[id]?.updated].filter(Boolean).sort().pop());
  const before = all[id];
  delete all[id];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { return false; }
  try { out[id] = { gone: true, updated: when }; localStorage.setItem(OUT, JSON.stringify(out)); } catch {
    try { all[id] = before; localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* nothing more to do */ }
    return false;
  }
  announce();
  return true;
}

export function newId(name) {
  const base = String(name || 'hunt').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'hunt';
  return `${base}-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`.slice(0, 40);
}

// Hunts from a backup link or an import: hunts this phone already has stay as they are.
export function mergeHunts(incoming) {
  const all = readHunts(), out = readOut();
  let added = 0, kept = 0;
  for (const v of Object.values(incoming && typeof incoming === 'object' ? incoming : {})) {
    const rec = cleanHunt(v); if (!rec) continue;
    if (all[rec.id]) { kept++; continue; }
    all[rec.id] = rec; out[rec.id] = rec; added++;
  }
  if (added) {
    localStorage.setItem(KEY, JSON.stringify(all));
    try { localStorage.setItem(OUT, JSON.stringify(out)); } catch { /* sent with the next full sync */ }
    announce();
  }
  return { added, kept };
}

// Blackbird answered a sync with every hunt it has (as docs/dex-store.js applyServer does for the Dex).
export function applyServer(hunts, sent) {
  const all = readHunts(), out = readOut();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const id of Object.keys(sent || {})) { if (out[id] && same(out[id], sent[id])) delete out[id]; }
  let changed = 0;
  for (const [id, r] of Object.entries(hunts && typeof hunts === 'object' ? hunts : {})) {
    if (!ID_RE.test(id) || out[id]) continue;
    const rec = r && r.gone !== true ? cleanHunt(r) : null;
    if (rec) { if (!same(all[id], rec)) { all[id] = rec; changed++; } } else if (all[id]) { delete all[id]; changed++; }
  }
  let requeued = 0;
  for (const id of Object.keys(all)) { if (!(id in (hunts || {})) && !out[id]) { out[id] = all[id]; requeued++; } }
  if (changed) localStorage.setItem(KEY, JSON.stringify(all));
  localStorage.setItem(OUT, JSON.stringify(out));
  if (changed) announce();
  return { changed, requeued };
}
