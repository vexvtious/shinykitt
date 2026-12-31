// Shinykitt Dex: where your target lines and catches are kept (this phone only, like everything else here).
// One record per evolution line, keyed by its evolution chain number, in localStorage under sk.dex.lines.
// Every save reads the stored copy first and changes only its own line, so two open copies of the app
// (or a backup restored in the middle of a hunt) never undo each other's lines.
export const KEY = 'sk.dex.lines';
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

// Save one line. Returns true when it reached storage, false when the phone refused (full or blocked).
export function writeLine(ch, s) {
  const all = readLines();
  const rec = cleanRec(s);
  if (rec) all[ch] = rec; else delete all[ch];
  try { localStorage.setItem(KEY, JSON.stringify(all)); announce(); return true; } catch { return false; }
}

// Bring lines in from a backup or from the old Shinydex page. Lines this phone already has stay as they are.
export function mergeLines(incoming) {
  const all = readLines();
  let added = 0, kept = 0;
  for (const [k, v] of Object.entries(incoming && typeof incoming === 'object' ? incoming : {})) {
    const ch = String(k).replace(/^c/, '');
    if (!/^\d{1,4}$/.test(ch)) continue;
    const rec = cleanRec(v);
    if (!rec) continue;
    if (all[ch]) { kept++; continue; }
    all[ch] = rec; added++;
  }
  if (added) { localStorage.setItem(KEY, JSON.stringify(all)); announce(); }
  return { added, kept };
}
