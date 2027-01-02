// End-to-end workflow tests (tests/WORKFLOWS.md), in WebKit at iPhone size, against one copy of Shinykitt.
// Test data only (TEST profiles, TEST Dex lines), never Thomas's own.
//   NODE_PATH=<folder with playwright> node tests/workflows.cjs <built copy folder> prod   (what deploy.sh runs)
// Each test gets its own throwaway server (serve.py on a free 127.0.0.1 port) with its own empty marks folder,
// so tests never see each other's marks and never touch Thomas's. A URL instead of a folder tests that running
// copy without the blackbird sync checks' isolation (don't use it against the live copy).
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { webkit, devices } = require('playwright');
const target = process.argv[2] || 'http://127.0.0.1:8806/';
const SITE = /^https?:/.test(target) ? null : path.resolve(target);
let base = SITE ? null : target;
const env = process.argv[3] || 'prod';
const version = fs.readFileSync(path.join(__dirname, '..', 'VERSION'), 'utf8').trim();
const results = [];
const check = (c, m) => { if (!c) throw new Error(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64e = (o) => Buffer.from(JSON.stringify(o), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TEST = { name: 'TEST Emerald', game: 'emerald', tid: 12345, sid: 54321 };
// Catch what the app copies, so the tests can read the link it made.
const CAPTURE = () => {
  window.__copied = null;
  try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied = t; } }, configurable: true }); } catch {}
};

// A throwaway blackbird for one test: the built copy, a free port, an empty marks folder.
const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });
async function startServer() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-wf-marks-'));
  const port = await freePort();
  const proc = spawn('python3', [path.join(__dirname, '..', 'serve.py'), '--dir', SITE, '--port', String(port), '--data', data], { stdio: 'ignore' });
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(url + 'version.js')).ok) break; } catch { /* not up yet */ } await sleep(100); }
  return {
    url,
    lines: async () => (await (await fetch(url + 'api/dex')).json()).lines,
    post: async (lines, first = false) => (await fetch(url + 'api/dex', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shinykitt': '1' }, body: JSON.stringify({ lines, first }) })).json(),
    hunts: async () => (await (await fetch(url + 'api/hunts')).json()).hunts,
    stop: () => { proc.kill(); fs.rmSync(data, { recursive: true, force: true }); },
  };
}

async function run(name, fn, opts = {}) {
  const srv = SITE ? await startServer() : null;
  if (srv) base = srv.url;
  const browser = await webkit.launch();
  // HUNT is used on a computer (Thomas, Jan 1 2027), so its workflows run in a desktop-sized window.
  const ctx = await browser.newContext({ ...(opts.desktop ? { viewport: { width: 1280, height: 800 } } : devices['iPhone 13']), ...(opts.noWorker ? { serviceWorkers: 'block' } : {}) });
  await ctx.addInitScript(CAPTURE);
  const page = await ctx.newPage();
  try {
    check(!opts.needsServer || srv, 'needs a built copy folder, not a URL');
    await fn(page, ctx, srv, browser);
    results.push(['PASS', name]);
  } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); }
  await browser.close();
  if (srv) srv.stop();
}
const open = async (page, hash = '') => { await page.goto(base + hash, { waitUntil: 'load' }); await page.waitForSelector('#app-version'); };
const engineReady = (page) => page.waitForFunction(() => /^Engine: /.test(document.querySelector('#about-engine').textContent), null, { timeout: 30000 });
const stored = (page, k) => page.evaluate((k) => JSON.parse(localStorage.getItem('sk.' + k) || 'null'), k);
async function addTestProfile(page) {
  await page.click('.tabs [data-go="setup"]');
  await page.fill('#p-name', TEST.name);
  await page.selectOption('#p-game', TEST.game);
  await page.fill('#p-tid', String(TEST.tid));
  await page.fill('#p-sid', String(TEST.sid));
  await page.click('#p-form button[type="submit"]');
  await page.waitForFunction(() => /TEST Emerald/.test(document.querySelector('#profile-chip').textContent));
}
async function search(page) {
  await page.click('.tabs [data-go="search"]');
  await page.waitForSelector('#s-go:not([disabled])');
  await page.waitForFunction(() => document.querySelector('#s-mon') && document.querySelector('#s-mon').options.length > 0, null, { timeout: 30000 });
  await page.click('#s-go');
  await page.waitForFunction(() => /matches for|No matches for|Error/.test(document.querySelector('#s-status').textContent), null, { timeout: 60000 });
  const status = await page.textContent('#s-status');
  check(!/Error/.test(status), 'search failed: ' + status);
  return status;
}
async function pasteImport(page, link) {
  await page.click('.tabs [data-go="setup"]');
  await page.evaluate(() => { document.querySelector('#p-paste').closest('details').open = true; });
  await page.fill('#p-paste', link);
  await page.click('#p-paste-go');
}
async function copied(page, button) {
  await page.click('.tabs [data-go="setup"]');
  await page.evaluate((b) => { document.querySelector(b).closest('details').open = true; }, button);
  await page.click(button);
  await page.waitForFunction(() => window.__copied || document.querySelector('#l-copy-fallback').value, null, { timeout: 5000 });
  return page.evaluate(() => window.__copied || document.querySelector('#l-copy-fallback').value);
}

(async () => {
  await run('1 Open: Setup first, engine loads, version at the very bottom', async (page) => {
    await open(page);
    await engineReady(page);
    check(!(await page.isHidden('#screen-setup')), 'Setup should show with no profile');
    const ver = await page.textContent('#app-version');
    const want = `SHINYKITT ${version}`;
    check(ver.trim() === want, `bottom line is "${ver}", wanted "${want}"`);
    const last = await page.evaluate(() => { const d = document.querySelector('.device'); return d.lastElementChild.id; });
    check(last === 'app-version', 'version is not the last thing on the page');
  });

  await run('2 Make a profile; it stays after reopening', async (page) => {
    await open(page);
    await addTestProfile(page);
    await page.reload({ waitUntil: 'load' });
    check(/TEST Emerald · 12345\/54321/.test(await page.textContent('#profile-chip')), 'profile gone after reopening');
  });

  await run('3 Search with the engine', async (page) => {
    await open(page);
    await addTestProfile(page);
    await search(page);
  });

  await run('4 Find my Secret ID matches PokéFinder (PID E97E0000)', async (page) => {
    await open(page);
    await engineReady(page);
    await page.click('.tabs [data-go="setup"]');
    await page.evaluate(() => { document.querySelector('#f-go').closest('details').open = true; });
    await page.fill('#f-tid', '0');
    await page.selectOption('#f-nature', '14');
    for (const [i, v] of [17, 19, 20, 18, 3, 2].entries()) await page.fill('#fiv' + i, String(v));
    await page.uncheck('#f-shiny');
    await page.click('#f-go');
    await page.waitForSelector('#f-results li');
    const text = await page.textContent('#f-results');
    check(/PID E97E0000/i.test(text), 'expected PID E97E0000, got: ' + text.slice(0, 120));
  });

  await run('5 Works offline after one visit', async (page, ctx) => {
    await open(page);
    const sw = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return 'no service worker in this browser';
      await navigator.serviceWorker.ready;
      return 'ok';
    });
    check(sw === 'ok', sw);
    await page.reload({ waitUntil: 'load' }); // now served through the service worker
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 10000 });
    await addTestProfile(page);
    await ctx.setOffline(true);
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('#app-version');
    await engineReady(page);
    await search(page);
  });

  await run('6 Import link from the GitHub Pages copy', async (page) => {
    const old = [{ ...TEST, console: 'ndsslot2', deadBattery: false, seed: '', recordAdvance: null, paintings: '', notes: 'from Pages', cal: { static: { advances: 42 } } }];
    const link = 'https://vexvtious.github.io/shinykitt/#import=' + b64e(old);
    await open(page);
    await pasteImport(page, link);
    let profiles = await stored(page, 'profiles');
    check(profiles.length === 1 && profiles[0].notes === 'from Pages' && profiles[0].cal.static.advances === 42, 'pasted link: ' + JSON.stringify(profiles));
    // Opening the link itself on this copy works too, and updates rather than duplicates.
    await page.goto(base + '#import=' + b64e([{ ...old[0], notes: 'opened' }]), { waitUntil: 'load' });
    await page.waitForSelector('#app-version');
    profiles = await stored(page, 'profiles');
    check(profiles.length === 1 && profiles[0].notes === 'opened', 'opened link: ' + JSON.stringify(profiles));
    check(!(await page.evaluate(() => location.hash)), 'link left in the address bar');
  });

  await run('7 Full backup and restore on another phone', async (page) => {
    await open(page);
    await addTestProfile(page);
    await page.evaluate(() => {
      const p = JSON.parse(localStorage.getItem('sk.profiles'));
      p[0].cal = { static: { advances: 7 } };
      localStorage.setItem('sk.profiles', JSON.stringify(p));
      localStorage.setItem('sk.attempts', JSON.stringify([
        { when: '2026-12-30T20:00:00.000Z', game: 'emerald', profile: 'TEST Emerald', target: 'test', hit: null, note: 'hit 1200, aimed 1210' },
        { when: '2026-12-30T19:00:00.000Z', game: 'emerald', profile: 'TEST Emerald', target: 'test', hit: null, note: 'hit 1190, aimed 1210' }]));
      localStorage.setItem('sk.idcal.platinum', JSON.stringify({ delay: 3, second: 1 }));
      localStorage.setItem('sk.target', JSON.stringify({ summary: 'test target' }));
    });
    await page.reload({ waitUntil: 'load' });
    const link = await copied(page, '#p-backup');
    check(/#backup=[A-Za-z0-9_-]+$/.test(link), 'no backup link: ' + String(link).slice(0, 80));
    // A second phone: a fresh browser.
    const browser2 = await webkit.launch();
    const ctx2 = await browser2.newContext({ ...devices['iPhone 13'] });
    const p2 = await ctx2.newPage();
    try {
      await open(p2);
      await pasteImport(p2, link);
      await pasteImport(p2, link); // twice adds nothing twice
      const profiles = await stored(p2, 'profiles'), attempts = await stored(p2, 'attempts');
      check(profiles.length === 1 && profiles[0].cal.static.advances === 7, 'profiles: ' + JSON.stringify(profiles));
      check(attempts.length === 2 && attempts[0].note === 'hit 1200, aimed 1210', 'attempts: ' + JSON.stringify(attempts));
      check((await stored(p2, 'idcal.platinum'))?.delay === 3, 'TID/SID calibration missing');
      check((await stored(p2, 'target'))?.summary === 'test target', 'target missing');
    } finally { await browser2.close(); }
  });

  // ---------------------------------------------------------------- Dex (0.13.0): the shiny tracker
  // Test lines only: Giratina line (248) targeted, Mew line (78) caught, Spinda line (165) targeted.
  const DEX_TEST = {
    248: { target: true, caught: false, line: 'Giratina', updated: '2026-12-31T12:00:00.000Z' },
    78: { target: true, caught: true, caughtAs: 151, now: 151, game: 'em', note: 'TEST catch', line: 'Mew', updated: '2026-12-31T12:00:00.000Z' },
    165: { target: true, caught: false, line: 'Spinda', updated: '2026-12-31T12:00:00.000Z' },
  };
  const TEST_PT = { name: 'TEST Platinum', game: 'platinum', tid: 12345, sid: 54321 };
  const seedDex = (page, lines = DEX_TEST) => page.evaluate((l) => localStorage.setItem('sk.dex.lines', JSON.stringify(l)), lines);
  const dexReady = (page) => page.waitForFunction(() => window.SKDEX && window.SKDEX.ready(), null, { timeout: 30000 });
  const openDex = async (page) => { await page.click('.tabs [data-go="dex"]'); await dexReady(page); await page.waitForSelector('#dx-grid, #e-back'); if (await page.$('#e-back')) await page.click('#e-back'); await page.waitForSelector('#dx-grid'); };
  const openEntry = async (page, id) => { await page.evaluate((i) => window.SKDEX.open(i), id); await page.waitForSelector('#e-title'); };
  // A TEST hunt: the Lugia spread on seed 2A91 (not shiny for the TEST IDs), as the HUNT tab saves it.
  const HUNT_TEST = { id: 'test-lugia', name: 'TEST Lugia', species: 249, level: 70, method: 1, nature: 5, ivs: [27, 30, 31, 31, 26, 31], pid: 'CF4A0B26', state: '241120F8',
    shiny: false, tid: 12345, sid: 54321, seed: 0x2A91, advance: 72393, step: 'painting', console: 'ndsslot2', pre: 5000, seedCal: 0, checkAdv: 2500, posWait: 800,
    ssDelay: 260, margin: 2000, position: null, record: null, wait: null, seedHit: false, done: false, note: '', log: [], updated: '2027-01-01T12:00:00.000Z' };
  async function addProfile(page, p) {
    await page.click('.tabs [data-go="setup"]');
    await page.fill('#p-name', p.name);
    await page.selectOption('#p-game', p.game);
    await page.fill('#p-tid', String(p.tid));
    await page.fill('#p-sid', String(p.sid));
    await page.click('#p-form button[type="submit"]');
    await page.waitForFunction((n) => document.querySelector('#profile-chip').textContent.includes(n), p.name);
  }

  await run('8 Dex: countdown, tally and the lines still to catch', async (page) => {
    await open(page);
    await seedDex(page);
    await page.reload({ waitUntil: 'load' });
    await openDex(page);
    check(/^\d+D \d\dH$/.test((await page.textContent('#dx-cd')).trim()), 'no Bank countdown');
    check((await page.textContent('#dx-tally')).trim() === '1/3', 'tally is ' + await page.textContent('#dx-tally'));
    const names = await page.$$eval('#dx-grid .dx-tile .nm', (els) => els.map((e) => e.textContent));
    check(names.includes('Giratina') && names.includes('Spinda') && !names.includes('Mew'), 'to-do list: ' + names.join(','));
    await page.click('[data-show="caught"]');
    const caught = await page.$$eval('#dx-grid .dx-tile .nm', (els) => els.map((e) => e.textContent));
    check(caught.length === 1 && caught[0] === 'Mew', 'caught list: ' + caught.join(','));
    await page.click('[data-show="all"]');
    check((await page.$$('#dx-grid .dx-tile')).length === 807, 'ALL should show 807 Pokémon');
  });

  await run('9 Dex: bring Shinydex lines over with the Import box, twice adds nothing twice', async (page) => {
    await open(page);
    await dexReady(page);
    const link = '#dex=' + b64e({ app: 'shinydex', v: 1, lines: { c248: DEX_TEST[248], c78: DEX_TEST[78] } });
    await pasteImport(page, link);
    let lines = await stored(page, 'dex.lines');
    check(lines && lines['248']?.target && lines['78']?.caught && lines['78'].note === 'TEST catch', 'after import: ' + JSON.stringify(lines));
    await pasteImport(page, link);
    lines = await stored(page, 'dex.lines');
    check(Object.keys(lines).length === 2, 'second import changed things: ' + JSON.stringify(lines));
  });

  await run('10 Dex: target and catch save, and stay after reopening', async (page) => {
    await open(page);
    await openDex(page);
    await openEntry(page, 487);
    await page.click('#b-target');
    await page.click('#b-caught');
    await page.reload({ waitUntil: 'load' });
    await dexReady(page);
    const l = (await stored(page, 'dex.lines'))['248'];
    check(l && l.target && l.caught && l.caughtAs === 487 && /^\d{4}-\d\d-\d\d$/.test(l.date), 'Giratina line: ' + JSON.stringify(l));
  });

  await run('11 Dex save: a slow typist who leaves before the save timer still keeps the note', async (page) => {
    await open(page);
    await seedDex(page);
    await page.reload({ waitUntil: 'load' });
    await openDex(page);
    await openEntry(page, 487);
    await page.type('#d-note', 'slow note', { delay: 120 });
    await page.click('#e-back'); // straight away, before the 0.6 s wait ends
    check((await stored(page, 'dex.lines'))['248'].note === 'slow note', 'note lost when leaving the entry');
    await openEntry(page, 487);
    await page.fill('#d-ball', 'Dusk Ball');
    // the phone is locked mid-typing
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    check((await stored(page, 'dex.lines'))['248'].ball === 'Dusk Ball', 'ball lost when the app went to the background');
  });

  await run('12 Dex save: overlapping saves, rapid taps and two open copies, lose nothing', async (page, ctx) => {
    await open(page);
    await seedDex(page);
    await page.reload({ waitUntil: 'load' });
    await openDex(page);
    await openEntry(page, 443); // Gible line, not in the test data
    for (let i = 0; i < 7; i++) await page.click('#b-target'); // odd number of taps: ends targeted
    check((await stored(page, 'dex.lines'))['230']?.target === true, 'rapid taps left the wrong state');
    // A second copy of the app, open at the same time, changes another line.
    const p2 = await ctx.newPage();
    await open(p2);
    await openDex(p2);
    await openEntry(p2, 384); // Rayquaza line
    await openEntry(page, 327); // Spinda line, in the first copy
    await Promise.all([p2.click('#b-target'), page.click('#b-caught')]);
    const lines = await stored(page, 'dex.lines');
    check(lines['200']?.target && lines['165']?.caught && lines['230']?.target && lines['248']?.target && lines['78']?.caught, 'a line was lost: ' + JSON.stringify(Object.keys(lines)));
  });

  await run('13 Dex save: works offline and keeps what was saved offline', async (page, ctx) => {
    await open(page);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 10000 });
    await ctx.setOffline(true);
    await page.reload({ waitUntil: 'load' });
    await openDex(page);
    await openEntry(page, 487);
    await page.click('#b-target');
    await page.reload({ waitUntil: 'load' });
    await openDex(page);
    if (await page.$('#e-back')) await page.click('#e-back'); // it reopens on the last entry
    check((await stored(page, 'dex.lines'))['248']?.target === true, 'offline save lost');
    check((await page.$$('#dx-grid .dx-tile')).length === 1, 'the Dex did not draw offline');
  });

  await run('14 Dex save: says so when the phone refuses to save', async (page) => {
    await open(page);
    await openDex(page);
    await openEntry(page, 487);
    await page.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'sk.dex.lines') throw new Error('QuotaExceededError'); return set.call(this, k, v); }; });
    await page.click('#b-target');
    await page.waitForFunction(() => /Couldn't save/.test(document.querySelector('#toast').textContent), null, { timeout: 3000 });
  });

  await run('15 Hunt it: an entry opens Search on that Pokémon with your profile', async (page) => {
    await open(page);
    await addProfile(page, TEST_PT);
    await openDex(page);
    await openEntry(page, 487);
    await page.click('#b-hunt');
    await page.waitForSelector('#s-hunt:not([hidden])', { timeout: 30000 });
    check(/Giratina/.test(await page.textContent('#s-hunt-text')), 'banner: ' + await page.textContent('#s-hunt-text'));
    await page.waitForFunction(() => /Giratina/.test(document.querySelector('#s-mon').selectedOptions[0]?.textContent || ''), null, { timeout: 30000 })
      .catch(async () => { throw new Error('Search picked ' + await page.$eval('#s-mon', (s) => s.selectedOptions[0]?.textContent || 'nothing')); });
    await search(page);
  });

  await run('16 Got it: the Timer marks the line caught and logs it', async (page) => {
    await open(page);
    await addProfile(page, TEST_PT);
    await page.evaluate(() => {
      const p = JSON.parse(localStorage.getItem('sk.profiles'))[0];
      localStorage.setItem('sk.target', JSON.stringify({ gen: 4, game: 'platinum', profileId: p.id, mon: 'Giratina', year: 2009, date: '2009-01-01', hour: 10, minute: 0, second: 30, delay: 600, seed: '00000000', advances: 1, summary: 'Giratina · TEST target' }));
    });
    await page.reload({ waitUntil: 'load' });
    await dexReady(page);
    await page.click('.tabs [data-go="timer"]');
    await page.waitForSelector('#t-gotit:not([hidden])');
    await page.click('#t-gotit');
    const l = (await stored(page, 'dex.lines'))['248'];
    check(l && l.caught && l.game === 'pt', 'line not caught: ' + JSON.stringify(l));
    check(/Caught it! Shiny Giratina/.test((await stored(page, 'attempts'))[0].note), 'catch not logged');
    check(await page.isHidden('#t-gotit'), 'button still showing');
  });

  await run('17 Full backup carries the Dex lines to another phone', async (page) => {
    await open(page);
    await addTestProfile(page);
    await seedDex(page);
    await page.reload({ waitUntil: 'load' });
    await dexReady(page);
    const link = await copied(page, '#p-backup');
    const browser2 = await webkit.launch();
    const ctx2 = await browser2.newContext({ ...devices['iPhone 13'] });
    const p2 = await ctx2.newPage();
    try {
      await open(p2);
      await dexReady(p2);
      await pasteImport(p2, link);
      const lines = await stored(p2, 'dex.lines');
      check(lines && Object.keys(lines).length === 3 && lines['78'].note === 'TEST catch', 'Dex lines: ' + JSON.stringify(lines));
    } finally { await browser2.close(); }
  });

  await run('18 Dex sprites: an entry shows the big normal and shiny sprites, and the list shows icons', async (page) => {
    await open(page);
    await seedDex(page);
    await page.reload({ waitUntil: 'load' });
    await openDex(page);
    const icon = await page.evaluate(() => new Promise((res) => { const im = new Image(); im.onload = () => res(im.naturalWidth); im.onerror = () => res(0); im.src = 'dex/icons.png'; }));
    check(icon > 0, 'the icon sheet (dex/icons.png) did not load');
    for (const id of [1, 248, 493, 649, 807]) {
      await openEntry(page, id);
      await page.waitForFunction(() => { const c = document.querySelector('#cv-s'); return c && c.width > 0; }, null, { timeout: 10000 });
      await page.waitForTimeout(400);
      const r = await page.evaluate(() => {
        const ink = (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; };
        return { n: ink(document.querySelector('#cv-n')), s: ink(document.querySelector('#cv-s')), missing: !document.querySelector('#dx-nosprite').hidden };
      });
      check(!r.missing && r.n > 50 && r.s > 50, `#${id}: big sprites missing (normal ${r.n} px, shiny ${r.s} px drawn). Are dex/sprites on this copy? Run scripts/get-assets.sh, then deploy again`);
      await page.click('#e-back');
    }
  });

  await run('19 Fits the screen: nothing spills off the bottom or the side, on iPhone SE and iPhone 13', async () => {
    const FIT = () => {
      const vw = innerWidth, vh = innerHeight, out = [];
      const de = document.documentElement;
      if (de.scrollWidth > vw + 1) out.push(`page is ${de.scrollWidth - vw}px wider than the screen`);
      if (de.scrollHeight > vh + 1) out.push(`page is ${de.scrollHeight - vh}px taller than the screen`);
      for (const s of ['.tabs', '#app-version']) { const r = document.querySelector(s).getBoundingClientRect(); if (r.bottom > vh + 1) out.push(`${s} ends ${Math.round(r.bottom - vh)}px below the screen`); }
      const lcd = document.querySelector('#lcd'); const L = lcd.getBoundingClientRect();
      if (lcd.scrollWidth > lcd.clientWidth + 1) out.push(`the green screen scrolls sideways by ${lcd.scrollWidth - lcd.clientWidth}px`);
      const nm = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).join('.') : '');
      const clipped = (e) => { for (let a = e.parentElement; a && a !== lcd; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o !== 'visible') return true; } return false; };
      for (const e of lcd.querySelectorAll('*')) {
        if (e.closest('[hidden]') || clipped(e)) continue;
        const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
        if (r.right > L.right + 1 || r.left < L.left - 1) out.push(`${nm(e)} sticks out ${Math.round(Math.max(r.right - L.right, L.left - r.left))}px`);
        if (out.length > 15) break;
      }
      // The frame: scroll the screen halfway, then nothing may draw over the black frame at its edges.
      const W = document.querySelector('#lcd-wrap');
      if (!W) out.push('no frame around the green screen (#lcd-wrap)');
      else {
        const R = W.getBoundingClientRect(), top = lcd.scrollTop;
        lcd.scrollTop = (lcd.scrollHeight - lcd.clientHeight) / 2;
        for (const [x, y, side] of [[R.left + R.width / 2, R.bottom - 4, 'bottom'], [R.left + R.width / 2, R.top + 4, 'top'], [R.left + 3, R.top + R.height / 2, 'left'], [R.right - 3, R.top + R.height / 2, 'right']]) {
          const e = document.elementFromPoint(x, y);
          if (e !== W) out.push(`${e ? nm(e) : 'nothing'} draws over the frame's ${side} edge`);
        }
        lcd.scrollTop = top;
      }
      return out;
    };
    const problems = [];
    for (const dev of ['iPhone SE', 'iPhone 13']) {
      const browser = await webkit.launch();
      const ctx = await browser.newContext({ ...devices[dev] });
      await ctx.addInitScript(CAPTURE);
      const page = await ctx.newPage();
      try {
        await open(page);
        await addProfile(page, TEST_PT);
        await seedDex(page);
        await page.reload({ waitUntil: 'load' });
        const look = async (where) => { await page.waitForTimeout(250); for (const p of await page.evaluate(FIT)) problems.push(`${dev}, ${where}: ${p}`); };
        await openDex(page); await look('Dex list');
        await page.evaluate(() => { const d = document.querySelector('#dx-body details'); if (d) d.open = true; }); await look('Dex list, more filters open');
        await openEntry(page, 248);
        for (const t of ['plan', 'where', 'info']) { await page.click(`[data-tab="${t}"]`); await look(`Giratina entry, ${t}`); }
        await page.click('#e-back');
        await page.click('#dx-games-btn'); await look('Dex games');
        for (const t of ['search', 'timer', 'log', 'setup']) { await page.click(`.tabs [data-go="${t}"]`); await look(t); }
        await page.evaluate(() => document.querySelectorAll('#screen-setup details').forEach((d) => { d.open = true; })); await look('setup, everything open');
      } catch (e) { problems.push(`${dev}: ${e.message.split('\n')[0]}`); }
      await browser.close();
    }
    check(!problems.length, problems.slice(0, 20).join(' | '));
  });

  // ---------------------------------------------------------------- Dex marks on blackbird (0.14.0)
  const synced = (page, ms = 20000) => page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem('sk.dex.sync') || '{}'), o = JSON.parse(localStorage.getItem('sk.dex.out') || '{}');
    return s.joined && !Object.keys(o).length;
  }, null, { timeout: ms }).catch(() => { throw new Error('the phone did not finish syncing with blackbird'); });
  const waiting = (page) => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('sk.dex.out') || '{}')).length);
  const syncLine = async (page) => { await page.click('.tabs [data-go="setup"]'); await page.evaluate(() => { document.querySelector('#about-sync').closest('details').open = true; }); return page.textContent('#about-sync'); };
  const until = async (fn, what, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return; } catch { /* try again */ } await sleep(250); } throw new Error('timed out: ' + what); };

  await run('20 Blackbird: a Dex mark reaches blackbird, Setup says so, and Claude can read it', async (page, ctx, srv) => {
    await open(page);
    await openDex(page);
    await openEntry(page, 487);
    await page.click('#b-target');
    await page.click('#b-caught');
    await synced(page);
    const l = (await srv.lines())['248'];
    check(l && l.target && l.caught && l.caughtAs === 487 && l.line === 'Giratina', 'on blackbird: ' + JSON.stringify(l));
    check(/saved on blackbird too/.test(await syncLine(page)), 'Setup says: ' + await page.textContent('#about-sync'));
    const txt = await (await fetch(srv.url + 'api/dex/summary.txt')).text();
    check(/Dex: 1 of 1 target lines caught/.test(txt) && /Caught: Giratina/.test(txt), 'summary: ' + txt);
  }, { needsServer: true });

  await run('21 Blackbird: another phone sees the same Dex, and a cleared line clears there too', async (page, ctx, srv, browser) => {
    await open(page);
    await seedDex(page);
    await page.reload({ waitUntil: 'load' });
    await dexReady(page);
    await until(async () => Object.keys(await srv.lines()).length === 3, 'phone A\'s test lines on blackbird');
    const ctx2 = await browser.newContext({ ...devices['iPhone 13'] });
    const b = await ctx2.newPage();
    await open(b);
    await openDex(b);
    await synced(b);
    await until(async () => (await b.textContent('#dx-tally')).trim() === '1/3', 'phone B shows 1/3');
    await openEntry(b, 327);
    await b.click('#b-target'); // Spinda: untargeted, nothing else on it, so the line is cleared
    await synced(b);
    check((await srv.lines())['165']?.gone === true, 'the clear did not reach blackbird');
    await page.reload({ waitUntil: 'load' });
    await dexReady(page);
    await until(async () => !(await stored(page, 'dex.lines'))['165'], 'phone A still has Spinda');
    await openDex(page);
    check((await page.textContent('#dx-tally')).trim() === '1/2', 'phone A tally ' + await page.textContent('#dx-tally'));
  }, { needsServer: true });

  await run('22 Blackbird offline: marks save on the phone, wait, and go up when the tunnel is back', async (page, ctx, srv) => {
    await open(page);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 10000 });
    await synced(page);
    await ctx.setOffline(true);
    await page.reload({ waitUntil: 'load' });
    await openDex(page);
    await openEntry(page, 487);
    await page.click('#b-target');
    await openEntry(page, 327);
    await page.click('#b-caught');
    await page.reload({ waitUntil: 'load' }); // reopened with no connection: still there
    await dexReady(page);
    const lines = await stored(page, 'dex.lines');
    check(lines['248']?.target && lines['165']?.caught, 'offline marks lost: ' + JSON.stringify(lines));
    check(await waiting(page) === 2, 'waiting: ' + await waiting(page));
    check(/2 changes saved on this phone, waiting for blackbird/.test(await syncLine(page)), 'Setup says: ' + await page.textContent('#about-sync'));
    check(!(await srv.lines())['248'], 'reached blackbird while offline?');
    await ctx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await synced(page);
    const s = await srv.lines();
    check(s['248']?.target && s['165']?.caught, 'on blackbird after the tunnel came back: ' + JSON.stringify(s));
  }, { needsServer: true });

  await run('23 Blackbird slow: a mark made while a slow sync is on its way is kept and goes up next', async (page, ctx, srv) => {
    await page.route('**/api/dex', async (route) => { await sleep(3000); await route.continue(); });
    await open(page);
    await openDex(page);
    await sleep(500);
    await openEntry(page, 487);
    await page.click('#b-target');
    await sleep(1600);                       // its sync is out now, held up for 3 s
    await openEntry(page, 327);
    await page.click('#b-target');           // made while that sync is on its way
    await until(async () => (await srv.lines())['248'], 'the first mark on blackbird');
    await sleep(300);
    check((await stored(page, 'dex.lines'))['165']?.target, 'the older answer undid the newer mark');
    await synced(page, 30000);
    const s = await srv.lines();
    check(s['248']?.target && s['165']?.target, 'on blackbird: ' + JSON.stringify(Object.keys(s)));
  }, { needsServer: true, noWorker: true });

  await run('24 Blackbird overlapping: two copies and another phone all sync at once, nothing lost', async (page, ctx, srv) => {
    await open(page);
    await seedDex(page);
    await page.reload({ waitUntil: 'load' });
    await openDex(page);
    const p2 = await ctx.newPage();
    await open(p2);
    await openDex(p2);
    await openEntry(page, 443); // Gible line
    await openEntry(p2, 384);   // Rayquaza line
    await Promise.all([
      page.click('#b-target'),
      p2.click('#b-target'),
      srv.post({ 75: { target: true, line: 'Moltres', updated: new Date().toISOString() } }), // another phone
    ]);
    await synced(page); await synced(p2);
    await until(async () => { const s = await srv.lines(); return ['230', '200', '75', '248', '78', '165'].every((k) => s[k]?.target); }, 'all six lines on blackbird');
    await page.reload({ waitUntil: 'load' });
    await dexReady(page);
    await until(async () => { const l = await stored(page, 'dex.lines'); return ['230', '200', '75', '248', '78', '165'].every((k) => l[k]?.target); }, 'all six lines on the phone');
  }, { needsServer: true });

  await run('25 Blackbird first sync: old catches on blackbird fill in, the phone\'s own marks stay', async (page, ctx, srv) => {
    // The old tracker's catches are on blackbird first (scripts/dex-import.py), as for Thomas.
    await srv.post({
      78: { target: true, caught: true, caughtAs: 151, now: 151, game: 'em', note: 'TEST old catch', line: 'Mew', updated: '2026-10-12T17:52:54.585Z' },
      248: { target: true, caught: true, caughtAs: 487, now: 487, date: '2026-10-12', line: 'Giratina', updated: '2026-10-12T18:14:58.547Z' },
    }, true);
    // A phone from 0.13.1: lines on the phone only, never synced.
    await ctx.addInitScript(() => {
      if (localStorage.getItem('sk.dex.lines')) return;
      localStorage.setItem('sk.dex.lines', JSON.stringify({
        248: { target: true, caught: false, note: 'TEST phone note', line: 'Giratina', updated: '2026-12-31T20:00:00.000Z' },
        165: { target: true, caught: false, line: 'Spinda', updated: '2026-12-31T20:01:00.000Z' },
      }));
    });
    await open(page);
    await dexReady(page);
    await synced(page);
    const l = await stored(page, 'dex.lines');
    check(l['248']?.caught && l['248'].caughtAs === 487 && l['248'].note === 'TEST phone note' && l['248'].target, 'Giratina: ' + JSON.stringify(l['248']));
    check(l['165']?.target && !l['165'].caught, 'Spinda: ' + JSON.stringify(l['165']));
    check(l['78']?.caught && l['78'].note === 'TEST old catch', 'Mew: ' + JSON.stringify(l['78']));
    await openDex(page);
    await until(async () => (await page.textContent('#dx-tally')).trim() === '2/3', 'tally 2/3, it is ' + await page.textContent('#dx-tally'));
    const s = await srv.lines();
    check(s['248']?.caught && s['248'].note === 'TEST phone note' && s['165']?.target, 'blackbird: ' + JSON.stringify(s));
  }, { needsServer: true });

  await run('26 Blackbird refuses: the mark stays on the phone, no false "Couldn\'t save", and goes up later', async (page, ctx, srv) => {
    await page.route('**/api/dex', (route) => route.fulfill({ status: 500, body: '{}' }));
    await open(page);
    await openDex(page);
    await openEntry(page, 487);
    await page.click('#b-target');
    await sleep(2500);
    check(!/Couldn't save/.test(await page.textContent('#toast')), 'said "Couldn\'t save" for a blackbird problem');
    check((await stored(page, 'dex.lines'))['248']?.target, 'the mark is not on the phone');
    check(await waiting(page) === 1, 'waiting: ' + await waiting(page));
    check(/waiting for blackbird|on this phone only/.test(await syncLine(page)), 'Setup says: ' + await page.textContent('#about-sync'));
    await page.unroute('**/api/dex');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await synced(page);
    check((await srv.lines())['248']?.target, 'not on blackbird after it answered');
  }, { needsServer: true, noWorker: true });


  // ---------------------------------------------------------------- HUNT: Emerald in one place (0.15.0)
  const huntReady = (page) => page.waitForFunction(() => window.SKHUNT && document.querySelector('#h-view'), null, { timeout: 20000 });
  const openHunt = async (page, v = 'tools') => { await page.click('.tabs [data-go="hunt"]'); await huntReady(page); await page.click(`#h-view [data-v="${v}"]`); if (v === 'tools') await page.waitForSelector('#h-title'); };
  const seedHunt = (page, h = HUNT_TEST) => page.evaluate((x) => { localStorage.setItem('sk.em.hunts', JSON.stringify({ [x.id]: x })); localStorage.setItem('sk.em.active', JSON.stringify(x.id)); }, h);
  const hunts = (page) => stored(page, 'em.hunts');
  const fillRow = (page, prefix, vals) => page.evaluate(([p, v]) => v.forEach((x, i) => { document.querySelector('#' + p + i).value = x; }), [prefix, vals]);
  // Stats for a spread, worked out in the page with the app's own maths (the same a Pokémon's summary screen shows).
  const statsFor = (page, base, ivs, level, nature) => page.evaluate(async ([b, iv, lv, n]) => {
    const R = await import('./em-rng.js');
    return R.STATS.map((s, i) => R.statFor(b, s, iv[i], lv, n));
  }, [base, ivs, level, nature]);
  const LUGIA = { HP: 106, Atk: 90, Def: 130, SpA: 90, SpD: 154, Spe: 110 };
  const huntsSynced = (page, ms = 20000) => page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem('sk.em.sync') || '{}'), o = JSON.parse(localStorage.getItem('sk.em.out') || '{}');
    return s.joined && !Object.keys(o).length;
  }, null, { timeout: ms }).catch(() => { throw new Error('the hunts did not finish syncing with blackbird'); });

  await run('27 HUNT: search a spread, pick its painting seed, and the hunt is saved with its painting timer', async (page) => {
    await open(page);
    await addProfile(page, TEST);
    await openHunt(page);
    check(/STEP 1 OF 7/.test(await page.textContent('#h-title')), 'a new hunt starts at step 1');
    check(await page.inputValue('#h-tid') === '12345', 'TID not filled in from the Emerald profile');
    await page.selectOption('#h-sp', '249');
    await page.selectOption('#h-nat', '5');
    await page.uncheck('#h-shiny');
    await fillRow(page, 'h-min', [27, 30, 31, 31, 26, 31]);
    await fillRow(page, 'h-max', [27, 30, 31, 31, 26, 31]);
    await page.click('#h-go');
    await page.waitForSelector('#h-results li[data-i]', { timeout: 60000 });
    const row = await page.textContent('#h-results li[data-i="0"]');
    check(/\(Bold\) 27\/30\/31\/31\/26\/31/.test(row) && /seed 2A91 → 72,393/.test(row), 'first result: ' + row);
    await page.click('#h-results li[data-i="0"]');
    await page.click('#h-results .seeds li[data-j="0"]');
    await page.waitForFunction(() => /STEP 2 OF 7/.test(document.querySelector('#h-title').textContent));
    check(/PRE 5\.000s \+ PAINTING 182\.665s \+ SWEET SCENT 41\.907s/.test(await page.textContent('#h-phase')), 'painting timer: ' + await page.textContent('#h-phase'));
    await page.reload({ waitUntil: 'load' });
    await openHunt(page);
    const h = Object.values(await hunts(page))[0];
    check(h && h.seed === 0x2A91 && h.advance === 72393 && h.step === 'painting' && h.pid === 'CF4A0B26', 'saved hunt: ' + JSON.stringify(h));
    check(/Seed 2A91 · advance 72,393/.test(await page.textContent('#h-head')), 'header: ' + await page.textContent('#h-head'));
  }, { desktop: true });

  await run('28 HUNT timer: pre-timer, painting and Sweet Scent phases run and stop', async (page) => {
    await open(page);
    await seedHunt(page, { ...HUNT_TEST, pre: 1500 });
    await page.reload({ waitUntil: 'load' });
    await openHunt(page);
    await page.click('#h-start');
    await page.waitForFunction(() => /^PRE · 1 OF 3/.test(document.querySelector('#h-phase').textContent));
    await page.waitForFunction(() => /^PAINTING · 2 OF 3/.test(document.querySelector('#h-phase').textContent), null, { timeout: 5000 });
    check((await page.textContent('#h-start')).trim() === 'STOP', 'button should say STOP while running');
    await page.click('#h-start');
    check(/STOPPED/.test(await page.textContent('#h-phase')), 'phase after stop: ' + await page.textContent('#h-phase'));
  }, { desktop: true });

  await run('29 HUNT check: a Sweet Scent result from the wrong seed fixes the painting calibration, the right one moves on', async (page) => {
    await open(page);
    await seedHunt(page);
    await page.reload({ waitUntil: 'load' });
    await openHunt(page);
    await page.click('#h-steps [data-step="check"]');
    // A Golbat from seed 2A8F (2 early), then one from 2A91, worked out with the app's maths.
    const find = (seed) => page.evaluate(async (sd) => {
      const R = await import('./em-rng.js'), D = await import('./em-data.js');
      const area = { slots: D.VR1F.map(([s, l]) => ({ species: s, level: l, gender: D.GENDER[s] })) };
      let f = R.jump(sd, 2400);
      for (let a = 2400; a < 3000; a++, f = R.next(f)) { const r = R.wildAt(f, area, 1); if (r.species === 42 && r.level === 40) return r; }
      return null;
    }, seed);
    const GOLBAT = { HP: 75, Atk: 80, Def: 70, SpA: 65, SpD: 75, Spe: 90 };
    const enter = async (r) => {
      await page.selectOption('#w-sp', '42'); await page.selectOption('#w-nat', String(r.nature)); await page.fill('#w-lv', '40');
      await fillRow(page, 'w-st', await statsFor(page, GOLBAT, r.ivs, 40, r.nature));
      await page.click('#w-go');
    };
    await enter(await find(0x2A8F));
    const li = page.locator('#w-results li[data-i]', { hasText: 'Seed 2A8F' }).first();
    await li.click();
    await page.waitForFunction(() => /STEP 2 OF 7/.test(document.querySelector('#h-title').textContent));
    let h = (await hunts(page))['test-lugia'];
    check(h.seedCal === 34 && /hit 2A8F/.test(h.log[0].note), 'after a 2-early seed: ' + JSON.stringify({ cal: h.seedCal, log: h.log[0] }));
    check(await page.inputValue('#h-cal') === '34', 'the painting calibration field shows ' + await page.inputValue('#h-cal'));
    await page.click('#h-next');
    await enter(await find(0x2A91));
    await page.locator('#w-results li[data-i]', { hasText: 'TARGET' }).first().click();
    await page.waitForFunction(() => /STEP 4 OF 7/.test(document.querySelector('#h-title').textContent));
    h = (await hunts(page))['test-lugia'];
    check(h.seedHit && h.seedCal === 34, 'after the right seed: ' + JSON.stringify(h));
  }, { desktop: true });

  await run('30 HUNT catch: a miss fixes the wait (73,045 with 3,000 → 2,348), the target marks it caught, Dex too', async (page) => {
    await open(page);
    await seedHunt(page, { ...HUNT_TEST, step: 'finish', seedHit: true, wait: 3000, record: 69393 });
    await page.reload({ waitUntil: 'load' });
    await openHunt(page);
    await dexReady(page);
    check(await page.inputValue('#h-wait') === '3000', 'wait field: ' + await page.inputValue('#h-wait'));
    check(/PRE 5\.000s \+ TARGET 50\.289s/.test(await page.textContent('#h-phase')), 'catch timer: ' + await page.textContent('#h-phase'));
    await page.selectOption('#c-nat', '7'); await page.fill('#c-lv', '70');
    await fillRow(page, 'c-st', [236, 147, 223, 145, 225, 158]); // Thomas's first Lugia from the Battle Record: 73,045
    await page.click('#c-go');
    const first = await page.textContent('#c-results li[data-i="0"]');
    check(/Advance 73,045/.test(first) && /\+652/.test(first), 'found: ' + first);
    await page.click('#c-results li[data-i="0"]');
    await page.waitForFunction(() => document.querySelector('#h-wait')?.value === '2348');
    let h = (await hunts(page))['test-lugia'];
    check(h.wait === 2348 && h.record === 70045 && !h.done, 'after the miss: ' + JSON.stringify({ wait: h.wait, record: h.record }));
    await page.selectOption('#c-nat', '5'); await page.fill('#c-lv', '70');
    await fillRow(page, 'c-st', await statsFor(page, LUGIA, [27, 30, 31, 31, 26, 31], 70, 5));
    await page.click('#c-go');
    await page.locator('#c-results li[data-i]', { hasText: '★ TARGET' }).first().click();
    await until(async () => (await hunts(page))['test-lugia'].done, 'the hunt marked caught');
    const lines = await stored(page, 'dex.lines');
    const lugia = Object.values(lines || {}).find((l) => l.caughtAs === 249);
    check(lugia && lugia.caught && lugia.game === 'em', 'Dex line: ' + JSON.stringify(lines));
    check(/CAUGHT/.test(await page.textContent('#h-head')), 'header: ' + await page.textContent('#h-head'));
  }, { desktop: true });

  await run('31 HUNT import: a #hunts= link in the Import box adds the hunts; twice adds nothing twice', async (page) => {
    await open(page);
    const link = '#hunts=' + b64e({ app: 'shinykitt-hunts', v: 1, hunts: { 'test-lugia': HUNT_TEST, 'test-hooh': { ...HUNT_TEST, id: 'test-hooh', name: 'TEST Ho-Oh', species: 250, advance: 259683, nature: 11, ivs: [26, 23, 28, 25, 27, 26], pid: '04CBC0A2', step: 'approach', position: 70045 } } });
    await pasteImport(page, link);
    let h = await hunts(page);
    check(h && h['test-lugia'] && h['test-hooh']?.position === 70045, 'after import: ' + JSON.stringify(Object.keys(h || {})));
    await pasteImport(page, link);
    check(Object.keys(await hunts(page)).length === 2, 'second import changed things');
    await openHunt(page);
    const names = await page.$$eval('#h-pick option', (os) => os.map((o) => o.textContent));
    check(names.some((n) => /TEST Ho-Oh · 2A91 \/ 259,683/.test(n)), 'picker: ' + names.join(' | '));
  }, { desktop: true });

  await run('32 HUNT on blackbird: a hunt reaches blackbird and another phone; a delete reaches both', async (page, ctx, srv, browser) => {
    await open(page);
    await seedHunt(page);
    await page.reload({ waitUntil: 'load' });
    await openHunt(page);
    await huntsSynced(page);
    check((await srv.hunts())['test-lugia']?.advance === 72393, 'not on blackbird');
    const txt = await (await fetch(srv.url + 'api/hunts/summary.txt')).text();
    check(/TEST Lugia: Bold 27\/30\/31\/31\/26\/31 seed 2A91 advance 72,393, at painting/.test(txt), 'summary: ' + txt);
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const b = await ctx2.newPage();
    await open(b);
    await openHunt(b);
    await huntsSynced(b);
    await until(async () => (await b.$$eval('#h-pick option', (os) => os.map((o) => o.textContent))).some((n) => /TEST Lugia/.test(n)), 'phone B lists the hunt');
    await b.selectOption('#h-pick', 'test-lugia');
    b.on('dialog', (d) => d.accept());
    await b.evaluate(() => { document.querySelector('#h-body').closest('section').querySelectorAll('details').forEach((d) => { d.open = true; }); });
    await b.click('#h-del');
    await huntsSynced(b);
    check((await srv.hunts())['test-lugia']?.gone === true, 'the delete did not reach blackbird');
    await page.reload({ waitUntil: 'load' });
    await until(async () => !(await hunts(page))['test-lugia'], 'phone A still has the hunt');
  }, { needsServer: true, desktop: true });

  await run('33 HUNT offline: a change saves on the phone, survives reopening, and goes up when the tunnel is back', async (page, ctx, srv) => {
    await open(page);
    await seedHunt(page);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 10000 });
    await openHunt(page);
    await huntsSynced(page);
    await ctx.setOffline(true);
    await page.reload({ waitUntil: 'load' });
    await openHunt(page);
    await page.fill('#h-cal', '-17'); await page.press('#h-cal', 'Tab');
    await page.reload({ waitUntil: 'load' });
    await openHunt(page);
    check(await page.inputValue('#h-cal') === '-17', 'offline change lost: ' + await page.inputValue('#h-cal'));
    check(/1 change saved on this phone, waiting for blackbird/.test(await page.textContent('#h-sync')), 'says: ' + await page.textContent('#h-sync'));
    check((await srv.hunts())['test-lugia'].seedCal === 0, 'reached blackbird while offline?');
    await ctx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await huntsSynced(page);
    check((await srv.hunts())['test-lugia'].seedCal === -17, 'not on blackbird after the tunnel came back');
  }, { needsServer: true, desktop: true });

  await run('34 HUNT slow and overlapping: a change made during a slow sync is kept; two copies changing two hunts keep both', async (page, ctx, srv) => {
    await page.route('**/api/hunts', async (route) => { await sleep(3000); await route.continue(); });
    await open(page);
    await page.evaluate((x) => { localStorage.setItem('sk.em.hunts', JSON.stringify({ [x.a.id]: x.a, [x.b.id]: x.b })); localStorage.setItem('sk.em.active', JSON.stringify(x.a.id)); },
      { a: HUNT_TEST, b: { ...HUNT_TEST, id: 'test-two', name: 'TEST Two' } });
    await page.reload({ waitUntil: 'load' });
    await openHunt(page);
    await sleep(600);                                   // the first sync is out now, held up for 3 s
    await page.fill('#h-cal', '50'); await page.press('#h-cal', 'Tab');
    await sleep(300);
    check((await hunts(page))['test-lugia'].seedCal === 50, 'the change did not save');
    const p2 = await ctx.newPage();
    await open(p2);
    await p2.evaluate(() => localStorage.setItem('sk.em.active', JSON.stringify('test-two')));
    await p2.reload({ waitUntil: 'load' });
    await openHunt(p2);
    await Promise.all([
      (async () => { await page.fill('#h-pre', '4000'); await page.press('#h-pre', 'Tab'); })(),
      (async () => { await p2.fill('#h-pre', '3000'); await p2.press('#h-pre', 'Tab'); })(),
    ]);
    await until(async () => { const h = await hunts(page); return h['test-lugia'].pre === 4000 && h['test-lugia'].seedCal === 50 && h['test-two'].pre === 3000; }, 'both copies\' changes on the phone');
    await huntsSynced(page, 40000);
    await until(async () => { const s = await srv.hunts(); return s['test-lugia']?.seedCal === 50 && s['test-lugia'].pre === 4000 && s['test-two']?.pre === 3000; }, 'all three changes on blackbird', 40000);
  }, { needsServer: true, noWorker: true, desktop: true });

  await run('35 HUNT backup: a full backup carries the hunts and the Emerald profile to another computer', async (page, ctx, srv, browser) => {
    await open(page);
    await addProfile(page, TEST);
    await seedHunt(page);
    await page.click('.tabs [data-go="setup"]');
    await page.evaluate(() => { document.querySelector('#p-backup').closest('details').open = true; });
    await page.click('#p-backup');
    const link = await page.evaluate(() => window.__copied);
    check(/#backup=/.test(link || ''), 'no backup link');
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx2.addInitScript(CAPTURE);
    const b = await ctx2.newPage();
    await open(b);
    await pasteImport(b, link);
    check((await hunts(b))?.['test-lugia']?.advance === 72393, 'hunt not restored');
    check((await stored(b, 'profiles'))?.[0]?.tid === 12345, 'profile not restored');
  }, { desktop: true });

  await run('36 HUNT progress: every target with its step and Bank check, Japanese natures, opens its tools; computer layout', async (page) => {
    await open(page);
    await page.evaluate((x) => localStorage.setItem('sk.em.hunts', JSON.stringify(x)), {
      'test-lugia': { ...HUNT_TEST, step: 'finish' },
      'test-deoxys': { ...HUNT_TEST, id: 'test-deoxys', name: 'TEST Deoxys', species: 386, level: 30 },
      'test-latias': { ...HUNT_TEST, id: 'test-latias', name: 'TEST Latias', species: 380, level: 50 },
      'test-groudon': { ...HUNT_TEST, id: 'test-groudon', name: 'TEST Groudon', species: 383, done: true },
    });
    await page.reload({ waitUntil: 'load' });
    await openHunt(page, 'progress');
    const row = (name) => page.textContent(`#h-list li[data-id="${name}"]`);
    check(/BANK ✓/.test(await row('test-lugia')) && /Step 7 of 7/.test(await row('test-lugia')), 'Lugia: ' + await row('test-lugia'));
    check(/NO BANK/.test(await row('test-deoxys')) && /Aurora Ticket/.test(await row('test-deoxys')), 'Deoxys: ' + await row('test-deoxys'));
    check(/BANK \?/.test(await row('test-latias')), 'Latias: ' + await row('test-latias'));
    check(/1 OF 4 CAUGHT/.test(await page.textContent('#h-main .target')), 'count: ' + await page.textContent('#h-main .target'));
    check(/ずぶとい/.test(await row('test-lugia')), 'natures not in Japanese: ' + await row('test-lugia'));
    await page.selectOption('#h-lang', 'en');
    check(/Bold/.test(await row('test-lugia')) && !/ずぶとい/.test(await row('test-lugia')), 'English natures: ' + await row('test-lugia'));
    await page.selectOption('#h-lang', 'ja');
    await page.click('#h-list li[data-id="test-lugia"]');
    await page.waitForFunction(() => /STEP 7 OF 7/.test(document.querySelector('#h-title')?.textContent || ''));
    // Side by side on a computer: the timer column and the "what did I hit" column.
    const cols = await page.evaluate(() => [...document.querySelectorAll('#h-body .cols > div')].map((d) => Math.round(d.getBoundingClientRect().left)));
    check(cols.length === 2 && cols[1] - cols[0] > 300, 'columns: ' + cols.join(','));
    // Space starts and stops the timer when you're not typing.
    await page.click('#h-title');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => /1 OF 2/.test(document.querySelector('#h-phase').textContent));
    await page.keyboard.press('Space');
    check(/STOPPED/.test(await page.textContent('#h-phase')), 'Space did not stop it: ' + await page.textContent('#h-phase'));
    const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(w <= 1, `page scrolls sideways by ${w}px`);
  }, { desktop: true });

  await run('37 HUNT two windows on one hunt: each shows the other\'s change, and a change in one never puts back the other\'s old numbers', async (page, ctx) => {
    await open(page);
    await seedHunt(page);
    await page.reload({ waitUntil: 'load' });
    await openHunt(page);
    const p2 = await ctx.newPage();
    await open(p2);
    await openHunt(p2);
    await p2.fill('#h-pre', '3000'); await p2.press('#h-pre', 'Tab');
    await until(async () => (await page.inputValue('#h-pre')) === '3000', 'window 1 shows window 2\'s pre-timer');
    await page.fill('#h-cal', '12'); await page.press('#h-cal', 'Tab');
    await until(async () => { const h = (await hunts(page))['test-lugia']; return h.seedCal === 12 && h.pre === 3000; }, 'both changes kept');
    // Even a window that hasn't redrawn yet only saves the box you changed.
    await p2.focus('#h-chk');                          // typing in a box holds the redraw until you leave it
    await p2.evaluate(() => { document.querySelector('#h-chk').value = '2400'; });
    await page.evaluate(() => { const h = JSON.parse(localStorage.getItem('sk.em.hunts')); h['test-lugia'].pre = 4100; localStorage.setItem('sk.em.hunts', JSON.stringify(h)); });
    await sleep(300);
    await p2.dispatchEvent('#h-chk', 'change');
    const h = (await hunts(page))['test-lugia'];
    check(h.checkAdv === 2400 && h.pre === 4100 && h.seedCal === 12, 'a stale window put old numbers back: ' + JSON.stringify({ pre: h.pre, cal: h.seedCal, chk: h.checkAdv }));
  }, { desktop: true });

  for (const r of results) console.log(r.join('  '));
  const failed = results.filter((r) => r[0] !== 'PASS').length;
  console.log(`${results.length - failed}/${results.length} workflows passed on ${env}`);
  process.exit(failed ? 1 : 0);
})();
