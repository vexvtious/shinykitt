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
const { KEY, readLines, writeLine, mergeLines, cleanRec } = await import('../docs/dex-store.js');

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
console.log('dex-store: all checks passed');
