// Pagina di prova del Gesture Engine: fotocamera reale oppure mano simulata col mouse.
import { GestureEngine } from './gestures/GestureEngine.js';
import { HandTracker } from './gestures/HandTracker.js';
import { Calibration, loadCalibration } from './gestures/Calibration.js';
import { syntheticResult } from './gestures/syntheticHand.js';
import { HandOverlay } from './ui/HandOverlay.js';
import { initI18n, setLanguage, getLanguage, t } from './i18n/i18n.js';

const $ = (id) => document.getElementById(id);
const config = await (await fetch('./data/gestures.json')).json();
await initI18n('./');

const engine = new GestureEngine(config, loadCalibration() || {});
const overlay = new HandOverlay($('overlay'), engine);
const calibration = new Calibration(engine);
const log = [];
const RUNE_FOR = { push: 'bolt', swipe: 'gust', spread: 'nova', burst: 'nova', sequence: 'wisp' };

engine.on('*', (type, p) => {
  if (type === 'pinch:move') return;
  log.unshift(`${(performance.now() / 1000).toFixed(2)}  ${type}  ${JSON.stringify(p, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v))}`);
  log.length = Math.min(log.length, 28);
  $('log').innerHTML = `<b>${t('test.events')}</b>` + log.map((l) => `<div>${l}</div>`).join('');
  if (RUNE_FOR[type]) overlay.flashRune(RUNE_FOR[type], p.x ?? 0.5, p.y ?? 0.45);
  if (type === 'pose:start' && p.pose === 'palm') overlay.flashRune('shield', p.x, p.y, '#fff3c4');
  if (type === 'pinch:start') overlay.flashRune('telekinesis', p.x, p.y, '#9fe8ff');
});

// --- fotocamera reale ---
let tracker = null;
$('btnCam').onclick = async () => {
  sim.active = false;
  if (!window.isSecureContext) { alert(t('camera.insecure')); return; }
  try {
    tracker = new HandTracker({ basePath: './', onResult: (r, ms, aspect, inf) => engine.process(r, ms, aspect, inf) });
    $('btnCam').disabled = true;
    await tracker.init();
    await tracker.start($('video'));
  } catch (err) {
    console.error(err);
    alert(t('camera.error'));
    $('btnCam').disabled = false;
  }
};

// --- mano simulata ---
const sim = { active: false, x: 0.5, y: 0.6, scale: 0.15, pose: 'palm', second: false };
$('btnSim').onclick = () => {
  sim.active = !sim.active;
  $('simHelp').style.display = sim.active ? '' : 'none';
};
addEventListener('mousemove', (e) => { sim.x = e.clientX / innerWidth; sim.y = e.clientY / innerHeight; });
addEventListener('wheel', (e) => { sim.scale = Math.min(0.3, Math.max(0.05, sim.scale * (e.deltaY < 0 ? 1.08 : 0.93))); });
addEventListener('keydown', (e) => {
  const poses = { 1: 'palm', 2: 'fist', 3: 'pinch', 4: 'two', 5: 'point' };
  if (poses[e.key]) sim.pose = poses[e.key];
  if (e.key === 'm') sim.second = !sim.second;
});

$('btnCal').onclick = () => { calibration.start(); $('calib').style.display = 'block'; };
$('btnLang').onclick = () => setLanguage(getLanguage() === 'it' ? 'en' : 'it');

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (sim.active) {
    const hands = [{ pose: sim.pose, x: sim.x, y: sim.y, scale: sim.scale }];
    if (sim.second) hands.push({ pose: 'palm', x: 1 - sim.x, y: sim.y, scale: sim.scale });
    engine.process(syntheticResult(hands, innerWidth / innerHeight), now, innerWidth / innerHeight, 0);
  }
  if (calibration.running || calibration.done) {
    calibration.update(dt);
    const step = calibration.step;
    $('calibText').textContent = calibration.done ? t(calibration.result.quality === 3 ? 'calib.done' : 'calib.partial') : t(`calib.${step}`);
    $('calibHint').textContent = calibration.hint ? t(`calib.${calibration.hint}`) : '';
    $('calibbar').firstElementChild.style.width = `${calibration.totalProgress * 100}%`;
    if (calibration.done && !calibration._hideAt) calibration._hideAt = now + 2500;
    if (calibration._hideAt && now > calibration._hideAt) { $('calib').style.display = 'none'; calibration.done = false; calibration._hideAt = 0; }
  }
  overlay.draw(dt);
  const s = engine.stats;
  const hands = engine.hands.filter((h) => h.present).map((h) => `#${h.id} ${h.pose}${h.candidate !== h.pose ? ` → ${h.candidate} ${(h.holdProgress * 100) | 0}%` : ''}${h.fist.active ? ` ⚡${(h.fist.charge * 100) | 0}%` : ''}`);
  $('stats').innerHTML = `
    <div class="row"><span>${t('debug.detect')}</span><b>${s.detectFps}</b></div>
    <div class="row"><span>${t('debug.inference')}</span><b>${s.inferenceMs.toFixed(1)} ms ${tracker?.delegate ?? ''}</b></div>
    <div class="row"><span>${t('debug.tracking')}</span><b>${(s.quality * 100) | 0}%</b></div>
    <div class="row"><span>${t('debug.hands')}</span><b>${hands.join(' · ') || '—'}</b></div>`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
