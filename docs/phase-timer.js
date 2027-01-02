// Shinykitt: a phase timer for the HUNT tab, with the same beeps as the Timer tab (docs/app.js):
// six beeps half a second apart at the end of every phase, the 6th on the exact boundary (that's the one you press on),
// scheduled on the audio clock from the moment of the tap, plus a flash and a buzz as each phase ends.
let audioCtx = null;
function audioReady() {
  try { audioCtx = audioCtx && audioCtx.state !== 'closed' ? audioCtx : new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); }
  catch { audioCtx = null; }
  return audioCtx;
}
function perfToAudio(ctx) {
  const ts = ctx.getOutputTimestamp?.();
  if (ts && ts.performanceTime > 0 && ts.contextTime > 0) return (perf) => ts.contextTime + (perf - ts.performanceTime) / 1000;
  const lat = (ctx.outputLatency || 0) + (ctx.baseLatency || 0), p0 = performance.now(), c0 = ctx.currentTime;
  return (perf) => c0 + (perf - p0) / 1000 - lat;
}
function beepAt(time, last) {
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = 'square'; o.frequency.value = last ? 1320 : 880;
  g.gain.setValueAtTime(0.0001, time); g.gain.exponentialRampToValueAtTime(0.25, time + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);
  o.connect(g).connect(audioCtx.destination); o.start(time); o.stop(time + 0.1);
  return o;
}
let wakeLock = null;
async function keepAwake(on) {
  try { if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; } } catch { /* not allowed here */ }
}
export function fmtClock(ms) { ms = Math.max(0, ms); const m = Math.floor(ms / 60000), s = Math.floor(ms % 60000 / 1000), r = Math.floor(ms % 1000); return `${m}:${String(s).padStart(2, '0')}.${String(r).padStart(3, '0')}`; }

// ui: { phase, digits, beeps (six <i>), button, lcd } elements. labels: one short name per phase.
export function makeTimer(ui) {
  let run = null;
  const buzz = () => { try { navigator.vibrate?.(120); } catch { /* no vibration */ } if (ui.lcd) { ui.lcd.classList.remove('flash'); void ui.lcd.offsetWidth; ui.lcd.classList.add('flash'); } };
  function schedule(idx) {
    if (!audioCtx || audioCtx.state !== 'running' || run.scheduled.has(idx)) return;
    run.scheduled.add(idx);
    const end = run.startPerf + run.phases.slice(0, idx + 1).reduce((a, b) => a + b, 0);
    const toAudio = perfToAudio(audioCtx), now = performance.now();
    for (let k = 5; k >= 0; k--) { const at = end - k * 500; if (at > now + 15) run.oscs.push(beepAt(toAudio(at), k === 0)); }
  }
  function stop(label, done) {
    if (run?.raf) cancelAnimationFrame(run.raf);
    if (label !== 'Done') run?.oscs.forEach((o) => { try { o.stop(); } catch { /* already finished */ } });
    const was = run; run = null; keepAwake(false);
    ui.button.textContent = 'START'; ui.button.classList.remove('running');
    ui.beeps.forEach((b) => b.classList.remove('on'));
    ui.phase.textContent = label.toUpperCase();
    if (label === 'Done' && was?.onDone) was.onDone();
    return done;
  }
  function idle(phases, labels) {
    if (run) return;
    ui.phase.textContent = `READY · ${phases.map((x, i) => `${labels[i] || 'P' + (i + 1)} ${(x / 1000).toFixed(3)}s`).join(' + ')}`;
    ui.digits.textContent = fmtClock(phases[0] ?? 0);
  }
  // Start (or stop, if running). tapTime: the click's event.timeStamp.
  function toggle(tapTime, phases, labels, onDone) {
    if (run) { stop('Stopped'); return false; }
    const tap = tapTime > 0 && tapTime <= performance.now() ? tapTime : performance.now();
    const ctx = audioReady(); try { ctx?.resume(); } catch { /* audio unavailable */ }
    run = { phases, labels, startPerf: tap, idx: 0, scheduled: new Set(), oscs: [], onDone };
    ui.button.textContent = 'STOP'; ui.button.classList.add('running');
    keepAwake(true);
    const tick = () => {
      if (!run) return;
      const el = performance.now() - run.startPerf;
      let acc = 0, idx = 0;
      while (idx < run.phases.length && el >= acc + run.phases[idx]) { acc += run.phases[idx]; idx++; }
      if (idx >= run.phases.length) { buzz(); stop('Done'); return; }
      if (idx !== run.idx) { run.idx = idx; buzz(); }
      const left = acc + run.phases[idx] - el;
      if (left < 4000) schedule(idx);
      ui.phase.textContent = `${run.labels[idx] || 'PHASE ' + (idx + 1)} · ${idx + 1} OF ${run.phases.length}`;
      ui.digits.textContent = fmtClock(left);
      const on = left <= 3000 ? 6 - Math.floor(left / 500) : 0;
      ui.beeps.forEach((b, i) => b.classList.toggle('on', i < on));
      run.raf = requestAnimationFrame(tick);
    };
    run.raf = requestAnimationFrame(tick);
    return true;
  }
  return { toggle, idle, stop: () => run && stop('Stopped'), running: () => !!run };
}
