// End-to-end workflow tests (tests/WORKFLOWS.md), in WebKit at iPhone size, against one copy of Shinykitt.
// NODE_PATH=<folder with playwright> node tests/workflows.cjs http://127.0.0.1:<port>/ staging|prod
const fs = require('fs');
const path = require('path');
const { webkit, devices } = require('playwright');
const base = process.argv[2] || 'http://127.0.0.1:8807/';
const env = process.argv[3] || 'staging';
const version = fs.readFileSync(path.join(__dirname, '..', 'VERSION'), 'utf8').trim();
const results = [];
const check = (c, m) => { if (!c) throw new Error(m); };
const b64e = (o) => Buffer.from(JSON.stringify(o), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const TEST = { name: 'TEST Emerald', game: 'emerald', tid: 12345, sid: 54321 };
// Catch what the app copies, so the tests can read the link it made.
const CAPTURE = () => {
  window.__copied = null;
  try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied = t; } }, configurable: true }); } catch {}
};

async function run(name, fn) {
  const browser = await webkit.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  await ctx.addInitScript(CAPTURE);
  const page = await ctx.newPage();
  try {
    await fn(page, ctx);
    results.push(['PASS', name]);
  } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); }
  await browser.close();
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
    const want = `SHINYKITT ${version}` + (env === 'staging' ? ' · STAGING' : '');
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

  for (const r of results) console.log(r.join('  '));
  const failed = results.filter((r) => r[0] !== 'PASS').length;
  console.log(`${results.length - failed}/${results.length} workflows passed on ${env}`);
  process.exit(failed ? 1 : 0);
})();
