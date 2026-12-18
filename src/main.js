// Avvio: dati → mondo → menu → (fotocamera + calibrazione) → gioco.
import { Game } from './core/Game.js';
import { UI } from './ui/UI.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { initI18n, setLanguage, getLanguage, onLanguageChange, t } from './i18n/i18n.js';
import { GestureEngine } from './gestures/GestureEngine.js';
import { HandTracker } from './gestures/HandTracker.js';
import { Calibration, loadCalibration } from './gestures/Calibration.js';
import { isMobile } from './core/QualityManager.js';

const BASE = './';
const $ = (s) => document.querySelector(s);

async function loadJson(path) {
  const r = await fetch(BASE + path);
  if (!r.ok) throw new Error(path);
  return r.json();
}

async function boot() {
  await initI18n(BASE);
  const ui = new UI();
  ui.loading(0.02, t('loadingStep.data'));
  const [spells, enemies, lore, quality, gestures, characters] = await Promise.all([
    loadJson('data/spells.json'), loadJson('data/enemies.json'), loadJson('data/lore.json'),
    loadJson('data/quality.json'), loadJson('data/gestures.json'), loadJson('data/characters.json'),
  ]);
  ui.loading(0.1, t('loadingStep.world'));
  const levelId = new URLSearchParams(location.search).get('level') || 'clearing';
  const marsh = levelId === 'marsh';
  const academy = levelId === 'academy';
  if (academy) {
    $('#academyLink').href = '?level=clearing';
    $('#academyLink').dataset.i18n = 'subtitle';
    ui.academy = true;
  }
  const link = $('#chapter');
  link.href = marsh ? '?level=clearing' : '?level=marsh';
  link.dataset.i18n = marsh ? 'subtitle' : 'marsh.title';
  let save;
  try { save = JSON.parse(localStorage.getItem('lms.marsh.v1')); } catch {}
  $('#resume').hidden = !save?.step;
  if (marsh || academy) {
    const chapter = await loadJson('data/marsh.json');
    Object.assign(enemies.enemies, chapter.enemies);
    spells.spells.push(chapter.sight);
    $('#menu h2').dataset.i18n = academy ? 'academy.title' : 'marsh.title';
  }
  const audio = new AudioEngine();
  const game = new Game({ canvas: $('#scene'), ui, audio, data: { spells, enemies, lore, quality, gestures, characters }, base: BASE });
  window.__game = game; // utile per il debug dalla console
  await game.loadLevel(levelId, (p) => ui.loading(0.1 + p * 0.85, t('loadingStep.world')));
  ui.buildSpellbar(spells.spells);
  ui.refreshTexts();
  ui.marsh = marsh;
  ui.loading(1, t('loadingStep.ready'));
  ui.showDebug(game.debug);
  ui.show('menu');

  // ---------------- fotocamera e gesti ----------------
  let engine = null;
  let tracker = null;
  async function enableCamera() {
    const err = $('#cameraPrompt .error');
    err.classList.add('hidden');
    if (!window.isSecureContext) throw new Error(t('camera.insecure'));
    if (!engine) {
      engine = new GestureEngine(gestures, loadCalibration() || {});
      tracker = new HandTracker({ basePath: BASE, onResult: (r, ms, aspect, inf) => engine.process(r, ms, aspect, inf) });
      ui.show('loading');
      await tracker.init((p) => ui.loading(p, t('loadingStep.hands')));
      await tracker.start($('#cam'));
      ui.setGestureEngine(engine);
      game.attachGestures(engine, tracker);
      $('#cam').classList.toggle('on', localStorage.getItem('showCam') !== '0');
    }
  }

  function askCamera() {
    return new Promise((resolve) => {
      ui.show('cameraPrompt');
      $('#btnCamAllow').onclick = async () => {
        try {
          await enableCamera();
          resolve(true);
        } catch (e) {
          console.warn(e);
          tracker?.stop();
          engine = null;
          tracker = null;
          ui.show('cameraPrompt');
          const err = $('#cameraPrompt .error');
          err.textContent = e.message && e.message.includes('HTTPS') ? e.message : t('camera.error');
          err.classList.remove('hidden');
        }
      };
      $('#btnCamDeny').onclick = () => resolve(false);
    });
  }

  function calibrate() {
    return new Promise((resolve) => {
      const cal = new Calibration(engine);
      $('#btnCalibSkip').onclick = () => ui.endCalibration();
      ui.startCalibration(cal, resolve);
    });
  }

  async function landscapeFullscreen() {
    if (!isMobile()) return;
    try {
      await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
      await screen.orientation?.lock?.('landscape');
    } catch { /* non supportato: resta il messaggio "ruota il telefono" */ }
  }

  // ?step=waves (o un numero) per partire da un punto dello script: utile per provare
  const params = new URLSearchParams(location.search);
  const resume = marsh && params.has('resume') && save?.step;
  const stepParam = params.get('step') || resume || null;
  if (resume) game.director.choices = save.choices || {};
  // ?dev: strumenti per i test automatici (mano simulata senza fotocamera)
  if (params.has('dev')) {
    const { syntheticResult } = await import('./gestures/syntheticHand.js');
    const { createEnemy } = await import('./entities/enemies/index.js');
    window.__dev = {
      syntheticResult,
      /** Fa comparire un nemico a "dist" metri davanti all'eroe (angolo in radianti). */
      spawnEnemy(key, dist = 8, angle = 0) {
        const def = game.data.enemies.enemies[key];
        def.key = key;
        const a = game.alf;
        const h = a.heading + angle;
        const pos = a.position.clone().set(a.position.x + Math.sin(h) * dist, 0, a.position.z + Math.cos(h) * dist);
        const e = createEnemy(1000 + game.enemies.length, def, pos, game);
        game.enemies.push(e);
        return e;
      },
      attachSimulatedHands() {
        engine = new GestureEngine(gestures, loadCalibration() || {});
        ui.setGestureEngine(engine);
        game.attachGestures(engine, null);
        return engine;
      },
    };
  }
  function startGame() {
    ui.show(null);
    game.start(stepParam ? (Number.isNaN(Number(stepParam)) ? stepParam : Number(stepParam)) : 0);
  }

  $('#btnPlay').onclick = async () => {
    await audio.unlock();
    audio.play('ui');
    landscapeFullscreen();
    const ok = engine ? true : await askCamera();
    if (ok && !loadCalibration() && !academy) await calibrate();
    startGame();
  };
  $('#btnPlayNoCam').onclick = async () => {
    await audio.unlock();
    landscapeFullscreen();
    startGame();
  };
  $('#btnCalibrate').onclick = async () => {
    await audio.unlock();
    const ok = engine ? true : await askCamera();
    if (ok) await calibrate();
    ui.show('menu');
  };

  // ---------------- menu secondari ----------------
  document.querySelectorAll('.btnControls').forEach((b) => { b.onclick = () => ui.push('controls'); });
  document.querySelectorAll('.btnSettings').forEach((b) => { b.onclick = () => { syncSettings(); ui.push('settings'); }; });
  document.querySelectorAll('.btnBack').forEach((b) => { b.onclick = () => ui.pop(); });
  document.querySelectorAll('.btnLang').forEach((b) => { b.onclick = () => setLanguage(getLanguage() === 'it' ? 'en' : 'it'); });
  document.querySelectorAll('.btnQuit').forEach((b) => { b.onclick = () => location.reload(); });
  $('#btnResume').onclick = () => game.pause(false);
  $('#btnPause').onclick = () => game.pause(true);
  $('#btnRetry').onclick = () => game.retry();
  $('#btnNext').onclick = () => { location.search = `?level=${encodeURIComponent(game.levelDef.next)}`; };
  onLanguageChange(() => ui.refreshTexts());
  document.addEventListener('visibilitychange', () => { if (document.hidden && game.state === 'playing') game.pause(true); });

  function syncSettings() {
    $('#optQuality').value = game.qualityMgr.mode;
    $('#optPainterly').checked = game.painterly;
    $('#optDebug').checked = game.debug;
    $('#optCamera').checked = localStorage.getItem('showCam') !== '0';
    $('#optMusic').value = audio.musicVolume;
    $('#optSfx').value = audio.sfxVolume;
  }
  $('#optQuality').onchange = (e) => game.qualityMgr.setMode(e.target.value);
  $('#optPainterly').onchange = (e) => game.setPainterly(e.target.checked);
  $('#optDebug').onchange = (e) => game.setDebug(e.target.checked);
  $('#optCamera').onchange = (e) => {
    localStorage.setItem('showCam', e.target.checked ? '1' : '0');
    $('#cam').classList.toggle('on', e.target.checked && !!tracker);
  };
  const vol = () => audio.setVolumes(Number($('#optMusic').value), Number($('#optSfx').value));
  $('#optMusic').oninput = vol;
  $('#optSfx').oninput = vol;
}

boot().catch((e) => {
  console.error(e);
  const l = document.querySelector('#loading .label');
  if (l) l.textContent = `Errore: ${e.message}`;
});
