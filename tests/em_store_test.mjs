// Unit tests for the HUNT tab's saving (docs/em-store.js) and, with SK_BASE set, its sync (docs/em-sync.js) against a
// real serve.py with an empty test data folder (never Thomas's). Test hunts only.
//   node tests/em_store_test.mjs                                  (store only)
//   SK_BASE=http://127.0.0.1:<port>/ node tests/em_store_test.mjs   (tests/test_app.py starts the server and runs this)
import assert from 'node:assert/strict';
const BASE = process.env.SK_BASE;
const phones = { a: new Map(), b: new Map() };
let mem = phones.a, full = false;
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { if (full) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; } mem.set(k, String(v)); },
};
globalThis.window = new EventTarget();
globalThis.document = new EventTarget(); document.visibilityState = 'visible';
globalThis.Event = globalThis.Event || class { constructor(t) { this.type = t; } };
const S = await import('../docs/em-store.js');
const base = { name: 'TEST Lugia', species: 249, level: 70, nature: 5, ivs: [27, 30, 31, 31, 26, 31], pid: 'cf4a0b26', state: '241120F8', tid: 12345, sid: 54321, seed: 0x2A91, advance: 72393, step: 'painting' };

// Saving: a patch merges into the stored hunt, and every save is stamped later than the last.
let a = S.saveHunt('test-lugia', base);
assert.equal(a.pid, 'CF4A0B26'); assert.equal(a.pre, 5000); assert.equal(a.margin, 2000);
const t1 = a.updated;
a = S.saveHunt('test-lugia', { seedCal: 34 });
assert.equal(a.seedCal, 34); assert.equal(a.advance, 72393); assert.ok(a.updated > t1);
for (let i = 0; i < 20; i++) S.saveHunt('test-lugia', { pre: 5000 + i });
assert.equal(S.readHunts()['test-lugia'].pre, 5019);
assert.deepEqual(Object.keys(S.readOut()), ['test-lugia']);

// Overlapping: two open copies change two hunts in turn; both stay.
S.saveHunt('test-two', { ...base, name: 'TEST Two' });
S.saveHunt('test-lugia', { wait: 2348 }); S.saveHunt('test-two', { wait: 1000 }); S.saveHunt('test-lugia', { record: 70045 });
const h = S.readHunts();
assert.equal(h['test-lugia'].wait, 2348); assert.equal(h['test-lugia'].record, 70045); assert.equal(h['test-two'].wait, 1000);

// A refused save changes nothing.
full = true;
assert.equal(S.saveHunt('test-lugia', { wait: 1 }), null);
full = false;
assert.equal(S.readHunts()['test-lugia'].wait, 2348);

// Bad input is cleaned or refused.
assert.equal(S.cleanHunt({ id: 'Bad ID!' }), null);
const c = S.cleanHunt({ id: 'x', ivs: [40, 0, 0, 0, 0, 0], step: 'nope', log: Array.from({ length: 90 }, () => ({ t: new Date().toISOString(), note: 'n' })) });
assert.equal(c.ivs, null); assert.equal(c.step, 'target'); assert.equal(c.log.length, 40);

// The attempts log: newest first, at most 40.
for (let i = 0; i < 45; i++) S.addLog('test-lugia', { step: 'finish', aim: 72393, hit: 72300 + i, note: 'try ' + i });
assert.equal(S.readHunts()['test-lugia'].log.length, 40);
assert.equal(S.readHunts()['test-lugia'].log[0].hit, 72344);

// A backup or import keeps hunts that are already here.
assert.deepEqual(S.mergeHunts({ 'test-lugia': { ...base, id: 'test-lugia', wait: 9 }, 'test-new': { ...base, id: 'test-new' } }), { added: 1, kept: 1 });
assert.equal(S.readHunts()['test-lugia'].wait, 2348);

// Delete leaves a marker that waits for blackbird.
assert.ok(S.deleteHunt('test-new'));
assert.equal(S.readHunts()['test-new'], undefined); assert.equal(S.readOut()['test-new'].gone, true);
console.log('em-store: OK');

if (BASE) {
  const realFetch = globalThis.fetch;
  let delay = 0, offline = false, onSend = null;
  globalThis.fetch = async (u, o) => {
    if (offline) throw new TypeError('Load failed');
    if (onSend) { const f = onSend; onSend = null; f(); }
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const { keepalive, ...rest } = o;
    return realFetch(BASE + u, rest);
  };
  const server = async () => (await (await realFetch(BASE + 'api/hunts')).json()).hunts;
  const Y = await import('../docs/em-sync.js');
  assert.match(Y.syncText(), /on this phone only/);
  // First sync: everything goes up, nothing waits.
  assert.ok(await Y.syncNow());
  let s = await server();
  assert.equal(s['test-lugia'].wait, 2348); assert.equal(s['test-two'].name, 'TEST Two'); assert.equal(s['test-new'].gone, true);
  assert.equal(Object.keys(S.readOut()).length, 0); assert.match(Y.syncText(), /saved on blackbird too/);
  // Offline: the change waits and says so, then goes up.
  offline = true;
  S.saveHunt('test-lugia', { wait: 2355 });
  assert.equal(await Y.syncNow(), false);
  assert.match(Y.syncText(), /1 change saved on this phone, waiting for blackbird/);
  offline = false;
  assert.ok(await Y.syncNow());
  assert.equal((await server())['test-lugia'].wait, 2355);
  // Slow: a change made while a sync is on its way isn't undone by the older answer.
  delay = 800; onSend = () => setTimeout(() => S.saveHunt('test-two', { wait: 1234 }), 100);
  S.saveHunt('test-lugia', { wait: 2360 });
  await Y.syncNow();
  delay = 0;
  assert.equal(S.readHunts()['test-two'].wait, 1234);
  assert.ok(S.readOut()['test-two']);
  await Y.syncNow();
  s = await server();
  assert.equal(s['test-lugia'].wait, 2360); assert.equal(s['test-two'].wait, 1234);
  // Another phone gets them all, and its delete reaches blackbird and phone A.
  mem = phones.b;
  mem.set('sk.em.sync', '{}');
  const Y2 = Y; // same module: switch storage, then sync as phone B
  assert.ok(await Y2.syncNow());
  assert.equal(S.readHunts()['test-lugia'].wait, 2360);
  assert.ok(S.deleteHunt('test-two'));
  assert.ok(await Y2.syncNow());
  assert.equal((await server())['test-two'].gone, true);
  mem = phones.a;
  assert.ok(await Y.syncNow());
  assert.equal(S.readHunts()['test-two'], undefined);
  // Blackbird refuses a hunt that isn't one, and the wrong header.
  const bad = await realFetch(BASE + 'api/hunts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"hunts":{}}' });
  assert.equal(bad.status, 403);
  console.log('em-sync: OK');
}
