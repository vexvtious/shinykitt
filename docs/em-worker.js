// Shinykitt Emerald: the slow searches (spreads and painting seeds) run here, off the main thread.
import { searchSpreads, paintingSeeds, framesToMs } from './em-rng.js';

// For one spread: its painting seeds, quickest first (painting wait plus advances after it).
function seedsFor(state, lim) {
  return paintingSeeds(state, lim)
    .map((s) => ({ ...s, paintMs: framesToMs(lim.console, s.seed), advMs: framesToMs(lim.console, s.advance) }))
    .sort((a, b) => a.paintMs + a.advMs - (b.paintMs + b.advMs));
}

self.onmessage = (e) => {
  const { id, fn, input } = e.data;
  try {
    let out;
    if (fn === 'spreads') {
      const t0 = performance.now();
      const r = searchSpreads(input);
      // Best painting seed for each spread, for the first few hundred spreads (each takes a few milliseconds).
      const rows = r.results.slice(0, 300).map((x) => ({ ...x, seeds: seedsFor(x.state, input.lim).slice(0, 12) }));
      rows.sort((a, b) => (a.seeds.length ? a.seeds[0].paintMs + a.seeds[0].advMs : Infinity) - (b.seeds.length ? b.seeds[0].paintMs + b.seeds[0].advMs : Infinity));
      out = { ok: true, rows, count: r.results.length, capped: r.capped, ms: Math.round(performance.now() - t0) };
    } else if (fn === 'seeds') {
      out = { ok: true, seeds: seedsFor(input.state, input.lim).slice(0, 40) };
    } else throw new Error('Unknown search: ' + fn);
    self.postMessage({ id, out });
  } catch (err) {
    self.postMessage({ id, out: { ok: false, error: String(err && err.message || err) } });
  }
};
