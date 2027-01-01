// Unit tests for docs/dex-sync.js against a real serve.py with an empty test marks folder (never Thomas's).
// Run: SK_BASE=http://127.0.0.1:<port>/ node tests/dex_sync_test.mjs   (tests/test_app.py starts the server and runs it)
import assert from 'node:assert/strict';
const BASE = process.env.SK_BASE;
if (!BASE) { console.log('SK_BASE not set'); process.exit(2); }

// Two phones, each with its own storage, taking turns.
const phones = { a: new Map(), b: new Map() };
let mem = phones.a;
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); } };
globalThis.window = new EventTarget();
globalThis.document = new EventTarget(); document.visibilityState = 'visible';
globalThis.Event = globalThis.Event || class { constructor(t) { this.type = t; } };
const realFetch = globalThis.fetch;
let delay = 0, offline = false, onSend = null, seen = [];
globalThis.fetch = async (u, o) => {
  if (offline) throw new TypeError('Load failed');
  seen.push(JSON.parse(o.body));
  if (onSend) { const f = onSend; onSend = null; f(); }
  if (delay) await new Promise((r) => setTimeout(r, delay));
  const { keepalive, ...rest } = o;
  return realFetch(BASE + u, rest);
};
const server = async () => (await (await realFetch(BASE + 'api/dex')).json()).lines;
const post = (lines, first = false) => realFetch(BASE + 'api/dex', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shinykitt': '1' }, body: JSON.stringify({ lines, first }) }).then((r) => r.json());
const { readLines, readOut, writeLine } = await import('../docs/dex-store.js');
const { syncNow, syncState, syncText } = await import('../docs/dex-sync.js');

// 1. The old tracker's catches are on blackbird before the phone ever syncs (scripts/dex-import.py does this).
await post({
  78: { target: true, caught: true, caughtAs: 151, now: 151, game: 'em', note: 'TEST old catch', line: 'Mew', updated: '2026-10-12T17:52:54.585Z' },
  248: { target: true, caught: true, caughtAs: 487, now: 487, date: '2026-10-12', line: 'Giratina', updated: '2026-10-12T18:14:58.547Z' },
}, true);

// 2. Phone A, updated from 0.13.1: lines saved on the phone only, never synced.
mem.set('sk.dex.lines', JSON.stringify({
  248: { target: true, caught: false, endForm: '', caughtAs: '', now: '', game: '', ball: '', date: '', note: 'TEST phone note', line: 'Giratina', updated: '2026-12-31T20:00:00.000Z' },
  165: { target: true, caught: false, endForm: '', caughtAs: '', now: '', game: '', ball: '', date: '', note: '', line: 'Spinda', updated: '2026-12-31T20:01:00.000Z' },
}));
assert.match(syncText(), /on this phone only/);
assert.equal(await syncNow(), true);
assert.equal(seen.pop().first, true, 'the first sync says so');
let a = readLines();
assert.equal(a['248'].caught, true, 'the old catch filled in');
assert.equal(a['248'].caughtAs, 487);
assert.equal(a['248'].note, 'TEST phone note', 'the phone\'s own note kept');
assert.equal(a['165'].target, true);
assert.equal(a['78'].caught, true, 'a line only blackbird had came in');
assert.deepEqual(readOut(), {});
assert.equal(syncState().joined, true);
assert.match(syncText(), /saved on blackbird too/);
assert.deepEqual(Object.keys(await server()).sort(), ['165', '248', '78']);

// 3. Offline: the change saves and waits; nothing is lost; it goes up once blackbird answers.
offline = true;
writeLine('230', { target: true, line: 'Gible' });
assert.equal(await syncNow(), false);
assert.equal(readLines()['230'].target, true);
assert.equal(Object.keys(readOut()).length, 1);
assert.match(syncText(), /1 change saved on this phone, waiting for blackbird/);
offline = false;
assert.equal(await syncNow(), true);
assert.equal((await server())['230'].target, true);
assert.equal(seen.pop().first, false);

// 4. Slow blackbird: a change made while a sync is on its way stays, and goes up next.
delay = 800;
writeLine('200', { target: true, line: 'Rayquaza' });
const p1 = syncNow();
await new Promise((r) => setTimeout(r, 100));
writeLine('201', { target: true, line: 'Jirachi' });        // while the first sync is still out
assert.equal(await syncNow(), false, 'only one sync at a time');
await p1;
assert.equal(readLines()['201'].target, true, 'not undone by the older answer');
await new Promise((r) => setTimeout(r, 1500));              // the queued second sync
delay = 0;
let s = await server();
assert.ok(s['200'] && s['201'], 'both reached blackbird');
assert.deepEqual(readOut(), {});

// 5. Phone B joins with nothing: it gets everything.
mem = phones.b;
assert.equal(await syncNow(), true);
assert.deepEqual(Object.keys(readLines()).sort(), ['165', '200', '201', '230', '248', '78']);
// B clears Spinda and catches Gible; A sees both on its next sync.
writeLine('165', { target: false });
writeLine('230', { target: true, caught: true, caughtAs: 443, line: 'Gible' });
assert.equal(await syncNow(), true);
mem = phones.a;
assert.equal(await syncNow(), true);
a = readLines();
assert.equal(a['165'], undefined, 'a clear reaches the other phone');
assert.equal(a['230'].caught, true);

// 6. Another phone sends a different line at the same moment as this one: nothing lost on either side.
writeLine('80', { target: true, line: 'Cyndaquil' });
await Promise.all([syncNow(), post({ 81: { target: true, line: 'Totodile', updated: new Date().toISOString() } })]);
s = await server();
assert.ok(s['80'] && s['81'], 'both lines on blackbird');
await syncNow();
assert.ok(readLines()['81'], 'and this phone has the other one after its next sync');

// 7. A change made just as a sync starts (same turn) is never marked as sent.
writeLine('79', { target: true, line: 'Chikorita' });
onSend = () => writeLine('79', { target: true, note: 'changed mid-send', line: 'Chikorita' });
await syncNow();
assert.equal(readLines()['79'].note, 'changed mid-send');
assert.equal(readOut()['79'].note, 'changed mid-send', 'still waiting');
await syncNow();
assert.equal((await server())['79'].note, 'changed mid-send');
console.log('dex-sync: all checks passed');
