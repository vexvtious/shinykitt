// Shinykitt Dex: where your target lines and catches are kept.
// One record per evolution line, keyed by its evolution chain number, in localStorage under sk.dex.lines.
// Every save reads the stored copy first and changes only its own line, so two open copies of the app
// (or a backup restored in the middle of a hunt) never undo each other's lines.
// The phone always saves first. Each changed line also waits in sk.dex.out until blackbird has it
// (docs/dex-sync.js sends it); a cleared line waits there as { gone: true, updated }.
export const KEY = 'sk.dex.lines';
export const OUT = 'sk.dex.out';
const GAME_KEYS = ['cr', 'em', 'ru', 'di', 'pt', 'hg', 'b2', 'y', 'as', 'us'];

export function readLines() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const num = (v) => (Number.isInteger(+v) && +v > 0 && +v < 1000 && v !== '' && v !== null ? +v : '');

// A clean record, or null when nothing is left worth keeping (no target, no catch, no notes).
export function cleanRec(s) {
  if (!s || typeof s !== 'object') return null;
  const caught = s.caught === true;
  const rec = {
    target: s.target === true,
    caught,
    endForm: num(s.endForm),
    caughtAs: caught ? num(s.caughtAs) : '',
    now: caught ? (num(s.now) || num(s.caughtAs)) : '',
    game: GAME_KEYS.includes(s.game) ? s.game : '',
    ball: str(s.ball, 60),
    date: /^\d{4}-\d{2}-\d{2}$/.test(s.date || '') ? s.date : '',
    note: str(s.note, 400),
    line: str(s.line, 40),
    updated: typeof s.updated === 'string' && !Number.isNaN(Date.parse(s.updated)) ? s.updated : new Date().toISOString(),
  };
  return rec.target || rec.caught || rec.ball || rec.note || rec.game ? rec : null;
}

function announce() { try { window.dispatchEvent(new Event('sk-dex')); } catch { /* not in a page */ } }

// Changes still waiting for blackbird: { line: record or { gone: true, updated } }.
export function readOut() {
  try {
    const v = JSON.parse(localStorage.getItem(OUT) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
function saveOut(out) { localStorage.setItem(OUT, JSON.stringify(out)); }

// Every change to a line gets a later time than the one before, even two taps in the same millisecond,
// so blackbird (newest wins, line by line) always keeps the last one.
function later(t, prev) {
  const a = Date.parse(t), b = Date.parse(prev || '');
  return Number.isNaN(b) || a > b ? t : new Date(b + 1).toISOString();
}

// Save one line. Returns true when it reached storage, false when the phone refused (full or blocked).
export function writeLine(ch, s) {
  const all = readLines();
  const out = readOut();
  const before = all[ch];
  const rec = cleanRec(s);
  const when = later(rec ? rec.updated : (typeof s?.updated === 'string' && !Number.isNaN(Date.parse(s.updated)) ? s.updated : new Date().toISOString()),
    [before?.updated, out[ch]?.updated].filter(Boolean).sort().pop());
  if (rec) { rec.updated = when; all[ch] = rec; } else delete all[ch];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { return false; }
  try { out[ch] = rec || { gone: true, updated: when }; saveOut(out); } catch {
    // Saved here but it can't wait for blackbird: put the line back the way it was so nothing half-saves.
    try { if (before) all[ch] = before; else delete all[ch]; localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* nothing more to do */ }
    return false;
  }
  announce();
  return true;
}

// Bring lines in from a backup or from the old Shinydex page. Lines this phone already has stay as they are.
export function mergeLines(incoming) {
  const all = readLines();
  const fresh = [];
  let added = 0, kept = 0;
  for (const [k, v] of Object.entries(incoming && typeof incoming === 'object' ? incoming : {})) {
    const ch = String(k).replace(/^c/, '');
    if (!/^\d{1,4}$/.test(ch)) continue;
    const rec = cleanRec(v);
    if (!rec) continue;
    if (all[ch]) { kept++; continue; }
    all[ch] = rec; added++; fresh.push(ch);
  }
  if (added) {
    localStorage.setItem(KEY, JSON.stringify(all));
    try { const out = readOut(); for (const ch of fresh) out[ch] = all[ch]; saveOut(out); } catch { /* sent with the next full sync */ }
    announce();
  }
  return { added, kept };
}

// Blackbird answered a sync with every line it has. `sent` is what this phone sent in that sync.
// - What blackbird now has stops waiting (unless it changed here again while the sync was on its way).
// - Every other line takes blackbird's copy (another phone, or a catch filled in from the old tracker),
//   except lines changed here that are still waiting: those are newer and go up with the next sync.
// - A line this phone has that blackbird doesn't goes up again with the next sync.
// Returns how many lines on this phone changed, and how many go up again.
export function applyServer(lines, sent) {
  const all = readLines();
  const out = readOut();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const ch of Object.keys(sent || {})) { if (out[ch] && same(out[ch], sent[ch])) delete out[ch]; }
  let changed = 0;
  for (const [ch, r] of Object.entries(lines && typeof lines === 'object' ? lines : {})) {
    if (!/^\d{1,4}$/.test(ch) || out[ch]) continue;
    const rec = r && r.gone !== true ? cleanRec(r) : null;
    if (rec) { if (!same(all[ch], rec)) { all[ch] = rec; changed++; } }
    else if (all[ch]) { delete all[ch]; changed++; }
  }
  let requeued = 0;
  for (const ch of Object.keys(all)) { if (!(ch in (lines || {})) && !out[ch]) { out[ch] = all[ch]; requeued++; } }
  if (changed) localStorage.setItem(KEY, JSON.stringify(all));
  saveOut(out);
  if (changed) announce();
  return { changed, requeued };
}
