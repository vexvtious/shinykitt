// Unit tests for docs/dex-store.js (how Dex lines are saved), with a stand-in for the phone's storage.
// Run: node tests/dex_store_test.mjs   (tests/test_app.py runs it)
import assert from 'node:assert/strict';
const mem = new Map();
let refuse = false;
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { if (refuse) throw new Error('QuotaExceededError'); mem.set(k, String(v)); },
};
globalThis.window = { dispatchEvent() {} };
globalThis.Event = class { constructor(t) { this.type = t; } };
const { KEY, OUT, readLines, readOut, writeLine, mergeLines, cleanRec, applyServer } = await import('../docs/dex-store.js');

// Empty or broken storage reads as no lines.
assert.deepEqual(readLines(), {});
mem.set(KEY, 'not json'); assert.deepEqual(readLines(), {});
mem.set(KEY, '[1,2]'); assert.deepEqual(readLines(), {});
mem.delete(KEY);

// A record keeps only known fields, with sane values.
const r = cleanRec({ target: true, caught: true, caughtAs: 487, now: '487', game: 'pt', ball: ' Dusk Ball ', date: '2026-12-31', note: 'x'.repeat(500), line: 'Giratina', evil: '<script>' });
assert.equal(r.target, true); assert.equal(r.caughtAs, 487); assert.equal(r.now, 487); assert.equal(r.ball, 'Dusk Ball');
assert.equal(r.note.length, 400); assert.equal(r.evil, undefined);
assert.equal(cleanRec({ target: false, caught: false }), null, 'an empty line is not kept');
assert.equal(cleanRec({ target: 'yes' }), null, 'only true counts as targeted');
assert.equal(cleanRec({ caught: false, caughtAs: 5, target: true }).caughtAs, '', 'no caught-as without a catch');
assert.equal(cleanRec({ target: true, game: 'zz', date: 'soon' }).game, '');

// Saving one line never touches another, even when the copy in memory is out of date (two open windows).
assert.equal(writeLine('248', { target: true }), true);
mem.set(KEY, JSON.stringify({ ...JSON.parse(mem.get(KEY)), 78: { target: true, caught: true, caughtAs: 151 } })); // another window saved Mew
assert.equal(writeLine('165', { target: true }), true);
assert.deepEqual(Object.keys(readLines()).sort(), ['165', '248', '78']);
// Clearing a line removes it.
writeLine('165', { target: false }); assert.equal(readLines()['165'], undefined);
// Refused storage reports false and changes nothing.
refuse = true; assert.equal(writeLine('230', { target: true }), false); refuse = false;
assert.equal(readLines()['230'], undefined);

// Merging (backup or the old Shinydex): adds new lines, keeps what's here, ignores junk.
const m = mergeLines({ c248: { target: true, caught: true }, c200: { target: true }, bad: { target: true }, c9: { target: false } });
assert.deepEqual(m, { added: 1, kept: 1 });
assert.equal(readLines()['248'].caught, false, 'merge never overwrites a line this phone has');
assert.equal(readLines()['200'].target, true);
assert.deepEqual(mergeLines(null), { added: 0, kept: 0 });

// ---- Waiting for blackbird (0.14.0)
mem.clear();
// Every save also waits in sk.dex.out; a cleared line waits as { gone }.
writeLine('248', { target: true, updated: '2026-12-31T12:00:00.000Z' });
assert.equal(readOut()['248'].target, true);
writeLine('248', { target: false, updated: '2026-12-31T12:00:05.000Z' });
assert.deepEqual(readOut()['248'], { gone: true, updated: '2026-12-31T12:00:05.000Z' });
assert.equal(readLines()['248'], undefined);
// Two saves in the same millisecond still get later times, so blackbird keeps the last.
writeLine('230', { target: true, updated: '2026-12-31T12:00:09.000Z' });
writeLine('230', { target: true, note: 'second', updated: '2026-12-31T12:00:09.000Z' });
assert.equal(readLines()['230'].updated, '2026-12-31T12:00:09.001Z');
assert.equal(readOut()['230'].note, 'second');
// If the waiting list can't be saved, the line isn't half-saved.
const setItem = globalThis.localStorage.setItem;
globalThis.localStorage.setItem = (k, v) => { if (k === OUT) throw new Error('QuotaExceededError'); setItem(k, v); };
assert.equal(writeLine('300', { target: true }), false);
assert.equal(readLines()['300'], undefined, 'the line came back out when it could not wait for blackbird');
globalThis.localStorage.setItem = setItem;
// A backup's new lines wait for blackbird too.
mergeLines({ c400: { target: true, updated: '2026-10-01T00:00:00.000Z' } });
assert.equal(readOut()['400'].target, true);

// Blackbird's answer: what it has stops waiting; other phones' lines come in; clears come in; lines changed here
// while the sync was on its way stay as they are and keep waiting.
mem.clear();
writeLine('248', { target: true, updated: '2026-12-31T12:00:00.000Z' });
const sent = readOut();
writeLine('165', { target: true, updated: '2026-12-31T12:00:01.000Z' });       // changed while the sync was on its way
const r2 = applyServer({
  248: { ...readLines()['248'] },
  78: { target: true, caught: true, caughtAs: 151, now: 151, line: 'Mew', updated: '2026-10-12T00:00:00.000Z' },  // another phone
  165: { gone: true, updated: '2026-12-01T00:00:00.000Z' },                           // older clear: the waiting change wins
}, sent);
assert.equal(readOut()['248'], undefined, 'blackbird has it, so it stops waiting');
assert.equal(readOut()['165'].target, true, 'a newer change here keeps waiting');
assert.equal(readLines()['165'].target, true, '...and is not undone by blackbird');
assert.equal(readLines()['78'].caught, true, 'a catch from another phone comes in');
assert.equal(r2.changed, 1);
// A clear from another phone comes in.
applyServer({ 78: { gone: true, updated: '2027-01-01T00:00:00.000Z' }, 165: readOut()['165'], 248: readLines()['248'] }, readOut());
assert.equal(readLines()['78'], undefined);
assert.deepEqual(readOut(), {});
// A line blackbird doesn't have goes up again.
const r3 = applyServer({}, {});
assert.equal(r3.requeued, 2);
assert.deepEqual(Object.keys(readOut()).sort(), ['165', '248']);
// A changed line sent, then changed again in the same millisecond, keeps waiting (compared in full, not by time).
mem.clear();
writeLine('248', { target: true, updated: '2026-12-31T12:00:00.000Z' });
const s2 = readOut();
writeLine('248', { target: true, note: 'later', updated: '2026-12-31T12:00:00.000Z' });
applyServer({ 248: s2['248'] }, s2);
assert.equal(readLines()['248'].note, 'later');
assert.equal(readOut()['248'].note, 'later');
console.log('dex-store: all checks passed');
