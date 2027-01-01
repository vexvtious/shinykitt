// Shinykitt Dex: the Bank Run shiny tracker, moved into Shinykitt.
// Every Pokémon from Gens 1-7, one shiny per evolution line, where each one is in your ten games and the best
// shiny route there. "Hunt it" opens Search on that Pokémon; "Got it" on the Timer marks the line caught.
import { BANK_CLOSE, GEN_LABEL, TYPE_COL, ERA, META, STATUS_TXT, RANK, GEN4, GAMES, GAME, ORDER, TYPE_LABEL, SPECIAL, CHANNEL, SUGG } from './dex-data.js';
import { readLines, writeLine, mergeLines } from './dex-store.js';
import { startSync, syncText } from './dex-sync.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(3, '0');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const GOAL = Date.UTC(2027, 1, 15, 5, 0, 0); // Feb 15, 2027, midnight Toronto: everything in Bank by then

// Games Search can hunt in, and their names in the rest of Shinykitt.
export const SEARCH_GAME = { em: 'emerald', ru: 'ruby', di: 'diamond', pt: 'platinum', hg: 'heartgold' };
const FROM_APP_GAME = { emerald: 'em', ruby: 'ru', diamond: 'di', platinum: 'pt', heartgold: 'hg' };

function toast(msg) {
  const t = $('#toast'); if (!t) return;
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2400);
}

// ------------------------------------------------------------ state
let DATA = [], BY = {}, LINES = {}, LINE_ORDER = [];
let LS = readLines();
let ready = false;
const ui = { view: 'list', gen: 0, game: '', show: 'todo', q: '', group: 'species', tab: 'plan', back: false, sel: 0, scroll: 0 };
try { Object.assign(ui, JSON.parse(localStorage.getItem('sk.dex.ui') || '{}')); } catch { /* fresh */ }
ui.view = ui.view === 'entry' && ui.sel ? 'entry' : 'list';
const saveUI = () => { try { localStorage.setItem('sk.dex.ui', JSON.stringify(ui)); } catch { /* storage blocked */ } };

// ------------------------------------------------------------ lines and statuses (unchanged from the Shinydex)
const lineKey = (p) => String(p.ch);
const L = (p) => LS[lineKey(p)] || {};
const members = (ch) => LINES[ch] || [];
function lineLabel(ch) { const ms = members(ch); const m = ms.find((x) => x.id === 490); return m || ms.reduce((a, b) => (a.id < b.id ? a : b)); }
const lineGen = (ch) => Math.min(...members(ch).map((m) => m.g));
const lineName = (ch) => lineLabel(ch).n + (members(ch).length > 1 ? ' line' : '');

function rowStatus(p, gk, r) {
  const [, , , , , t, flag] = r;
  if (flag) return flag;
  if (GEN4.includes(gk) && (t === 'wild' || t === 'honey') && p.gr > 0 && p.gr < 8) return 'cc';
  const g = GAME[gk]; if (g.m[t]) return g.m[t][0];
  if (t === 'trade' || t === 'grotto') return 'na';
  return (g.m.wild || ['no'])[0];
}
function rowNote(p, gk, r) {
  const [, , , , , t] = r; const s = rowStatus(p, gk, r); const g = GAME[gk];
  if (s === 'cc') return g.m.cute[1];
  if (g.m[t]) return g.m[t][1];
  if (t === 'trade') return 'In-game trades have a fixed PID or DVs.';
  return (g.m.wild || ['', ''])[1];
}
function rowLabel(p, gk, r, st) {
  const ml = r[1];
  if (st === 'rng' && (gk === 'em' || gk === 'ru') && r[5] === 'wild') {
    if (/Grass|Surf/.test(ml)) return 'RNG · Sweet Scent';
    if (/Rod|Feebas/.test(ml)) return 'RNG · fishing';
    if (/Rock Smash/.test(ml)) return 'RNG · Rock Smash';
  }
  return st === 'na' ? 'Not shiny-able' : (STATUS_TXT[st] || st);
}
function bestStatus(p, gk) {
  const rows = p.enc[gk] || []; let best = null;
  for (const r of rows) { let s = rowStatus(p, gk, r); if (s === 'na') s = 'L'; if (best === null || RANK[s] > RANK[best]) best = s; }
  if (best === null && p.av[gk]) best = 'evo';
  return best;
}
const anyAvail = (p) => ORDER.some((g) => p.av[g]);
const lineAvail = (ch, gk) => members(ch).some((m) => (gk ? m.av[gk] : anyAvail(m)));
function lineBest(ch, gk) { let b = null; for (const m of members(ch)) { const s = bestStatus(m, gk); if (s && (b === null || RANK[s] > RANK[b])) b = s; } return b; }
function huntOptions(ch) {
  // every (member, game) with its best status, best first; earlier stages win ties because shininess carries forward
  const out = []; const ms = members(ch);
  ms.forEach((m, stage) => { for (const g of ORDER) { if (!m.av[g]) continue; const s = bestStatus(m, g); if (!s || s === 'L' || s === 'evo') continue; out.push({ m, g, s, stage }); } });
  out.sort((a, b) => RANK[b.s] - RANK[a.s] || a.stage - b.stage || ORDER.indexOf(a.g) - ORDER.indexOf(b.g));
  return out;
}
// The best route that Search can actually run (Emerald, Ruby, Diamond, Platinum, HeartGold), or null.
function searchHunt(ch) { return huntOptions(ch).find((o) => SEARCH_GAME[o.g] && ['rng', 'cc', 'S'].includes(o.s)) || null; }
function planFor(p, gk) {
  const g = GAME[gk]; const rows = p.enc[gk] || []; const av = p.av[gk];
  if (rows.some((r) => r[6] === 'S')) return `<b>Free shiny:</b> ${esc(rows.find((r) => r[6] === 'S')[0])}.`;
  const open = rows.filter((r) => rowStatus(p, gk, r) !== 'L');
  if (rows.length && !open.length) return `<b>Can't be shiny in ${esc(g.name)}.</b> Every encounter here is shiny-locked.`;
  const seen = new Set(); const parts = [];
  for (const r of open) {
    const s = rowStatus(p, gk, r); const rl = rowLabel(p, gk, r, s);
    const label = s === 'cc' ? 'Cute Charm' : (rl.startsWith('RNG · ') && rl !== STATUS_TXT.rng ? rl.slice(6) : (TYPE_LABEL[r[5]] || r[5]));
    const key = label + s; if (seen.has(key)) continue; seen.add(key);
    parts.push(`<b>${esc(label)}:</b> ${esc(s === 'na' ? 'Not shiny-able' : STATUS_TXT[s])}${rowNote(p, gk, r) ? ' — ' + esc(rowNote(p, gk, r)) : ''}`);
  }
  if (!rows.length && av === 'evolve') { const pre = BY[p.pre]; return `Evolve it from ${esc(pre ? pre.n : 'its pre-evolution')} (${esc(p.evm.join(' / '))}). Shininess carries over, so hunt the earliest stage.`; }
  return parts.join('<br>');
}
function erasFor(p) { return Object.entries(ERA).filter(([, e]) => p.id <= e.max && p.id >= (e.min || 1)).map(([k]) => k); }
function defaultEra(p) {
  const es = erasFor(p); const pref = ui.game ? GAME[ui.game].era : null; if (pref && es.includes(pref)) return pref;
  const byGen = { 1: 'g2', 2: 'g2', 3: 'g3', 4: 'g4', 5: 'g5', 6: 'g7', 7: 'g7' }[p.g]; return es.includes(byGen) ? byGen : es[es.length - 1];
}
function serebii(p) { const n = pad(p.id); return p.id <= 251 ? `https://www.serebii.net/pokedex-gs/${n}.shtml` : p.id <= 386 ? `https://www.serebii.net/pokedex-rs/${n}.shtml` : p.id <= 493 ? `https://www.serebii.net/pokedex-dp/${n}.shtml` : p.id <= 649 ? `https://www.serebii.net/pokedex-bw/${n}.shtml` : p.id <= 721 ? `https://www.serebii.net/pokedex-xy/${n}.shtml` : `https://www.serebii.net/pokedex-sm/${n}.shtml`; }
function chainOf(p) {
  const ms = DATA.filter((x) => x.ch === p.ch); const roots = ms.filter((x) => !x.pre || !ms.find((m) => m.id === x.pre));
  const out = []; const walk = (x, d) => { out.push([x, d]); ms.filter((m) => m.pre === x.id).forEach((c) => walk(c, d + 1)); }; roots.forEach((r) => walk(r, 0)); return out;
}
function genderTxt(gr) { if (gr < 0) return 'Genderless'; const f = gr / 8 * 100; return `${(100 - f).toFixed(1).replace('.0', '')}% ♂ · ${f.toFixed(1).replace('.0', '')}% ♀`; }
function lineFlags(ch) {
  const ids = members(ch).map((m) => m.id); const f = [];
  if (ids.includes(290)) f.push('A shiny Nincada gives you a shiny Ninjask and a shiny Shedinja: Shedinja copies Nincada\'s data when it appears.');
  if (ids.includes(265)) f.push('Wurmple\'s branch comes from its PID. Cute Charm PIDs are tiny, which always means Silcoon → Beautifly. RNG can pick either branch.');
  if (ids.includes(475)) f.push('Gallade needs a male Kirlia, so a female Cute Charm shiny can\'t become Gallade. Use RNG with a female Cute Charm lead or a non-Cute Charm method for a male.');
  if (ids.includes(478)) f.push('Froslass needs a female Snorunt. Cute Charm shinies are female, so they fit.');
  if (ids.includes(416)) f.push('Vespiquen needs a female Combee. Cute Charm shinies fit.');
  if (ids.includes(413) || ids.includes(414)) f.push('Burmy becomes Wormadam if female and Mothim if male.');
  if (ids.includes(133)) f.push('Per line, one shiny covers the whole Eevee family, so pick your branch. In Crystal, a shiny Eevee is always male.');
  if (ids.includes(236)) f.push('Tyrogue\'s branch depends on its Attack vs Defense.');
  if (members(ch).some((m) => m.gr === 1) && members(ch).some((m) => m.g <= 2)) f.push('In Crystal, shinies of 7:1 male-to-female species are always male.');
  return f;
}

// ------------------------------------------------------------ saving
const pending = {}; // line -> timer for notes being typed
let selfWrite = false;
function commit(ch, s, quiet) {
  const lab = lineLabel(ch);
  const rec = { ...s, line: lab.n, updated: new Date().toISOString() };
  if (!rec.caught) { rec.caughtAs = ''; rec.now = ''; }
  selfWrite = true;
  const ok = writeLine(ch, rec);
  selfWrite = false;
  LS = readLines();
  if (!ok) { LS[ch] = rec; toast('Couldn\'t save on this phone. Storage is full or blocked, so this change will be lost when the app closes.'); return false; }
  if (!quiet) toast(LS[ch] ? 'Saved' : 'Removed');
  tallies(); if (ui.view === 'list') renderGrid();
  return true;
}
function flushNotes() { for (const ch of Object.keys(pending)) { clearTimeout(pending[ch].t); pending[ch].fn(); delete pending[ch]; } }
window.addEventListener('pagehide', flushNotes);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNotes(); });
// Another copy of the app (or a restored backup) changed a line: show it.
function reload() { LS = readLines(); if (!ready) return; tallies(); if (!document.activeElement?.closest?.('.dx-track')) render(); }
window.addEventListener('storage', (e) => { if (e.key === 'sk.dex.lines') reload(); });
window.addEventListener('sk-dex', () => { if (!selfWrite) reload(); });

// ------------------------------------------------------------ drawing helpers
const STC = { S: 'gold', cc: 'gold', rng: 'good', exp: 'warn', cfw: 'warn', no: 'off', evo: 'off', L: 'lock', na: 'lock' };
const chip = (s, txt) => `<span class="dx-chip c-${STC[s] || 'off'}">${esc(txt || (s === 'na' ? 'Not shiny-able' : STATUS_TXT[s] || s))}</span>`;
function iconStyle(id, scale = 1.5) { const j = id - 1, x = (j % 32) * 40, y = Math.floor(j / 32) * 30; return `background-position:-${x * scale}px -${y * scale}px;background-size:${32 * 40 * scale}px auto`; }
const sheets = {};
function sheet(key) { if (!sheets[key]) sheets[key] = new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => { delete sheets[key]; rej(new Error('missing')); }; im.src = 'dex/sprites/' + key + '.png'; }); return sheets[key]; }
async function drawSprite(canvas, era, variant, id) {
  const m = META[era]; const ctx = canvas.getContext('2d'); canvas.width = m.w; canvas.height = m.h; ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, m.w, m.h);
  try { const im = await sheet(era + variant); const j = id - m.a; ctx.drawImage(im, (j % m.cols) * m.w, Math.floor(j / m.cols) * m.h, m.w, m.h, 0, 0, m.w, m.h); return true; }
  catch { return false; }
}

// ------------------------------------------------------------ countdown and tallies
function counts() { let t = 0, c = 0; for (const k in LS) { if (LS[k].target) t++; if (LS[k].caught) c++; } return { t, c }; }
function tick() {
  const el = $('#dx-cd'); if (!el) return;
  const now = Date.now(), ms = Math.max(0, BANK_CLOSE - now);
  el.textContent = `${Math.floor(ms / 864e5)}D ${String(Math.floor(ms % 864e5 / 36e5)).padStart(2, '0')}H`;
  const td = Math.max(0, Math.ceil((GOAL - now) / 864e5));
  $('#dx-goal').textContent = td ? `Your goal is everything in Bank by Feb 15, in ${td} day${td === 1 ? '' : 's'}.` : 'Your Feb 15 goal date has passed. Bank closes Feb 25 at 10 PM.';
}
function tallies() { const el = $('#dx-tally'); if (!el) return; const { t, c } = counts(); el.textContent = `${c}/${t}`; }

// ------------------------------------------------------------ list
function overallBest(p) { if (ui.game) return bestStatus(p, ui.game); let b = null; for (const g of ORDER) { const s = bestStatus(p, g); if (s && (b === null || RANK[s] > RANK[b])) b = s; } return b; }
function lineOverall(ch) { if (ui.game) return lineBest(ch, ui.game); let b = null; for (const g of ORDER) { const s = lineBest(ch, g); if (s && (b === null || RANK[s] > RANK[b])) b = s; } return b; }
function qMatch(name, id) { const q = ui.q.toLowerCase().replace('#', ''); return name.toLowerCase().includes(q) || String(id) === q.replace(/^0+/, ''); }
function showMatch(ch, isAvail, bestOf, sugg) {
  const st = LS[ch] || {};
  switch (ui.show) {
    case 'avail': return isAvail;
    case 'rng': return ui.game ? ['rng', 'S', 'cc'].includes(bestOf(ui.game)) : ORDER.some((g) => ['rng', 'S', 'cc'].includes(bestOf(g)));
    case 'cc': return GEN4.some((g) => (!ui.game || ui.game === g) && bestOf(g) === 'cc');
    case 'sugg': return sugg;
    case 'target': return !!st.target;
    case 'caught': return !!st.caught;
    case 'todo': return !!st.target && !st.caught;
  }
  return true;
}
function tileHtml(p, label, st, s, avail, line) {
  const mine = st.caught && (line || +st.now === p.id);
  return `<button type="button" class="dx-tile${avail || mine ? '' : ' dim'}" data-id="${p.id}" aria-label="#${pad(label.id)} ${esc(label.n)}${line ? ' line' : ''}${st.target ? ', target' : ''}${mine ? ', shiny caught' : ''}">
    <span class="mk">${st.target && !st.caught ? '<i class="t">T</i>' : ''}${mine ? '<i class="c">★</i>' : st.caught ? '<i class="s">☆</i>' : ''}</span>
    <span class="no">${pad(label.id)}</span><span class="ic" style="${iconStyle(p.id)}"></span><span class="nm">${esc(label.n)}</span><span class="bar c-${s ? STC[s] : 'none'}"></span></button>`;
}
function renderGrid() {
  const grid = $('#dx-grid'); if (!grid || !ready) return;
  let html = '', n = 0;
  if (ui.group === 'line') {
    for (const ch of LINE_ORDER) {
      const ms = members(ch); const lab = lineLabel(ch);
      if (ui.gen && lineGen(ch) !== ui.gen && !ui.q) continue;
      if (ui.q && !ms.some((m) => qMatch(m.n, m.id))) continue;
      const isAvail = lineAvail(ch, ui.game); const st = LS[ch] || {};
      const sugg = ms.some((m) => SUGG[m.id] && (!ui.game || SUGG[m.id].some((s) => s[0] === ui.game)));
      if (!showMatch(ch, isAvail, (g) => lineBest(ch, g), sugg)) continue;
      const shown = st.caught && st.now && BY[st.now] ? BY[st.now] : lab;
      n++; html += tileHtml(shown, lab, st, lineOverall(ch), isAvail, true);
    }
  } else {
    for (const p of DATA) {
      if (ui.gen && p.g !== ui.gen && !ui.q) continue;
      if (ui.q && !qMatch(p.n, p.id)) continue;
      const ch = lineKey(p); const st = LS[ch] || {};
      const isAvail = ui.game ? !!p.av[ui.game] : anyAvail(p);
      const sugg = !!SUGG[p.id] && (!ui.game || SUGG[p.id].some((s) => s[0] === ui.game));
      if (!showMatch(ch, isAvail, (g) => bestStatus(p, g), sugg)) continue;
      n++; html += tileHtml(p, p, st, overallBest(p), isAvail, false);
    }
  }
  $('#dx-count').textContent = `${n} ${ui.group === 'line' ? (n === 1 ? 'line' : 'lines') : 'Pokémon'}${ui.gen && !ui.q ? ' in Gen ' + GEN_LABEL[ui.gen] : ''}`;
  const empty = ui.show === 'todo' && !counts().t ? 'No target lines yet. Open a Pokémon and press TARGET LINE, or bring your Shinydex lines over with the Import box on Setup.'
    : ui.show === 'todo' ? 'Every target line is caught. Nice work.' : ui.show === 'caught' ? 'Nothing caught yet.' : 'Nothing matches. Try another generation, game or filter.';
  grid.innerHTML = n ? html : `<p class="dx-empty">${esc(empty)}</p>`;
  lastVisible = visibleIds();
}
function renderList() {
  const gens = [0, 1, 2, 3, 4, 5, 6, 7];
  const quick = [['todo', 'TO DO'], ['caught', 'CAUGHT'], ['all', 'ALL']];
  const { t, c } = counts();
  $('#dx-body').innerHTML = `
    <div class="dx-top">
      <div><div class="lbl">BANK CLOSES IN</div><div class="big" id="dx-cd">—</div></div>
      <div class="r"><div class="lbl">LINES DONE</div><div class="big" id="dx-tally">${c}/${t}</div></div>
    </div>
    <p class="hint" id="dx-goal"></p>
    <div class="seg dx-quick" role="group" aria-label="Show">${quick.map(([k, l]) => `<button type="button" data-show="${k}" aria-pressed="${ui.show === k}">${l}</button>`).join('')}</div>
    <div class="row wrap">
      <label class="field grow">Game<select id="dx-game"><option value="">All my games</option>${GAMES.map((g) => `<option value="${g.k}" ${ui.game === g.k ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
      <label class="field grow">Find<input id="dx-q" type="search" value="${esc(ui.q)}" placeholder="Name or #" autocomplete="off"></label>
    </div>
    <details class="more" id="dx-more"><summary>More filters</summary>
      <div class="row wrap">
        <label class="field grow">Show<select id="dx-show">
          ${[['todo', 'Targets still to catch'], ['target', 'My target lines'], ['caught', 'Shiny caught'], ['all', 'Everything'], ['sugg', 'Suggested'], ['rng', 'RNG on my hardware'], ['cc', 'Cute Charm (Gen 4)'], ['avail', 'In my games']].map(([k, l]) => `<option value="${k}" ${ui.show === k ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
        <label class="field grow">Group<select id="dx-group"><option value="species" ${ui.group === 'species' ? 'selected' : ''}>Every species</option><option value="line" ${ui.group === 'line' ? 'selected' : ''}>One tile per line</option></select></label>
      </div>
      <div class="dx-gens" role="group" aria-label="Generation">${gens.map((g) => `<button type="button" data-gen="${g}" aria-pressed="${ui.gen === g}">${g ? GEN_LABEL[g] : 'ALL'}</button>`).join('')}</div>
      <div class="dx-legend">${[['gold', 'Guaranteed or Cute Charm'], ['good', 'RNG on your hardware'], ['warn', 'Experimental or needs CFW'], ['off', 'Odds only'], ['lock', 'Shiny-locked']].map(([k, l]) => `<span><i class="c-${k}"></i>${l}</span>`).join('')}</div>
    </details>
    <div class="row"><span class="hint grow" id="dx-count"></span><button class="btn" type="button" id="dx-games-btn">GAMES</button></div>
    <div class="dx-grid" id="dx-grid"><p class="dx-empty">Loading the Pokédex…</p></div>`;
  const body = $('#dx-body');
  body.querySelectorAll('[data-show]').forEach((b) => b.onclick = () => { ui.show = b.dataset.show; saveUI(); renderList(); });
  $('#dx-show').onchange = (e) => { ui.show = e.target.value; saveUI(); renderList(); $('#dx-more').open = true; };
  $('#dx-group').onchange = (e) => { ui.group = e.target.value; saveUI(); renderGrid(); };
  $('#dx-game').onchange = (e) => { ui.game = e.target.value; saveUI(); renderGrid(); };
  $('#dx-q').oninput = (e) => { ui.q = e.target.value.trim(); renderGrid(); };
  body.querySelectorAll('[data-gen]').forEach((b) => b.onclick = () => { ui.gen = +b.dataset.gen; saveUI(); body.querySelectorAll('[data-gen]').forEach((x) => x.setAttribute('aria-pressed', x === b)); renderGrid(); });
  $('#dx-games-btn').onclick = () => { ui.scroll = $('#lcd').scrollTop; ui.view = 'games'; saveUI(); render(); };
  $('#dx-grid').onclick = (e) => { const t = e.target.closest('.dx-tile'); if (t) open(+t.dataset.id); };
  tick(); renderGrid();
}

// ------------------------------------------------------------ cries (bundled MP3s on blackbird, sliced per Pokémon)
let cryIdx = null, actx = null; const cryBufs = {};
async function playCry(id, btn) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') await actx.resume();
    cryIdx = cryIdx || await fetch('dex/cries/index.json').then((r) => { if (!r.ok) throw new Error('load'); return r.json(); });
    const e = cryIdx[id]; if (!e) throw new Error('none');
    const [g, off, len] = e;
    cryBufs[g] = cryBufs[g] || fetch(`dex/cries/g${g}.mp3`).then((r) => { if (!r.ok) throw new Error('load'); return r.arrayBuffer(); });
    const buf = await actx.decodeAudioData((await cryBufs[g]).slice(off, off + len));
    const src = actx.createBufferSource(); src.buffer = buf; const gain = actx.createGain(); gain.gain.value = 0.7;
    src.connect(gain); gain.connect(actx.destination);
    if (btn) { btn.classList.add('playing'); src.onended = () => btn.classList.remove('playing'); }
    src.start();
  } catch { delete cryBufs[cryIdx?.[id]?.[0]]; if (btn) btn.classList.remove('playing'); toast('That cry isn\'t saved on this phone yet. Open it once with a connection.'); }
}

// ------------------------------------------------------------ entry
let cur = null, curEra = null;
function open(id) {
  const p = BY[id]; if (!p) return;
  flushNotes();
  if (ui.view === 'list') ui.scroll = $('#lcd').scrollTop;
  cur = p; curEra = defaultEra(p); ui.sel = id; ui.view = 'entry'; saveUI();
  if (window.SK?.go) window.SK.go('dex', true);
  render(); $('#lcd').scrollTop = 0;
}
function back() { flushNotes(); ui.view = 'list'; saveUI(); render(); requestAnimationFrame(() => { $('#lcd').scrollTop = ui.scroll || 0; }); }
function channelHtml() {
  const og = (g) => (g === 'F' ? '♀' : '♂');
  return `<section class="dx-blk"><h3>Channel Jirachi quick reference</h3>
    <dl class="dx-kv">${CHANNEL.rules.map((r) => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl>
    <ul class="dx-spreads">${CHANNEL.spreads.map((r) => `<li class="${r[9] ? 'mine' : ''}"><b>${r[0]}${r[9] ? ' ★ your sheet' : ''}</b> · ${esc(r[2])} · ${r[3].join('/')}<br><small>PID ${r[1]} · HP ${esc(r[4])} · SID ${r[5]} · ${esc(r[6])} · OT ${og(r[7])} · ${esc(r[8])} Berry</small></li>`).join('')}</ul>
    <p class="hint">${esc(CHANNEL.more)}</p></section>`;
}
function planTab(p, ch, st, ms) {
  const hunt = (() => { const seen = new Set(); return huntOptions(ch).filter((o) => !seen.has(o.g) && seen.add(o.g)); })();
  const sugg = SUGG[p.id], sp = SPECIAL[p.id], flags = lineFlags(ch);
  const opt = (sel) => ms.map((m) => `<option value="${m.id}" ${+sel === m.id ? 'selected' : ''}>${esc(m.n)}</option>`).join('');
  return `
    ${sugg ? `<div class="dx-note"><b class="lbl">Suggested</b><br>${sugg.map((s) => `${esc(GAME[s[0]].name)}${s[1] ? ': ' + esc(s[1]) : ''}`).join(' ')}</div>` : ''}
    ${sp ? `<div class="dx-note sp"><b class="lbl">Special route</b><br>${esc(sp.note)}</div>` : ''}
    ${p.id === 385 ? channelHtml() : ''}
    <section class="dx-blk"><h3>Every way to get this line shiny</h3>
      ${hunt.length ? `<ol class="dx-rank">${hunt.map((h) => `<li><i class="gdot" style="background:${GAME[h.g].col}"></i><span class="who">${esc(GAME[h.g].name)} · ${esc(h.m.n)}</span>${chip(h.s)}</li>`).join('')}</ol>
      <p class="hint">Ranked by method, then earliest stage. A shiny keeps its colours when it evolves.</p>` : '<p>No shiny route for this line in your games.</p>'}
    </section>
    ${flags.length ? `<section class="dx-blk"><h3>Good to know</h3><ul class="dx-flags">${flags.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></section>` : ''}
    <section class="dx-blk dx-track" ${st.caught || st.target ? '' : 'hidden'}><h3>${st.caught ? 'Your shiny' : 'Hunt notes'}</h3>
      <div class="dx-form">
        ${ms.length > 1 ? `<label class="field">Goal form<select id="d-end"><option value="">Any</option>${opt(st.endForm)}</select></label>` : ''}
        ${st.caught && ms.length > 1 ? `<label class="field">Caught as<select id="d-as">${opt(st.caughtAs || p.id)}</select></label><label class="field">Now<select id="d-now">${opt(st.now || st.caughtAs || p.id)}</select></label>` : ''}
        <label class="field">${st.caught ? 'Caught in' : 'Hunt in'}<select id="d-game"><option value="">—</option>${ORDER.map((g) => `<option value="${g}" ${st.game === g ? 'selected' : ''}>${esc(GAME[g].name)}</option>`).join('')}</select></label>
        <label class="field">Ball<input id="d-ball" value="${esc(st.ball || '')}" placeholder="e.g. Love Ball"></label>
        <label class="field">Date<input id="d-date" type="date" value="${esc(st.date || '')}"></label>
        <label class="field wide">Notes<input id="d-note" value="${esc(st.note || '')}" placeholder="method, nature, frame…"></label>
      </div>
      <p class="hint">Saved on this phone, and in your full backup link.</p>
    </section>`;
}
function whereTab(p, ms) {
  const games = ORDER.filter((g) => p.av[g]);
  if (!games.length) return `<p>${p.L === 2 ? 'Event-only Mythical: none of your ten games can produce one today.' : 'Not obtainable in your ten games.'} ${ms.length > 1 ? 'Check the other stages in its line.' : ''}</p>`;
  return games.map((g, i) => {
    const b = bestStatus(p, g); const rows = p.enc[g] || [];
    return `<details class="dx-g" ${i === 0 || g === ui.game ? 'open' : ''}><summary><span class="gn"><i class="gdot" style="background:${GAME[g].col}"></i>${esc(GAME[g].name)}</span>${chip(b === 'evo' ? 'no' : b, STATUS_TXT[b])}</summary>
      <div class="gb">${rows.length ? `<ul class="dx-enc">${rows.map((r) => {
        const [place, ml, cond, lo, hi] = r; let s = rowStatus(p, g, r); const lab = rowLabel(p, g, r, s); if (s === 'na') s = 'L';
        return `<li><span>${esc(place)}</span><span class="how">${esc(ml)}${cond ? ' · ' + esc(cond) : ''}${lo > 1 || hi > 1 ? ` · Lv ${lo === hi ? lo : lo + '–' + hi}` : ''}</span>${chip(s, lab)}</li>`;
      }).join('')}</ul>` : ''}
        <div>${planFor(p, g)}</div></div></details>`;
  }).join('') + '<p class="hint">Locations from PokéAPI, with Alpha Sapphire and Y statics from PKHeX. GAMES on the Dex list explains each status.</p>';
}
function infoTab(p) {
  const fxOpts = ORDER.filter((g) => p.fx[g]); const fxSel = (ui.game && p.fx[ui.game]) ? ui.game : (fxOpts[fxOpts.length - 1] || '');
  const chain = chainOf(p);
  return `<section class="dx-blk"><div class="row"><h3 class="grow">Pokédex</h3>
      ${fxOpts.length ? `<label class="field"><select id="d-fx" aria-label="Entry from">${fxOpts.map((g) => `<option value="${g}" ${g === fxSel ? 'selected' : ''}>${esc(GAME[g].name)}</option>`).join('')}</select></label>` : ''}</div>
      <div class="dx-dextext" id="d-fxt">${esc(fxSel ? p.fx[fxSel] : (p.fxl || 'No entry.'))}</div></section>
    <dl class="dx-kv"><dt>Category</dt><dd>${esc(p.gn)}</dd><dt>Size</dt><dd>${(p.h / 10).toFixed(1)} m · ${(p.w / 10).toFixed(1)} kg</dd>
      <dt>Catch rate</dt><dd>${p.cr} / 255</dd><dt>Gender</dt><dd>${genderTxt(p.gr)}</dd></dl>
    ${chain.length > 1 ? `<section class="dx-blk"><h3>Evolution</h3><div class="dx-evo">${chain.map(([x, d]) => `<button type="button" data-goto="${x.id}" aria-current="${x.id === p.id}"><span class="ic sm" style="${iconStyle(x.id, 1)}"></span>${esc(x.n)}${d && x.evm.length ? ` <small>${esc(x.evm[0])}</small>` : ''}</button>`).join('')}</div></section>` : ''}
    <section class="dx-blk"><h3>Elsewhere</h3><p class="dx-links"><a href="https://bulbapedia.bulbagarden.net/wiki/${encodeURIComponent(p.n.replace(/ /g, '_'))}_(Pok%C3%A9mon)" target="_blank" rel="noopener">Bulbapedia</a> <a href="${serebii(p)}" target="_blank" rel="noopener">Serebii</a></p></section>`;
}
function renderEntry() {
  const p = cur; if (!p) { back(); return; }
  const ch = lineKey(p), st = L(p), ms = members(ch), es = erasFor(p);
  const best = huntOptions(ch)[0]; const sh = searchHunt(ch);
  const ln = lineName(ch);
  const bestTxt = st.caught ? `<b>Done.</b> You have a shiny from the ${esc(ln)}${st.now && BY[st.now] ? ` (${esc(BY[st.now].n)})` : ''}.`
    : best ? `<b>Best:</b> ${esc(best.m.n)} in ${esc(GAME[best.g].name)} ${chip(best.s)}` : '<b>No shiny route</b> for this line in your games.';
  const huntBtn = !st.caught && sh ? `<button class="btn primary" type="button" id="b-hunt">HUNT IN ${esc(GAME[sh.g].name.replace(' (JPN)', '').toUpperCase())} ▸</button>` : '';
  const tab = ui.tab || 'plan';
  $('#dx-body').innerHTML = `
    <div class="row dx-ehead">
      <button class="btn" type="button" id="e-back">◂ DEX</button>
      <span class="grow"></span>
      <button class="btn" type="button" data-step="-1" aria-label="Previous Pokémon">◂</button><button class="btn" type="button" data-step="1" aria-label="Next Pokémon">▸</button>
    </div>
    <h2 class="dx-title" id="e-title">#${pad(p.id)} ${esc(p.n.toUpperCase())}</h2>
    <p class="hint dx-meta">${esc(p.gn)} · Gen ${GEN_LABEL[p.g]}${p.L === 1 ? ' · Legendary' : p.L === 2 ? ' · Mythical' : ''} · ${p.t.map((t) => `<span class="dx-type" style="background:${TYPE_COL[t] || '#777'}">${esc(t)}</span>`).join(' ')}</p>
    <div class="dx-pair">
      <figure><canvas id="cv-n" aria-label="${esc(p.n)}, normal colours"></canvas><figcaption>NORMAL</figcaption></figure>
      <figure class="shiny"><canvas id="cv-s" aria-label="${esc(p.n)}, shiny colours"></canvas><figcaption>★ SHINY</figcaption></figure>
    </div>
    <p class="hint" id="dx-nosprite" hidden>The big sprites aren't saved on this phone yet. Open this entry once with a connection.</p>
    <div class="row wrap dx-vctl">
      <div class="seg" id="v-side"><button type="button" data-b="0" aria-pressed="${!ui.back}">FRONT</button><button type="button" data-b="1" aria-pressed="${!!ui.back}">BACK</button></div>
      <button class="btn" type="button" id="v-cry">CRY</button>
      <div class="dx-eras" role="group" aria-label="Sprite era">${es.map((k) => `<button type="button" data-era="${k}" aria-pressed="${k === curEra}">${esc(ERA[k].label.toUpperCase())}</button>`).join('')}</div>
    </div>
    <section class="dx-status">
      <div class="lbl">${esc(ln)}</div>
      <div>${bestTxt}</div>
      ${huntBtn}
      <div class="row">
        <button class="btn grow" type="button" id="b-target" aria-pressed="${!!st.target}">${st.target ? 'T TARGET ✓' : 'TARGET LINE'}</button>
        <button class="btn grow" type="button" id="b-caught" aria-pressed="${!!st.caught}">${st.caught ? '★ CAUGHT' : 'MARK CAUGHT'}</button>
      </div>
    </section>
    <div class="seg dx-tabs" role="tablist">${[['plan', 'PLAN'], ['where', 'WHERE'], ['info', 'INFO']].map(([k, t]) => `<button type="button" role="tab" data-tab="${k}" aria-pressed="${tab === k}" aria-selected="${tab === k}">${t}</button>`).join('')}</div>
    <div class="dx-tab" role="tabpanel">${tab === 'plan' ? planTab(p, ch, st, ms) : tab === 'where' ? whereTab(p, ms) : infoTab(p)}</div>`;
  const root = $('#dx-body');
  const drawPair = async () => {
    const a = await drawSprite($('#cv-n'), curEra, ui.back ? 'b' : 'n', p.id);
    const b = await drawSprite($('#cv-s'), curEra, ui.back ? 'bs' : 's', p.id);
    const nos = $('#dx-nosprite'); if (nos) nos.hidden = a && b;
  };
  drawPair();
  $('#e-back').onclick = back;
  root.querySelectorAll('[data-step]').forEach((b) => b.onclick = () => step(+b.dataset.step));
  root.querySelectorAll('[data-era]').forEach((b) => b.onclick = () => { curEra = b.dataset.era; root.querySelectorAll('[data-era]').forEach((x) => x.setAttribute('aria-pressed', x === b)); drawPair(); });
  root.querySelectorAll('#v-side button').forEach((b) => b.onclick = () => { ui.back = b.dataset.b === '1'; saveUI(); root.querySelectorAll('#v-side button').forEach((x) => x.setAttribute('aria-pressed', x === b)); drawPair(); });
  $('#v-cry').onclick = (e) => playCry(p.id, e.currentTarget);
  root.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { flushNotes(); ui.tab = b.dataset.tab; saveUI(); renderEntry(); });
  root.querySelectorAll('[data-goto]').forEach((a) => a.onclick = () => open(+a.dataset.goto));
  const fx = $('#d-fx'); if (fx) fx.onchange = () => { $('#d-fxt').textContent = p.fx[fx.value]; };
  if ($('#b-hunt')) $('#b-hunt').onclick = () => hunt(ch);
  $('#b-target').onclick = () => { flushNotes(); const s = { ...L(p) }; s.target = !s.target; commit(ch, s); renderEntry(); };
  $('#b-caught').onclick = () => {
    flushNotes(); const s = { ...L(p) }; s.caught = !s.caught;
    if (s.caught) { if (!s.date) s.date = today(); if (!s.caughtAs) s.caughtAs = p.id; if (!s.now) s.now = s.caughtAs; }
    commit(ch, s); renderEntry();
  };
  if ($('#d-ball')) {
    const read = () => {
      const s = { ...L(p) }; const v = (sel) => { const el = $(sel); return el ? el.value : undefined; };
      if (v('#d-end') !== undefined) s.endForm = v('#d-end') ? +v('#d-end') : '';
      if (v('#d-as') !== undefined) s.caughtAs = +v('#d-as');
      if (v('#d-now') !== undefined) s.now = +v('#d-now');
      s.game = v('#d-game') || ''; s.ball = ($('#d-ball').value || '').trim(); s.date = $('#d-date').value; s.note = ($('#d-note').value || '').trim();
      return s;
    };
    // Typing waits 0.6 s before saving; leaving the entry, switching tabs or closing the app saves straight away.
    const onField = () => { clearTimeout(pending[ch]?.t); const fn = () => commit(ch, read(), true); pending[ch] = { fn, t: setTimeout(() => { delete pending[ch]; fn(); }, 600) }; };
    ['#d-end', '#d-as', '#d-now', '#d-game', '#d-ball', '#d-date', '#d-note'].forEach((sel) => { const el = $(sel); if (el) { el.addEventListener('input', onField); el.addEventListener('change', onField); } });
  }
}
function visibleIds() {
  // the order of the list as last shown, so ◂ ▸ walk the same Pokémon
  return [...document.querySelectorAll('#dx-grid .dx-tile')].map((t) => +t.dataset.id);
}
let lastVisible = [];
function step(d) {
  const list = lastVisible.length ? lastVisible : DATA.map((p) => p.id);
  let i = list.indexOf(cur.id); if (i < 0) i = d > 0 ? -1 : 0;
  open(list[(i + d + list.length) % list.length]);
}

// ------------------------------------------------------------ games screen (the Shinydex's GAMES page)
function overall(g) { const v = Object.values(g.m).map((x) => x[0]); if (v.filter((x) => x === 'rng' || x === 'cc').length >= 3) return 'rng'; if (v.includes('exp') || v.includes('cfw')) return 'exp'; return 'no'; }
function overallTxt(g) { const o = overall(g); return o === 'rng' ? 'Retail RNG' : o === 'exp' ? 'Limited without CFW' : 'No RNG on stock'; }
function renderGames() {
  $('#dx-body').innerHTML = `
    <div class="row"><button class="btn" type="button" id="g-back">◂ DEX</button></div>
    <section class="dx-blk"><h3>Path to HOME</h3>
      <ul class="dx-paths">
        <li><code>Crystal VC</code> → Transporter → Bank</li>
        <li><code>JPN Emerald</code> → trade → <code>Ruby</code> → Pal Park → <code>HeartGold</code> → Poké Transfer → <code>Black 2</code> → Transporter → Bank</li>
        <li><code>Diamond · Platinum · HeartGold</code> → Poké Transfer → <code>Black 2</code> → Transporter → Bank</li>
        <li><code>Y · Alpha Sapphire · Ultra Sun</code> → Bank</li>
      </ul>
      <p class="hint">Bank closes Feb 25, 2027 at 10:00 PM Toronto time. Pal Park only takes Gen 3 carts in the same language, and HeartGold has no 6-a-day limit. Poké Transfer only works between games in the same language.</p></section>
    <details class="dx-g"><summary><span class="gn">How each status is decided</span></summary><div class="gb">
      <p>Checked against pokemonrng.com, retailrng.com, PokeFinder, 3DSRNGTool, Bulbapedia and PKHeX (Oct 2026). "Your hardware" means your unmodified 3DS XL and DS Lites.</p>
      <p>${chip('cc', 'Cute Charm')} Gen 4 wild trick on a new save: up to 21% of encounters shiny, all female. ${chip('rng')} works on your consoles today. ${chip('exp')} exists without hacking but is imprecise. ${chip('cfw')} needs PokeReader on a custom-firmware 3DS. ${chip('no')} means no RNG.</p></div></details>
    <section class="dx-blk"><h3>Your ten games</h3>${GAMES.map((g) => `
      <article class="dx-gcard"><div class="row wrap"><h4 class="grow"><i class="gdot" style="background:${g.col}"></i> ${esc(g.full)}</h4>${chip(overall(g) === 'rng' ? 'rng' : overall(g) === 'exp' ? 'exp' : 'no', overallTxt(g))}</div>
        <p>${esc(g.verdict)}</p>
        <details><summary>Methods, tools and guides</summary>
          <div class="dx-mx">${Object.entries(g.m).filter(([, v]) => v[0] !== 'na' || v[1]).map(([k, [s, n]]) => `<div><b>${esc(TYPE_LABEL[k] || cap(k))}</b> ${chip(s === 'na' ? 'L' : s, s === 'na' ? 'Not shiny-able' : STATUS_TXT[s])}<p>${esc(n)}</p></div>`).join('')}</div>
          ${g.cfwnote ? `<p class="hint">${esc(g.cfwnote)}</p>` : ''}${g.extra ? `<p class="hint">${esc(g.extra)}</p>` : ''}
          <dl class="dx-kv"><dt>Shiny methods</dt><dd>${g.shiny.map(([a, b, c]) => `${esc(a)} · ${esc(b)}${c ? ` (${esc(c)})` : ''}`).join('<br>')}</dd>
            <dt>Shiny Charm</dt><dd>${esc(g.charm)}</dd><dt>Hardware</dt><dd>${esc(g.hw)}</dd><dt>To Bank</dt><dd>${esc(g.transfer)}</dd>
            <dt>Tools</dt><dd>${g.tools.map(([a, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(a)}</a>`).join(' · ')}</dd>
            <dt>Guides</dt><dd>${g.guides.map(([a, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(a)}</a>`).join('<br>')}</dd></dl>
        </details></article>`).join('')}</section>
    <section class="dx-blk"><h3>Offline sprites and cries</h3>
      <p class="hint">Sprites and cries save to this phone as you open entries. To save all of them now (about 26 MB), press this on Wi-Fi.</p>
      <button class="btn wide" type="button" id="g-save">Save all sprites and cries</button>
      <p class="hint" id="g-save-status" role="status"></p></section>`;
  $('#g-back').onclick = back;
  $('#g-save').onclick = saveAllAssets;
}
async function saveAllAssets() {
  const btn = $('#g-save'), out = $('#g-save-status');
  const files = [];
  for (const era of Object.keys(META)) if (era !== 'icon') for (const v of ['n', 's', 'b', 'bs']) files.push(`dex/sprites/${era}${v}.png`);
  for (let g = 1; g <= 7; g++) files.push(`dex/cries/g${g}.mp3`);
  files.push('dex/cries/index.json');
  btn.disabled = true; let done = 0, failed = 0;
  for (const f of files) {
    try { const r = await fetch(f, { cache: 'no-cache' }); if (!r.ok) throw new Error(); await r.arrayBuffer(); done++; } catch { failed++; }
    out.textContent = `Saved ${done} of ${files.length}${failed ? `, ${failed} didn't load` : ''}`;
  }
  btn.disabled = false;
  out.textContent = failed ? `Saved ${done} of ${files.length}. ${failed} didn't load, so check your connection and press it again.` : `All ${files.length} files are saved on this phone.`;
}

// ------------------------------------------------------------ hunt in Search
function hunt(ch) {
  const h = searchHunt(ch); if (!h) return;
  flushNotes();
  if (!window.SK?.hunt) { toast('Search isn\'t ready yet. Try again in a moment.'); return; }
  window.SK.hunt({ game: SEARCH_GAME[h.g], species: h.m.n, id: h.m.id, ch, line: lineName(ch), entry: cur ? cur.id : h.m.id });
}

// ------------------------------------------------------------ the screen
function render() {
  if (!ready) return;
  if (ui.view === 'entry' && cur) renderEntry();
  else if (ui.view === 'games') renderGames();
  else { ui.view = 'list'; renderList(); }
}

// ------------------------------------------------------------ what the rest of Shinykitt can ask the Dex
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9♀♂]/g, '');
function speciesByName(name) {
  const n = norm(String(name || '').split(/ ·|\(/)[0]);
  if (!n) return null;
  return DATA.find((p) => norm(p.n) === n) || DATA.find((p) => n.startsWith(norm(p.n)) && norm(p.n).length >= 3) || null;
}
window.SKDEX = {
  ready: () => ready,
  open,
  // { name, line, caught } for a Search or Timer target's Pokémon name, or null
  lineFor(name) { const p = speciesByName(name); if (!p) return null; const ch = lineKey(p); return { id: p.id, name: p.n, ch, line: lineName(ch), caught: !!L(p).caught, target: !!L(p).target }; },
  markCaught(name, appGame) {
    const p = speciesByName(name); if (!p) return null;
    const ch = lineKey(p); const s = { ...L(p) };
    if (s.caught) return { already: true, line: lineName(ch) };
    s.caught = true; s.target = true; s.caughtAs = p.id; s.now = s.now || p.id; s.date = s.date || today();
    if (FROM_APP_GAME[appGame]) s.game = FROM_APP_GAME[appGame];
    const ok = commit(ch, s, true);
    return { ok, line: lineName(ch) };
  },
  merge(lines) { const r = mergeLines(lines); LS = readLines(); if (ready) { tallies(); render(); } return r; },
  summary() {
    if (!ready) return '';
    const todo = [], done = [];
    for (const ch of LINE_ORDER) { const st = LS[ch]; if (!st) continue; if (st.caught) done.push(`${lineLabel(ch).n}${st.game ? ' (' + GAME[st.game].name + ')' : ''}`); else if (st.target) todo.push(lineLabel(ch).n); }
    const { t, c } = counts();
    return [`Dex: ${c} of ${t} target lines caught`, `Caught: ${done.join(', ') || 'none yet'}`, `Still to catch: ${todo.join(', ') || 'none'}`, syncText()].join('\n');
  },
  render,
};

// ------------------------------------------------------------ blackbird (docs/dex-sync.js)
function showSync() { const el = $('#about-sync'); if (el) el.textContent = syncText(); }
window.addEventListener('sk-dex-sync', showSync);
window.addEventListener('sk-dex', showSync);
showSync();
startSync();

// ------------------------------------------------------------ boot
setInterval(tick, 30000);
fetch('dex/species.json').then((r) => { if (!r.ok) throw new Error('load'); return r.json(); }).then((d) => {
  for (const p of d) {
    const sp = SPECIAL[p.id]; if (!sp) continue;
    if (sp.rows) for (const g in sp.rows) { p.enc[g] = (p.enc[g] || []).concat(sp.rows[g]); p.av[g] = 'catch'; }
  }
  for (const p of d) { for (const g in p.av) { if (p.av[g] === 'breed') delete p.av[g]; } } // no breeding routes in this plan
  DATA = d; BY = Object.fromEntries(d.map((p) => [p.id, p]));
  LINES = {}; for (const p of d) { (LINES[p.ch] = LINES[p.ch] || []).push(p); }
  for (const ch in LINES) { const order = chainOf(LINES[ch][0]).map(([x]) => x); LINES[ch] = order.length === LINES[ch].length ? order : LINES[ch]; }
  LINE_ORDER = Object.keys(LINES).sort((a, b) => lineLabel(a).id - lineLabel(b).id);
  ready = true;
  if (ui.view === 'entry') { cur = BY[ui.sel] || null; if (cur) curEra = defaultEra(cur); else ui.view = 'list'; }
  render();
  window.dispatchEvent(new Event('sk-dex-ready'));
}).catch(() => { const b = $('#dx-body'); if (b) b.innerHTML = '<p class="dx-empty">The Pokédex data didn\'t load. Open the app once with a connection, then try again.</p>'; });
