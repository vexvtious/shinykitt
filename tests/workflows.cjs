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
    stop: () => { proc.kill(); fs.rmSync(data, { recursive: true, force: true }); },
  };
}

async function run(name, fn, opts = {}) {
  const srv = SITE ? await startServer() : null;
  if (srv) base = srv.url;
  const browser = await webkit.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], ...(opts.noWorker ? { serviceWorkers: 'block' } : {}) });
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

  for (const r of results) console.log(r.join('  '));
  const failed = results.filter((r) => r[0] !== 'PASS').length;
  console.log(`${results.length - failed}/${results.length} workflows passed on ${env}`);
  process.exit(failed ? 1 : 0);
})();
