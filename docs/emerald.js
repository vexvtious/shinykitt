// Shinykitt HUNT tab: a whole Emerald static hunt in one place, in the order retailrng.com's "perfect static" guide
// does it (Thomas's method): target search, painting seed, Sweet Scent check, Battle Record, finding your place,
// the approach, and the last Battle Record manip with calibration from what you hit.
// It stands in for Ten Lines (Searcher, Initial Seed, Calibration, IV calculator), Eon Timer (Gen 3 tab) and the
// PokeTargets sheet. The maths is docs/em-rng.js, the saving docs/em-store.js (+ docs/em-sync.js for blackbird).
import { NATURES, STATS, staticAt, jump, isShiny, hiddenPower, framesToMs, msToFrames, fmtWait, ivRanges, findStaticHit, findWildHit, comboCount } from './em-rng.js';
import { NAMES, BASE, GENDER, STATICS, VR1F, NATURES_JA, BANK_JPN, BANK_OK } from './em-data.js';
import { BANK_CLOSE } from './dex-data.js';
import { STEPS, readHunts, saveHunt as storeSave, addLog as storeLog, deleteHunt as storeDelete, newId, mergeHunts } from './em-store.js';
import { startSync, syncText } from './em-sync.js';
import { makeTimer } from './phase-timer.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex4 = (n) => (n >>> 0).toString(16).toUpperCase().padStart(4, '0');
const hex8 = (n) => (n >>> 0).toString(16).toUpperCase().padStart(8, '0');
const num = (v) => Number(v).toLocaleString('en-US');
const int = (el, d) => { const v = parseInt(el?.value, 10); return Number.isFinite(v) ? v : d; };
const baseOf = (sp) => { const b = BASE[sp] || [50, 50, 50, 50, 50, 50]; return { HP: b[0], Atk: b[1], Def: b[2], SpA: b[3], SpD: b[4], Spe: b[5] }; };
const STEP_NAME = { target: 'PICK A TARGET', painting: 'HIT THE PAINTING SEED', check: 'CHECK THE SEED', record: 'MAKE A BATTLE RECORD', position: 'FIND YOUR PLACE', approach: 'GET CLOSE', finish: 'CATCH IT' };
const STEP_SHORT = ['TGT', 'PAINT', 'CHECK', 'REC', 'PLACE', 'NEAR', 'CATCH'];
const VR_SPECIES = [...new Set(VR1F.map(([s]) => s))];

// Nature names as the cartridge shows them: Japanese (kana and romaji) or English. Thomas's copy is Japanese.
let lang = local0('lang', 'ja');
function local0(k, d) { try { const v = localStorage.getItem('sk.em.' + k); return v ? JSON.parse(v) : d; } catch { return d; } }
const natName = (n) => (n == null ? '' : lang === 'ja' ? `${NATURES_JA[n][0]} ${NATURES_JA[n][1]} · ${NATURES[n]}` : NATURES[n]);
const natShort = (n) => (n == null ? '' : lang === 'ja' ? `${NATURES_JA[n][0]} (${NATURES[n]})` : NATURES[n]);
const bankOf = (h) => BANK_JPN[h.species] || BANK_OK;

function toast(msg) {
  const t = $('#toast'); if (!t) return; t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2400);
}
const local = {
  get(k, d) { try { const v = localStorage.getItem('sk.em.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('sk.em.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};
// The Emerald profile's IDs (Setup) fill in a new hunt's TID/SID.
function emeraldIds() {
  try {
    const ps = JSON.parse(localStorage.getItem('sk.profiles') || '[]');
    const a = JSON.parse(localStorage.getItem('sk.active') || 'null');
    const p = ps.find((x) => x.id === a && x.game === 'emerald') || ps.find((x) => x.game === 'emerald');
    return p ? { tid: p.tid, sid: p.sid, console: p.console === 'gba' ? 'gba' : 'ndsslot2' } : null;
  } catch { return null; }
}

// ------------------------------------------------------------ the search worker
let worker = null, wid = 1; const waiting = new Map();
function search(fn, input) {
  if (!worker) {
    worker = new Worker('em-worker.js', { type: 'module' });
    worker.onmessage = (e) => { const p = waiting.get(e.data.id); if (p) { waiting.delete(e.data.id); p(e.data.out); } };
    worker.onerror = () => { for (const p of waiting.values()) p({ ok: false, error: 'The search stopped. Reload the app and try again.' }); waiting.clear(); worker = null; };
  }
  return new Promise((res) => { const id = wid++; waiting.set(id, res); worker.postMessage({ id, fn, input }); });
}

// ------------------------------------------------------------ state
// Our own saves announce themselves too; only changes from elsewhere (blackbird, another open copy) redraw the screen.
let ownWrite = 0;
const saveHunt = (id, patch) => { ownWrite = Date.now(); return storeSave(id, patch); };
const addLog = (id, e) => { ownWrite = Date.now(); return storeLog(id, e); };
const deleteHunt = (id) => { ownWrite = Date.now(); return storeDelete(id); };
let current = local.get('active', null);
const hunt = () => (current ? readHunts()[current] || null : null);
function pickHunt(id) { current = id; local.set('active', id); }
let timer = null, startFn = null;
function stopTimer() { if (timer?.running()) timer.stop(); startFn = null; }

// ------------------------------------------------------------ small pieces of screen
const natureSel = (id, v, any = true) => `<select id="${id}">${any ? '<option value="">Any</option>' : ''}${NATURES.map((n, i) => `<option value="${i}"${v === i ? ' selected' : ''}>${esc(natName(i))}</option>`).join('')}</select>`;
function statRow(prefix, label, vals = []) {
  return `<div class="hit-ivs"><span></span>${STATS.map((s) => `<span>${s}</span>`).join('')}<span>${label}</span>${STATS.map((s, i) => `<input id="${prefix}${i}" inputmode="numeric" aria-label="${s} ${label.toLowerCase()}" value="${vals[i] ?? ''}">`).join('')}</div>`;
}
const readRow = (prefix) => STATS.map((_, i) => parseInt($('#' + prefix + i)?.value, 10));
function clockHtml() {
  return `<div class="clock" aria-live="off"><div class="phase" id="h-phase">READY</div><div class="digits" id="h-digits">0:00.000</div>
    <div class="beeps" id="h-beeps" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div></div>
    <button class="btn start" id="h-start" type="button">START</button>`;
}
function wireClock(phases, labels, onDone) {
  timer = makeTimer({ phase: $('#h-phase'), digits: $('#h-digits'), beeps: $$('#h-beeps i'), button: $('#h-start'), lcd: $('#lcd') });
  const ph = () => phases().map((x) => Math.max(0, x));
  timer.idle(ph(), labels);
  startFn = (ts) => timer.toggle(ts, ph(), labels, onDone);
  $('#h-start').onclick = (e) => startFn(e.timeStamp);
  return () => timer.idle(ph(), labels);
}
function spreadText(h) {
  if (!h || h.nature == null || !h.ivs) return '';
  const hp = hiddenPower(h.ivs);
  return `${natShort(h.nature)} · ${h.ivs.join('/')} · HP ${hp.type} ${hp.power}${h.shiny ? ' · ★ shiny' : ''}`;
}
function logHtml(h) {
  if (!h?.log?.length) return '';
  return `<details class="more"><summary>Attempts (${h.log.length})</summary><ol class="results">${h.log.slice(0, 15).map((e) => `<li class="static"><span class="sub">${esc(new Date(e.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))} · ${esc(STEP_NAME[e.step] || '').toLowerCase()}${e.note ? ' · ' + esc(e.note) : ''}</span></li>`).join('')}</ol></details>`;
}
function save(patch, quiet = false) {
  const h = hunt(); if (!h) return null;
  const r = saveHunt(h.id, patch);
  if (!r && !quiet) toast("This phone didn't save that. Free some space and try again.");
  return r;
}
// Each box saves only its own value, merged into the newest stored hunt, so a second window showing older numbers
// can't put them back when you change something there.
function fieldSaver(map, after) {
  for (const [id, [key, d, extra]] of Object.entries(map)) {
    const el = $(id); if (!el) continue;
    el.addEventListener('change', () => {
      const v = el.tagName === 'SELECT' ? el.value : int(el, d);
      save({ [key]: v, ...(extra ? extra(v) : {}) });
      after?.();
    });
  }
}
function goStep(step) { stopTimer(); if (hunt()) save({ step }); render(); $('#lcd').scrollTop = 0; }

// ------------------------------------------------------------ the screen: PROGRESS (your targets) and TOOLS (the steps)
let view = local0('view', 'progress');
export function render() {
  const root = $('#screen-hunt'); if (!root) return;
  stopTimer();
  if (current && !readHunts()[current]) pickHunt(null);
  root.innerHTML = `<div class="seg" id="h-view"><button type="button" data-v="progress" aria-pressed="${view === 'progress'}">PROGRESS</button><button type="button" data-v="tools" aria-pressed="${view === 'tools'}">TOOLS</button></div><div id="h-main"></div>
    <p class="hint" id="h-sync">${esc(syncText())}</p>`;
  $$('#h-view button').forEach((b) => b.onclick = () => { view = b.dataset.v; local.set('view', view); render(); $('#lcd').scrollTop = 0; });
  (view === 'progress' ? renderProgress : renderTools)($('#h-main'));
}
function openTools(id) { pickHunt(id); view = 'tools'; local.set('view', view); render(); $('#lcd').scrollTop = 0; }

function renderProgress(main) {
  const all = Object.values(readHunts()).sort((a, b) => (a.done - b.done) || (a.name < b.name ? -1 : 1));
  const caught = all.filter((h) => h.done).length;
  const days = Math.max(0, Math.ceil((BANK_CLOSE - Date.now()) / 86400000));
  const badge = (ok) => (ok === true ? '<span class="tag">BANK ✓</span>' : ok === false ? '<span class="tag bad">NO BANK</span>' : '<span class="tag warn">BANK ?</span>');
  main.innerHTML = `
    <div class="target"><b>EMERALD · ${caught} OF ${all.length} CAUGHT</b>Bank closes in ${days} day${days === 1 ? '' : 's'}. Every catch still goes Emerald → Pal Park (a Japanese Gen 4 game) → Poké Transfer → Poké Transporter → Bank before then.</div>
    <div class="row wrap"><label class="field">Natures in<select id="h-lang"><option value="ja">日本語 (your copy)</option><option value="en">English</option></select></label>
      <button class="btn primary" id="h-new" type="button">+ NEW HUNT</button></div>
    <ol class="results hunts" id="h-list">${all.length ? all.map((h) => {
      const [ok, why] = bankOf(h), si = STEPS.indexOf(h.step);
      return `<li data-id="${esc(h.id)}" class="${h.done ? 'done' : ''}"><span class="big">${h.done ? '✓ ' : h.shiny ? '★ ' : ''}${esc(h.name)}</span>${badge(ok)}
        <span class="sub">${esc(spreadText(h)) || 'No target yet'}${h.seed != null ? ` · seed ${hex4(h.seed)} → ${num(h.advance)}` : ''}</span>
        <span class="sub">${h.done ? 'Caught' : `Step ${si + 1} of 7: ${STEP_NAME[h.step].toLowerCase()}`}${h.note ? ' · ' + esc(h.note) : ''}</span>
        <span class="sub why">${ok === true ? 'Passes to Bank' : ok === false ? "Won't pass to Bank" : 'Bank: not sure'}: ${esc(why)}</span></li>`;
    }).join('') : '<li class="static"><span class="sub">No hunts yet. Start one with + NEW HUNT, or paste your targets link into Import on Setup.</span></li>'}</ol>
    <p class="hint">Aim for Static 1. If a catch only matches Static 4 (the game skipped a step), it's a real catch, but its PID and IV pattern is the rarer one for a legend, so check it in PKHeX before you count on it passing.</p>`;
  $('#h-lang').value = lang;
  $('#h-lang').onchange = (e) => { lang = e.target.value; local.set('lang', lang); render(); };
  $('#h-new').onclick = () => openTools(null);
  $$('#h-list li[data-id]').forEach((li) => li.onclick = () => openTools(li.dataset.id));
}

function renderTools(main) {
  const all = Object.values(readHunts()).sort((a, b) => (a.done - b.done) || (b.updated < a.updated ? -1 : 1));
  const h = hunt();
  const step = h ? h.step : 'target';
  const si = STEPS.indexOf(step);
  const [ok, why] = h ? bankOf(h) : [true, ''];
  main.innerHTML = `
    <div class="row"><label class="field grow">Hunt<select id="h-pick"><option value="">New hunt…</option>${all.map((x) => `<option value="${esc(x.id)}"${x.id === current ? ' selected' : ''}>${x.done ? '✓ ' : x.shiny ? '★ ' : ''}${esc(x.name)}${x.seed != null ? ' · ' + hex4(x.seed) + ' / ' + num(x.advance) : ''}</option>`).join('')}</select></label></div>
    ${h ? `<div class="target" id="h-head"><b>EMERALD · ${esc(h.name.toUpperCase())}${h.done ? ' · CAUGHT' : ''}</b>${esc(spreadText(h))}${h.seed != null ? `<br>Seed ${hex4(h.seed)} · advance ${num(h.advance)} · painting ${fmtWait(framesToMs(h.console, h.seed))} after boot · then ${fmtWait(framesToMs(h.console, h.advance))} of advances` : ''}${ok !== true ? `<br><b>${ok === false ? "WON'T PASS TO BANK" : 'BANK: NOT SURE'}</b>${esc(why)}` : ''}</div>` : ''}
    <div class="steps" id="h-steps" role="tablist" aria-label="Hunt steps">${STEPS.map((x, i) => `<button type="button" data-step="${x}" aria-current="${x === step ? 'step' : 'false'}" ${!h && i ? 'disabled' : ''}><span>${i + 1}</span>${STEP_SHORT[i]}</button>`).join('')}</div>
    <h2 id="h-title">STEP ${si + 1} OF 7 · ${STEP_NAME[step]}</h2>
    <div id="h-body"></div>
    ${h ? logHtml(h) : ''}
    ${h ? `<details class="more"><summary>This hunt</summary>
      <label class="field">Name<input id="h-name" value="${esc(h.name)}"></label>
      <label class="field">Notes<input id="h-note" value="${esc(h.note)}"></label>
      <div class="row"><button class="btn" id="h-done" type="button">${h.done ? 'Not caught yet' : 'Mark caught'}</button><button class="btn" id="h-del" type="button">Delete hunt</button></div>
    </details>` : ''}`;
  $('#h-pick').onchange = (e) => { pickHunt(e.target.value || null); render(); };
  $$('#h-steps [data-step]').forEach((b) => b.onclick = () => goStep(b.dataset.step));
  if (h) {
    $('#h-name').onchange = (e) => { save({ name: e.target.value }); render(); };
    $('#h-note').onchange = (e) => save({ note: e.target.value });
    $('#h-done').onclick = () => { save({ done: !h.done }); render(); };
    $('#h-del').onclick = () => { if (confirm(`Delete the ${h.name} hunt? This removes it here and on blackbird.`)) { deleteHunt(h.id); pickHunt(null); render(); } };
  }
  ({ target: stepTarget, painting: stepPainting, check: stepCheck, record: stepRecord, position: stepPosition, approach: stepApproach, finish: stepFinish })[step]($('#h-body'), h);
}

// ------------------------------------------------------------ 1. target (Ten Lines Searcher + Initial Seed)
function stepTarget(body, h) {
  const ids = emeraldIds();
  const f = local.get('form', {});
  const sp = f.species ?? h?.species ?? 249;
  body.innerHTML = `
    <p class="hint">Pick the Pokémon and the spread you want. Shinykitt finds every spread that fits, then the painting seeds that reach it, quickest first.</p>
    <label class="field">Pokémon<select id="h-sp">${STATICS.map(([s, lv, kind]) => `<option value="${s}"${s === sp ? ' selected' : ''}>${esc(NAMES[s])} · Lv ${lv} · ${kind}</option>`).join('')}</select></label>
    <div class="seg" id="h-method"><button type="button" data-m="1" aria-pressed="${(f.method ?? h?.method ?? 1) === 1}">STATIC 1</button><button type="button" data-m="4" aria-pressed="${(f.method ?? h?.method) === 4}">STATIC 4</button></div>
    <div class="row wrap"><label class="field">Nature${natureSel('h-nat', f.nature ?? null)}</label>
      <label class="check grow"><input type="checkbox" id="h-shiny"${f.shiny ?? true ? ' checked' : ''}> Shiny only</label></div>
    <div class="row wrap"><label class="field">TID<input id="h-tid" inputmode="numeric" value="${f.tid ?? h?.tid ?? ids?.tid ?? ''}"></label><label class="field">SID<input id="h-sid" inputmode="numeric" value="${f.sid ?? h?.sid ?? ids?.sid ?? ''}"></label></div>
    ${statRow('h-min', 'MIN', f.ivMin || [0, 0, 0, 0, 0, 0])}${statRow('h-max', 'MAX', f.ivMax || [31, 31, 31, 31, 31, 31])}
    <details class="more"><summary>Painting and wait limits</summary>
      <div class="row wrap"><label class="field">Earliest painting (s)<input id="h-pmin" inputmode="numeric" value="${f.pmin ?? 20}"></label>
        <label class="field">Fewest advances<input id="h-amin" inputmode="numeric" value="${f.amin ?? 15000}"></label>
        <label class="field">Most advances<input id="h-amax" inputmode="numeric" value="${f.amax ?? 600000}"></label></div>
      <p class="hint">The painting seed is the number of frames since you turned the game on, so a seed needs time to load your save and reach the painting. The fewest advances leave time to check the seed, make a Battle Record and find your place before the target.</p>
    </details>
    <button class="btn wide primary" id="h-go" type="button">SEARCH</button>
    <p class="hint" id="h-status"></p>
    <ol class="results" id="h-results"></ol>
    <details class="more"><summary>I already have a seed and advance</summary>
      <p class="hint">From your sheet or Ten Lines. Shinykitt works out the spread and checks it.</p>
      <div class="row wrap"><label class="field">Seed (hex)<input id="h-kseed" autocapitalize="characters" placeholder="2A91"></label><label class="field">Advance<input id="h-kadv" inputmode="numeric" placeholder="72393"></label></div>
      <button class="btn wide" id="h-known" type="button">Use this seed and advance</button>
    </details>`;
  let method = f.method ?? h?.method ?? 1;
  $$('#h-method button').forEach((b) => b.onclick = () => { method = +b.dataset.m; $$('#h-method button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
  const lim = () => ({ minAdv: int($('#h-amin'), 15000), maxAdv: Math.min(3000000, int($('#h-amax'), 600000)), minSeed: Math.round(int($('#h-pmin'), 20) * 59.7), maxSeed: 0xffff, console: h?.console || ids?.console || 'ndsslot2' });
  const form = () => {
    const ivMin = readRow('h-min').map((v) => (Number.isFinite(v) ? Math.max(0, Math.min(31, v)) : 0));
    const ivMax = readRow('h-max').map((v, i) => (Number.isFinite(v) ? Math.max(ivMin[i], Math.min(31, v)) : 31));
    const nat = $('#h-nat').value;
    const v = { species: +$('#h-sp').value, method, nature: nat === '' ? null : +nat, shiny: $('#h-shiny').checked, tid: int($('#h-tid'), 0), sid: int($('#h-sid'), 0), ivMin, ivMax, pmin: int($('#h-pmin'), 20), amin: int($('#h-amin'), 15000), amax: int($('#h-amax'), 600000) };
    local.set('form', v);
    return v;
  };
  $('#h-go').onclick = async () => {
    const v = form();
    if (v.shiny && !$('#h-tid').value) { toast('Enter your TID and SID for shiny targets'); return; }
    if (comboCount(v.ivMin, v.ivMax) > 4e6) { toast('Narrow the IVs a little first'); return; }
    const status = $('#h-status'), list = $('#h-results');
    list.innerHTML = ''; $('#h-go').disabled = true; status.textContent = 'Searching… (a wide search can take a minute)';
    const out = await search('spreads', { ivMin: v.ivMin, ivMax: v.ivMax, natures: v.nature === null ? null : [v.nature], shiny: v.shiny, tid: v.tid, sid: v.sid, method: v.method, limit: 3000, lim: lim() });
    $('#h-go').disabled = false;
    if (!out.ok) { status.textContent = out.error; return; }
    const rows = out.rows.filter((r) => r.seeds.length);
    status.textContent = out.count
      ? `${num(out.count)}${out.capped ? '+' : ''} spread${out.count === 1 ? '' : 's'} fit; ${rows.length ? `${rows.length} can be reached from a painting within your limits (${(out.ms / 1000).toFixed(1)} s). Quickest first. Tap one for its seeds.` : 'none can be reached from a painting within your limits. Raise the most advances or loosen the IVs.'}`
      : 'No spread fits. Loosen the IVs or try another nature.';
    list.innerHTML = rows.slice(0, 60).map((r, i) => {
      const b = r.seeds[0], hp = hiddenPower(r.ivs);
      return `<li data-i="${i}"><span class="big">${esc(natShort(r.nature))} ${r.ivs.join('/')}</span><span class="tag ${r.shiny ? 'shiny' : ''}">${r.shiny ? '★ SHINY' : hex8(r.pid)}</span>
        <span class="sub">HP ${hp.type} ${hp.power} · quickest: seed ${hex4(b.seed)} → ${num(b.advance)} (${fmtWait(b.paintMs)} + ${fmtWait(b.advMs)})</span></li>`;
    }).join('');
    list.querySelectorAll('li[data-i]').forEach((li) => li.onclick = () => showSeeds(li, rows[+li.dataset.i], v));
  };
  function showSeeds(li, r, v) {
    $$('#h-results .seeds').forEach((x) => x.remove());
    const box = document.createElement('li'); box.className = 'seeds static';
    box.innerHTML = `<ol class="results">${r.seeds.map((s, j) => `<li data-j="${j}"><span class="big">Seed ${hex4(s.seed)} → ${num(s.advance)}</span><span class="tag">USE</span><span class="sub">painting ${fmtWait(s.paintMs)} after boot, then ${fmtWait(s.advMs)} of advances</span></li>`).join('')}</ol>`;
    li.after(box);
    box.querySelectorAll('[data-j]').forEach((x) => x.onclick = (e) => { e.stopPropagation(); useTarget(v, r, r.seeds[+x.dataset.j]); });
  }
  $('#h-known').onclick = () => {
    const seed = parseInt($('#h-kseed').value, 16), adv = int($('#h-kadv'), NaN);
    if (!(seed >= 0 && seed <= 0xffff) || !(adv >= 0)) { toast('Enter a 4-digit hex seed and an advance'); return; }
    const v = form(), st = jump(seed, adv), r = staticAt(st, v.method);
    useTarget(v, { ...r, state: st, shiny: isShiny(r.pid, v.tid, v.sid) }, { seed, advance: adv });
  };
}
function useTarget(v, r, s) {
  const lv = (STATICS.find(([x]) => x === v.species) || [])[1] || 50;
  const base = hunt() && !hunt().seed && hunt().species === v.species ? hunt() : null;
  const id = base ? base.id : newId(NAMES[v.species]);
  const ids = emeraldIds();
  const rec = saveHunt(id, {
    name: base?.name || NAMES[v.species], species: v.species, level: lv, method: v.method, nature: r.nature, ivs: r.ivs, pid: hex8(r.pid), state: hex8(r.state),
    shiny: !!r.shiny, tid: v.tid, sid: v.sid, seed: s.seed, advance: s.advance, step: 'painting', console: base?.console || ids?.console || 'ndsslot2',
    seedHit: false, position: null, record: null, wait: null,
  });
  if (!rec) { toast("This phone didn't save that. Free some space and try again."); return; }
  addLog(id, { step: 'target', note: `Target: seed ${hex4(s.seed)} advance ${num(s.advance)} · ${NATURES[r.nature]} ${r.ivs.join('/')}${r.shiny ? ' · shiny' : ''}` });
  pickHunt(id); toast(`${NAMES[v.species]} hunt saved. Next: the painting.`); render(); $('#lcd').scrollTop = 0;
}

// ------------------------------------------------------------ 2. painting (Eon Timer: pre-timer, Seed (Hex), Advances)
function stepPainting(body, h) {
  body.innerHTML = `
    <p class="instructions">1. With a free party slot, save in front of a painting in the Lilycove Museum.<br>
      2. Press START. On the last beep of PRE, turn the game on (or soft reset) and get through the intro.<br>
      3. On the 6th beep of PAINTING, press A to view the painting. That sets seed <b>${hex4(h.seed)}</b>.<br>
      4. SWEET SCENT starts at once: close the painting, Fly to Victory Road, take one step off the door and hover over Sweet Scent. Use it on the 6th beep, then catch what appears and go to step 3.</p>
    ${clockHtml()}
    <div class="timer-fields">
      <label class="field">Pre-timer (ms)<input id="h-pre" inputmode="numeric" value="${h.pre}"></label>
      <label class="field">Painting calibration (ms)<input id="h-cal" inputmode="numeric" value="${h.seedCal}"></label>
      <label class="field">Sweet Scent wait (advances)<input id="h-chk" inputmode="numeric" value="${h.checkAdv}"></label>
      <label class="field">Console<select id="h-con"><option value="ndsslot2">DS Lite (GBA slot)</option><option value="gba">GBA / SP</option></select></label>
    </div>
    <p class="hint">Painting seed ${hex4(h.seed)} is frame ${num(h.seed)} after boot. Step 3 changes the calibration for you; leave the Sweet Scent wait as it is.</p>
    <button class="btn wide" id="h-next" type="button">I caught something · CHECK THE SEED ›</button>`;
  $('#h-con').value = h.console;
  const refresh = wireClock(() => { const x = hunt(); return [x.pre, framesToMs(x.console, x.seed) + x.seedCal, framesToMs(x.console, x.checkAdv)]; }, ['PRE', 'PAINTING', 'SWEET SCENT']);
  fieldSaver({ '#h-pre': ['pre', 5000], '#h-cal': ['seedCal', 0], '#h-chk': ['checkAdv', 2500], '#h-con': ['console', 'ndsslot2'] }, refresh);
  $('#h-next').onclick = () => goStep('check');
}

// ------------------------------------------------------------ the Sweet Scent finder (Ten Lines Calibration + IV calculator)
function wildFinderHtml(f = {}) {
  return `<div class="row wrap"><label class="field">Pokémon<select id="w-sp">${VR_SPECIES.map((s) => `<option value="${s}"${f.species === s ? ' selected' : ''}>${esc(NAMES[s])}</option>`).join('')}</select></label>
      <label class="field">Nature${natureSel('w-nat', f.nature ?? null, false)}</label></div>
    <div class="row wrap"><label class="field">Level now<input id="w-lv" inputmode="numeric" value="${f.level ?? ''}" placeholder="blank = as caught"></label>
      <label class="field">Gender<select id="w-g"><option value="">Either</option><option value="0">♂</option><option value="1">♀</option></select></label></div>
    ${statRow('w-st', 'STATS', f.stats || [])}
    <button class="btn wide primary" id="w-go" type="button">FIND IT</button>
    <ol class="results" id="w-results"></ol>`;
}
function readWild() {
  const species = +$('#w-sp').value, nature = +$('#w-nat').value, stats = readRow('w-st');
  const typed = int($('#w-lv'), null), g = $('#w-g').value;
  local.set('wild', { species, nature, level: typed ?? '', stats });
  if (stats.some((v) => !Number.isFinite(v))) { toast('Enter all six stats'); return null; }
  // With no level typed, try each level it appears at here. A Rare Candy raises the level after the catch,
  // so with a level typed, any slot at or below it counts.
  const slotLevels = [...new Set(VR1F.filter(([s]) => s === species).map(([, l]) => l))];
  const tries = (typed ? slotLevels.filter((l) => l <= typed) : slotLevels)
    .map((lv) => ({ lv, ranges: ivRanges(baseOf(species), typed || lv, nature, stats) })).filter((t) => t.ranges);
  if (!tries.length) { toast("Those stats don't fit that Pokémon, nature and level. Check them, and the level."); return null; }
  const area = { slots: VR1F.map(([s, l]) => ({ species: s, level: l, gender: GENDER[s] })) };
  return { species, nature, tries, area, gender: g === '' ? null : +g };
}
function wildRows(w, q) {
  const out = [];
  for (const t of w.tries) out.push(...findWildHit({ ...q, area: w.area, species: w.species, level: t.lv, nature: w.nature, ranges: t.ranges, gender: w.gender }));
  return out;
}

// ------------------------------------------------------------ 3. check the seed
function stepCheck(body, h) {
  body.innerHTML = `
    <p class="hint">Enter what Sweet Scent found on Victory Road 1F: the Pokémon, its nature and its stats. Shinykitt looks ${h.seedHit ? 'on' : 'around'} seed ${hex4(h.seed)} for it. If more than one seed fits, give it a Rare Candy and enter its new level and stats.</p>
    ${wildFinderHtml(local.get('wild', {}))}
    <details class="more"><summary>Search range</summary><div class="row wrap">
      <label class="field">Seeds either side<input id="w-spread" inputmode="numeric" value="64"></label>
      <label class="field">Up to advance<input id="w-to" inputmode="numeric" value="${Math.max(4000, h.checkAdv + 1500)}"></label></div></details>
    ${h.seedHit ? `<p class="hint"><b>Seed ${hex4(h.seed)} is hit.</b> Go straight to the Battle Tower.</p>` : ''}
    <button class="btn wide" id="h-next" type="button">${h.seedHit ? 'MAKE THE BATTLE RECORD ›' : 'Back to the painting timer'}</button>`;
  $('#h-next').onclick = () => goStep(h.seedHit ? 'record' : 'painting');
  $('#w-go').onclick = () => {
    const w = readWild(); if (!w) return;
    const rows = wildRows(w, { seed: h.seed, spread: Math.min(512, int($('#w-spread'), 64)), from: 0, to: Math.min(200000, int($('#w-to'), 4000)) });
    rows.sort((a, b) => Math.abs(a.seed - h.seed) - Math.abs(b.seed - h.seed) || a.advance - b.advance);
    const seeds = [...new Set(rows.map((r) => r.seed))];
    const list = $('#w-results');
    list.innerHTML = rows.length ? (seeds.length > 1 ? `<li class="static"><span class="sub">${seeds.length} seeds fit. A Rare Candy and its new stats narrow it down; or tap the one you think it is.</span></li>` : '')
      + rows.slice(0, 30).map((r, i) => `<li data-i="${i}"><span class="big">Seed ${hex4(r.seed)} · ${num(r.advance)}</span><span class="tag ${r.seed === h.seed ? 'shiny' : ''}">${r.seed === h.seed ? 'TARGET' : (r.seed > h.seed ? '+' : '') + (r.seed - h.seed)}</span><span class="sub">Wild ${r.method} · Lv ${r.level} · ${esc(natShort(r.nature))} · IVs ${r.ivs.join('/')} · tap if this is it</span></li>`).join('')
      : '<li class="static"><span class="sub">No match. Check the stats and nature, or widen the seeds either side.</span></li>';
    list.querySelectorAll('[data-i]').forEach((li) => li.onclick = () => {
      const r = rows[+li.dataset.i];
      if (r.seed === h.seed) {
        save({ seedHit: true }); addLog(h.id, { step: 'check', aim: h.seed, hit: r.seed, note: `Seed ${hex4(r.seed)} hit (Sweet Scent at ${num(r.advance)})` });
        toast(`Seed ${hex4(h.seed)} hit! Straight to the Battle Tower.`); goStep('record');
      } else {
        const adj = framesToMs(h.console, h.seed - r.seed);
        const cal = hunt().seedCal + adj;
        save({ seedCal: cal }); addLog(h.id, { step: 'check', aim: h.seed, hit: r.seed, note: `Aimed ${hex4(h.seed)}, hit ${hex4(r.seed)} (${r.seed > h.seed ? '+' : ''}${r.seed - h.seed}) → painting calibration ${adj >= 0 ? '+' : ''}${adj} ms (now ${cal})` });
        toast(`Hit ${hex4(r.seed)}, ${Math.abs(r.seed - h.seed)} ${r.seed > h.seed ? 'late' : 'early'}. Calibration now ${cal} ms. Reset and go again.`); goStep('painting');
      }
    });
  };
}

// ------------------------------------------------------------ 4. Battle Record
function stepRecord(body, h) {
  body.innerHTML = `
    <p class="instructions">1. Straight to the Battle Frontier after the seed check. Don't wait around.<br>
      2. Battle Tower, Single Battle (Level 50 or Open Level). Lose quickly: Explosion or Self-Destruct with all three, or retire.<br>
      3. When the clerk asks to record the battle on your Frontier Pass, say <b>Yes</b>.<br>
      4. Save the game. The record now holds your place on seed ${hex4(h.seed)}, whatever you do in between.</p>
    <p class="hint">Any Explosion or Self-Destruct user works: Voltorb, Geodude, Koffing, Baltoy, or a Regi. The Tower won't take two of the same species.</p>
    <button class="btn wide primary" id="h-next" type="button">RECORD SAVED · FIND MY PLACE ›</button>`;
  $('#h-next').onclick = () => { addLog(h.id, { step: 'record', note: 'Battle Record made' }); goStep('position'); };
}

// ------------------------------------------------------------ 5. find your place
function stepPosition(body, h) {
  body.innerHTML = `
    <p class="instructions">1. On Victory Road 1F, one step off the door, open your Battle Record from the Frontier Pass.<br>
      2. Press START. On the last beep of PRE, press B to close the record.<br>
      3. Open the party menu and hover over Sweet Scent. Use it on the 6th beep of WAIT, and catch what appears.<br>
      4. Enter it below. Shinykitt works out where the record puts you.</p>
    <div class="cols"><div>
    ${clockHtml()}
    <div class="timer-fields">
      <label class="field">Pre-timer (ms)<input id="h-pre" inputmode="numeric" value="${h.pre}"></label>
      <label class="field">Wait (advances)<input id="h-pw" inputmode="numeric" value="${h.posWait}"></label>
      <label class="field">Sweet Scent delay<input id="h-ssd" inputmode="numeric" value="${h.ssDelay}"></label>
    </div></div><div>
    <h3>WHAT DID SWEET SCENT FIND?</h3>
    ${wildFinderHtml(local.get('wild', {}))}</div></div>
    ${h.position != null ? `<p class="hint">Your record puts you at about advance <b>${num(h.position)}</b>, ${num(h.advance - h.position)} before the target.</p>` : ''}
    <details class="more"><summary>I know my place already</summary><div class="row"><label class="field grow">Advance after opening the record<input id="h-pos" inputmode="numeric" value="${h.position ?? ''}"></label><button class="btn" id="h-pos-set" type="button">Set</button></div></details>
    <button class="btn wide" id="h-next" type="button"${h.position == null ? ' disabled' : ''}>GET CLOSE ›</button>`;
  const refresh = wireClock(() => { const x = hunt(); return [x.pre, framesToMs(x.console, x.posWait)]; }, ['PRE', 'WAIT']);
  fieldSaver({ '#h-pre': ['pre', 5000], '#h-pw': ['posWait', 800], '#h-ssd': ['ssDelay', 260] }, refresh);
  const setPos = (p, note) => { save({ position: p }); addLog(h.id, { step: 'position', hit: p, note }); render(); };
  $('#h-pos-set').onclick = () => { const p = int($('#h-pos'), NaN); if (p >= 0) setPos(p, `Place set by hand: ${num(p)}`); };
  $('#h-next').onclick = () => goStep('approach');
  $('#w-go').onclick = () => {
    const w = readWild(); if (!w) return;
    const x = hunt();
    const rows = wildRows(w, { seed: x.seed, spread: 0, from: 0, to: Math.max(60000, Math.min(3000000, x.advance)), limit: 20 });
    const list = $('#w-results');
    list.innerHTML = rows.length ? rows.map((r, i) => `<li data-i="${i}"><span class="big">Advance ${num(r.advance)}</span><span class="tag">USE</span><span class="sub">Wild ${r.method} · Lv ${r.level} · IVs ${r.ivs.join('/')} → place ≈ ${num(r.advance - x.posWait - x.ssDelay)}</span></li>`).join('')
      : '<li class="static"><span class="sub">No match on this seed. Check the stats and nature.</span></li>';
    list.querySelectorAll('[data-i]').forEach((li) => li.onclick = () => {
      const r = rows[+li.dataset.i], p = r.advance - x.posWait - x.ssDelay;
      setPos(p, `Sweet Scent at ${num(r.advance)} after a ${num(x.posWait)} wait → record at ≈ ${num(p)}`);
    });
  };
}

// ------------------------------------------------------------ 6. get close (a new record about 2,000 short)
function stepApproach(body, h) {
  const left = h.position == null ? null : h.advance - h.position - h.margin;
  body.innerHTML = `
    <p class="instructions">1. Stand in front of the Battle Tower clerk and open your Battle Record.<br>
      2. Press START. On the last beep of PRE, press B to close the record.<br>
      3. Wait in front of the clerk. When APPROACH ends, start a Single Battle, lose it, record it and save. The new record replaces the old one.<br>
      4. You're now about ${num(h.margin)} advances before the target.</p>
    ${left == null ? '<p class="hint">Find your place first (step 5).</p>' : left < 0 ? `<p class="hint"><b>Your record is already past ${num(h.advance - h.margin)}.</b> Keep the record you have and go to the last step, or pick a later target.</p>` : clockHtml()}
    <div class="timer-fields">
      <label class="field">Pre-timer (ms)<input id="h-pre" inputmode="numeric" value="${h.pre}"></label>
      <label class="field">Record now at<input id="h-pos" inputmode="numeric" value="${h.position ?? ''}"></label>
      <label class="field">Stop short by<input id="h-mg" inputmode="numeric" value="${h.margin}"></label>
    </div>
    ${left > 0 ? `<p class="hint">Wait ${num(left)} advances (${fmtWait(framesToMs(h.console, left))}).${left > 108000 ? ' That\'s a long one: you can split it. Make a record partway, save, and set "Record now at" to where it stopped; each record holds your place.' : ''}</p>` : ''}
    <button class="btn wide primary" id="h-next" type="button"${left == null ? ' disabled' : ''}>NEW RECORD SAVED · CATCH IT ›</button>`;
  if (left != null && left >= 0) wireClock(() => { const x = hunt(); return [x.pre, framesToMs(x.console, x.advance - x.position - x.margin)]; }, ['PRE', 'APPROACH']);
  fieldSaver({ '#h-pre': ['pre', 5000], '#h-pos': ['position', null], '#h-mg': ['margin', 2000] }, render);
  $('#h-next').onclick = () => {
    const x = hunt(); const rec = left < 0 ? x.position : x.advance - x.margin;
    save({ record: rec, wait: x.advance - rec, step: 'finish' });
    addLog(h.id, { step: 'approach', note: `New record at ≈ ${num(rec)} (${num(x.advance - rec)} before the target)` });
    render(); $('#lcd').scrollTop = 0;
  };
}

// ------------------------------------------------------------ 7. catch it (Battle Record manip + calibration)
function stepFinish(body, h) {
  const wait = h.wait ?? h.margin;
  const lv = h.level || 50;
  const f = local.get('catch.' + h.id, {});
  body.innerHTML = `
    <p class="instructions">1. Save in front of ${esc(NAMES[h.species] || h.name)}. Load the game and open your Battle Record.<br>
      2. Press START. On the last beep of PRE, press B to close the record.<br>
      3. On the 6th beep of TARGET, start the encounter (A, or Up for Kyogre, Groudon and Ho-Oh).<br>
      4. Not it? Enter its nature and stats below and tap the match: the wait fixes itself.</p>
    <div class="cols"><div>
    ${clockHtml()}
    <div class="timer-fields">
      <label class="field">Pre-timer (ms)<input id="h-pre" inputmode="numeric" value="${h.pre}"></label>
      <label class="field">Wait (advances)<input id="h-wait" inputmode="numeric" value="${wait}"></label>
    </div>
    <p class="hint">Aiming for advance ${num(h.advance)}; the record sits at about ${num(h.advance - wait)} (that's Ten Lines' offset).</p>
    </div><div>
    <h3>WHAT DID I HIT?</h3>
    <div class="row wrap"><label class="field">Nature${natureSel('c-nat', f.nature ?? null, false)}</label><label class="field">Level<input id="c-lv" inputmode="numeric" value="${f.level ?? lv}"></label></div>
    ${statRow('c-st', 'STATS', [])}
    <div class="row"><button class="btn primary grow" id="c-go" type="button">FIND IT</button></div>
    <ol class="results" id="c-results"></ol>
    <details class="more"><summary>I know the advance I hit</summary><div class="row"><label class="field grow">Advance hit<input id="c-hit" inputmode="numeric"></label><button class="btn" id="c-apply" type="button">Update</button></div></details>
    </div></div>`;
  const refresh = wireClock(() => { const x = hunt(); return [x.pre, framesToMs(x.console, x.wait ?? x.margin)]; }, ['PRE', 'TARGET']);
  fieldSaver({ '#h-pre': ['pre', 5000], '#h-wait': ['wait', h.margin, (w) => ({ record: hunt().advance - w })] }, refresh);
  const apply = (hit, how) => {
    const x = hunt(); const w = x.wait ?? x.margin; const d = hit - x.advance;
    if (d === 0) {
      save({ done: true }); addLog(x.id, { step: 'finish', aim: x.advance, hit, note: `★ Hit ${num(hit)}: caught${how ? ' (' + how + ')' : ''}` });
      const r = window.SKDEX?.markCaught?.(NAMES[x.species], 'emerald');
      toast(r?.ok ? `★ Got it! The ${r.line} is marked caught in the Dex.` : '★ Got it! Nice one.'); render(); return;
    }
    const nw = Math.max(0, w - d);
    save({ wait: nw, record: hit - w });
    addLog(x.id, { step: 'finish', aim: x.advance, hit, note: `Aimed ${num(x.advance)}, hit ${num(hit)} (${d > 0 ? '+' : ''}${d}) → wait ${num(w)} → ${num(nw)}${how ? ' · ' + how : ''}` });
    toast(`${Math.abs(d)} ${d > 0 ? 'late' : 'early'}. Wait is now ${num(nw)}. Reset and go again.`); render();
  };
  $('#c-apply').onclick = () => { const v = int($('#c-hit'), NaN); if (v >= 0) apply(v, ''); else toast('Enter the advance you hit'); };
  $('#c-go').onclick = () => {
    const nature = +$('#c-nat').value, level = int($('#c-lv'), lv), stats = readRow('c-st');
    local.set('catch.' + h.id, { nature, level });
    if (stats.some((v) => !Number.isFinite(v))) { toast('Enter all six stats'); return; }
    const ranges = ivRanges(baseOf(h.species), level, nature, stats);
    if (!ranges) { toast("Those stats don't fit that nature and level. Check them."); return; }
    let rows = findStaticHit({ seed: h.seed, center: h.advance, window: 5000, method: h.method, nature, ranges }), other = null;
    if (!rows.length) { other = h.method === 1 ? 4 : 1; rows = findStaticHit({ seed: h.seed, center: h.advance, window: 5000, method: other, nature, ranges }); }
    const list = $('#c-results');
    list.innerHTML = rows.length ? (other ? `<li class="static"><span class="sub">Only Static ${other} fits, so the game skipped a step this time. It's still the advance you hit.</span></li>` : '')
      + rows.slice(0, 12).map((r, i) => `<li data-i="${i}"><span class="big">Advance ${num(r.advance)}</span><span class="tag ${r.off === 0 ? 'shiny' : ''}">${r.off === 0 ? '★ TARGET' : (r.off > 0 ? '+' : '') + r.off}</span><span class="sub">${esc(natShort(r.nature))} · IVs ${r.ivs.join('/')} · tap to ${r.off === 0 ? 'mark caught' : 'fix the wait'}</span></li>`).join('')
      : '<li class="static"><span class="sub">No match within 5,000 of the target. Check the stats, nature and level.</span></li>';
    list.querySelectorAll('[data-i]').forEach((li) => li.onclick = () => apply(rows[+li.dataset.i].advance, other ? `Static ${other}` : ''));
  };
}

// ------------------------------------------------------------ for the rest of the app
function summary() {
  const all = Object.values(readHunts());
  if (!all.length) return '';
  const lines = ['Emerald hunts (HUNT tab):'];
  for (const h of all.sort((a, b) => a.done - b.done)) {
    const last = (h.log || []).find((e) => Number.isFinite(e.hit));
    lines.push(`- ${h.name}: ${spreadText(h)}${h.seed != null ? ` | seed ${hex4(h.seed)} advance ${h.advance} | Static ${h.method}` : ''} | ${h.done ? 'caught' : 'step ' + h.step}${h.position != null ? ` | place ${h.position}` : ''}${h.wait != null ? ` | wait ${h.wait}` : ''}${last ? ` | last: ${last.note}` : ''}`);
  }
  lines.push(syncText());
  return lines.join('\n');
}
// On a computer: Space starts and stops the timer, as long as you're not typing in a box.
document.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.repeat || $('#screen-hunt')?.hidden) return;
  if (e.target.closest?.('input, select, textarea, button')) return;
  if (!$('#h-start') || !startFn) return;
  e.preventDefault();
  startFn(e.timeStamp);
});
window.SKHUNT = { render, summary, merge: mergeHunts, all: readHunts };
function showSync() { for (const id of ['#h-sync', '#about-hunts']) { const p = $(id); if (p) p.textContent = syncText(); } }
window.addEventListener('sk-em', showSync);
window.addEventListener('sk-em-sync', showSync);
showSync();
// Another phone or copy changed a hunt: show it when nothing is being typed or timed.
let stale = false;
function redrawIfFree() {
  const sc = $('#screen-hunt');
  if (!sc || sc.hidden) return;
  if (timer?.running() || sc.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) { stale = true; return; }
  stale = false; render();
}
window.addEventListener('storage', (e) => { if (e.key === 'sk.em.hunts') redrawIfFree(); });
document.addEventListener('focusout', () => { if (stale) setTimeout(redrawIfFree, 0); });
window.addEventListener('sk-em', () => { if (Date.now() - ownWrite >= 500) redrawIfFree(); });
startSync();
if (!$('#screen-hunt')?.hidden) render();
