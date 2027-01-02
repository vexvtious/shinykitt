// Shinykitt Emerald: keeps your hunts on blackbird too (the same way docs/dex-sync.js does for the Dex marks).
// The phone always saves first (docs/em-store.js), so the HUNT tab works the same with no connection. Whenever
// blackbird can be reached, changed hunts go up and everything blackbird has comes back: POST api/hunts.
import { readHunts, readOut, applyServer } from './em-store.js';

export const STATE = 'sk.em.sync';
const API = 'api/hunts';
const EVERY = 60000;
const WAIT = 20000;

export function syncState() {
  try { const v = JSON.parse(localStorage.getItem(STATE) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function setState(patch) {
  try { localStorage.setItem(STATE, JSON.stringify({ ...syncState(), ...patch })); } catch { /* shown as not synced */ }
  try { window.dispatchEvent(new Event('sk-em-sync')); } catch { /* not in a page */ }
}

let busy = false, again = false, timer = null, resends = 0;

export async function syncNow(leaving = false) {
  if (busy) { again = true; return false; }
  busy = true;
  let ok = false;
  try {
    const first = !syncState().joined;
    const sent = first ? { ...readHunts(), ...readOut() } : readOut();
    const body = JSON.stringify({ hunts: sent, first });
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
    if (!d || typeof d.hunts !== 'object') throw new Error('odd answer');
    const r = applyServer(d.hunts, sent);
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

export function syncText() {
  const st = syncState();
  const waiting = Object.keys(readOut()).length;
  const when = st.at ? new Date(st.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  if (!st.joined) return 'Hunts: on this phone only so far. They go to blackbird the next time the app is open with the tunnel on.';
  if (waiting) return `Hunts: ${waiting} change${waiting === 1 ? '' : 's'} saved on this phone, waiting for blackbird (needs the tunnel on). Last synced ${when}.`;
  return `Hunts: saved on blackbird too. Last synced ${when}.`;
}

let started = false;
export function startSync() {
  if (started) return; started = true;
  window.addEventListener('sk-em', () => { if (Object.keys(readOut()).length) schedule(); });
  window.addEventListener('online', () => schedule(0));
  window.addEventListener('storage', (e) => { if (e.key === 'sk.em.out' && Object.keys(readOut()).length) schedule(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') schedule(0);
    else if (Object.keys(readOut()).length) { clearTimeout(timer); syncNow(true); }
  });
  setInterval(() => { if (document.visibilityState !== 'hidden') syncNow(); }, EVERY);
  schedule(400);
}
