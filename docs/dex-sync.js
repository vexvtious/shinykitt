// Shinykitt Dex: keeps your marks on blackbird too, so every phone (and Claude) sees the same Dex.
// The phone always saves first (docs/dex-store.js), so the Dex works the same with no connection.
// Whenever blackbird can be reached (the tunnel is on), changed lines go up and everything blackbird has comes
// back, in one request: POST api/dex. Nothing here ever throws away a change that hasn't reached blackbird.
import { readLines, readOut, applyServer } from './dex-store.js';

export const STATE = 'sk.dex.sync';
const API = 'api/dex';
const EVERY = 60000;          // look for changes from another phone once a minute while the app is open
const WAIT = 20000;           // give up on one try after this long (a slow tunnel); the change stays waiting

export function syncState() {
  try { const v = JSON.parse(localStorage.getItem(STATE) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function setState(patch) {
  try { localStorage.setItem(STATE, JSON.stringify({ ...syncState(), ...patch })); } catch { /* shown as not synced */ }
  try { window.dispatchEvent(new Event('sk-dex-sync')); } catch { /* not in a page */ }
}

let busy = false, again = false, timer = null, resends = 0;

// One sync. `leaving` sends it so it can finish after the app goes to the background.
export async function syncNow(leaving = false) {
  if (busy) { again = true; return false; }
  busy = true;
  let ok = false;
  try {
    const st = syncState();
    const first = !st.joined;
    // The first time, every line on this phone goes up; blackbird keeps the newest of each and fills in what's missing.
    const sent = first ? { ...readLines(), ...readOut() } : readOut();
    const body = JSON.stringify({ lines: sent, first });
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), WAIT);
    let res;
    try {
      res = await fetch(API, {
        method: 'POST', cache: 'no-store', signal: ctl.signal, keepalive: leaving && body.length < 60000,
        headers: { 'Content-Type': 'application/json', 'X-Shinykitt': '1' }, body,
      });
    } finally { clearTimeout(t); }
    if (!res.ok) throw new Error('blackbird said ' + res.status);
    const d = await res.json();
    if (!d || typeof d.lines !== 'object') throw new Error('odd answer');
    const r = applyServer(d.lines, sent);
    // Lines blackbird didn't have yet go straight back up (a few tries; after that, with the next sync).
    resends = r.requeued ? resends + 1 : 0;
    if (r.requeued && resends <= 3) again = true;
    setState({ joined: true, at: new Date().toISOString(), rev: d.rev, err: '' });
    ok = true;
  } catch (e) {
    setState({ err: e && e.name === 'AbortError' ? 'timed out' : String(e && e.message || e).slice(0, 80), tried: new Date().toISOString() });
  } finally {
    busy = false;
    if (again) { again = false; schedule(200); }
  }
  return ok;
}

export function schedule(ms = 1200) { clearTimeout(timer); timer = setTimeout(() => { syncNow(); }, ms); }

// For Setup and Copy for Claude: where the marks stand, in plain words.
export function syncText() {
  const st = syncState();
  const waiting = Object.keys(readOut()).length;
  const when = st.at ? new Date(st.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  if (!st.joined) return 'Dex marks: on this phone only so far. They go to blackbird the next time the app is open with the tunnel on.';
  if (waiting) return `Dex marks: ${waiting} change${waiting === 1 ? '' : 's'} saved on this phone, waiting for blackbird (needs the tunnel on). Last synced ${when}.`;
  return `Dex marks: saved on blackbird too. Last synced ${when}.`;
}

let started = false;
// Called once by dex.js, after its own save-on-leave listeners, so a note typed just before leaving goes up too.
export function startSync() {
  if (started) return; started = true;
  window.addEventListener('sk-dex', () => { if (Object.keys(readOut()).length) schedule(); });
  window.addEventListener('online', () => schedule(0));
  window.addEventListener('storage', (e) => { if (e.key === 'sk.dex.out' && Object.keys(readOut()).length) schedule(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedule(0);
    else if (Object.keys(readOut()).length) { clearTimeout(timer); syncNow(true); }
  });
  setInterval(() => { if (document.visibilityState !== 'hidden') syncNow(); }, EVERY);
  schedule(300);
}
