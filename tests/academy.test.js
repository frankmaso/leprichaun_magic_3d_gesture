import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GestureEngine } from '../src/gestures/GestureEngine.js';
import { syntheticResult } from '../src/gestures/syntheticHand.js';
import { HandTracker } from '../src/gestures/HandTracker.js';
import { GestureInput, InputManager } from '../src/input/InputManager.js';
import { QualityManager } from '../src/core/QualityManager.js';

const json = name => JSON.parse(readFileSync(new URL('../public/data/' + name + '.json', import.meta.url)));
const spells = [...json('spells').spells, json('marsh').sight];
function simulate(fps = 30) {
  const engine = new GestureEngine(json('gestures'));
  const input = new InputManager(spells);
  const binding = new GestureInput(engine, input);
  const actions = [];
  input.on('action', a => { if (a.phase !== 'update') actions.push(a.spell + '/' + a.phase); });
  let frame = 0;
  function show(pose, duration, pos = () => .5, scale = () => .14) {
    for (let i = 0; i < Math.round(duration * fps); i++) {
      const t = i / fps;
      const result = syntheticResult(pose ? [{pose,x:pos(t),y:.58,scale:scale(t)}] : []);
      engine.process(result, frame++ * 1000 / fps);
      binding.update();
    }
  }
  return { engine, show, actions };
}

for (const fps of [15, 20, 24, 30]) {
  test('Accademia completa con una mano a ' + fps + ' Hz', () => {
    const { show, actions } = simulate(fps);
    const rest = () => show(null,.5);
    show('palm',.9); rest();
    show('fist',1.6,undefined,t => t < .9 ? .12 : .18); rest();
    show('palm',.47,t => .25 + Math.min(t/.32,1)*.48); rest();
    show('point',1); show('palm',.7); rest();
    show('fist',.75); show('palm',.6); rest();
    show('two',2); rest();
    show('two',.7); show('fist',.7); show('two',2);
    assert.deepEqual(actions.filter(x => !x.endsWith('/cancel')), [
      'shield/start','shield/end','bolt/fire','gust/fire','telekinesis/start',
      'telekinesis/end','nova/fire','sight/fire','wisp/fire',
    ]);
  });
}

test('Perdere il puntatore annulla la presa anche se la camera si blocca', () => {
  const { engine, show, actions } = simulate();
  show('point',.9);
  engine.expire(1.3);
  assert.deepEqual(actions, ['telekinesis/start','telekinesis/cancel']);
});

test('Il rientro dopo una breve assenza non scaglia vento o fulmini', () => {
  for (const pose of ['palm','fist']) {
    const { show, actions } = simulate();
    show(pose,.7,() => .2,() => .12);
    show(null,.15);
    show(pose,.5,() => .8,() => .19);
    assert.ok(!actions.some(x => x.endsWith('/fire')));
  }
});

test('La calibrazione automatica usa pose stabili, senza scrivere nello storage', () => {
  const { engine, show } = simulate();
  show('palm',1.4); show(null,.5); show('fist',1.5);
  assert.equal(engine.stats.adapted, true);
  assert.ok(engine.calibration.openRatio > engine.calibration.curlRatio);
});

test('Le mani conservano la propria identità quando cambia l’ordine dei risultati', () => {
  const { engine } = simulate();
  const hand = x => ({pose:'point',x,y:.5,scale:.14});
  for (let i=0;i<30;i++) {
    const hands = [hand(.3+i*.014),hand(.7-i*.014)];
    const r = syntheticResult(hands);
    r.handedness[1][0].categoryName = 'Left';
    if (i%2) Object.values(r).forEach(list => list.reverse());
    engine.process(r,i*1000/30);
    assert.equal(engine.hands[0].handedness,'Right');
  }
});

test('Una camera a 30 Hz rispetta la frequenza richiesta senza accumulare fotogrammi', () => {
  for (const maxFps of [15,20,24,30]) {
    const tracker = Object.assign(Object.create(HandTracker.prototype), { maxFps });
    let count = 0;
    for (let i=0;i<300;i++) if (tracker._due(i*1000/30)) count++;
    assert.ok(Math.abs(count - 10*maxFps) <= 1, String(count));
  }
});

test('La scelta del percorso libera il puntatore per la magia successiva', () => {
  const { engine, show, actions } = simulate();
  show('point', .75);
  engine.endChoice();
  show('fist', .7);
  show('palm', .55);
  assert.deepEqual(actions, ['telekinesis/start', 'telekinesis/cancel', 'bolt/cancel', 'nova/fire']);
});

test('Il secondo indice non interrompe la presa del primo', () => {
  const { engine, actions } = simulate();
  const hand = x => ({ pose: 'point', x, y: .5, scale: .13 });
  for (let i=0; i<55; i++) {
    const hands = i<35 ? [hand(.3), hand(.7)] : [hand(.3)];
    engine.process(syntheticResult(hands), i*1000/30);
  }
  assert.deepEqual(actions, ['telekinesis/start']);
  engine.expire(2.4);
  assert.deepEqual(actions, ['telekinesis/start','telekinesis/cancel']);
});

test('Le istruzioni sono presenti in entrambe le lingue per ogni esercizio', () => {
  const lessons = json('levels/academy').script.flatMap(step => step.spells || []);
  assert.deepEqual(new Set(lessons), new Set(spells.map(s => s.id)));
  for (const lang of ['it','en']) {
    const { academy } = json('i18n/' + lang);
    for (const mode of ['touch','keyboard','gesture']) {
      for (const id of lessons) assert.ok(academy[mode][id]);
    }
  }
});

test('In automatico il rendering a 1440p rispetta il limite di pixel', () => {
  globalThis.devicePixelRatio = 1;
  const q = Object.assign(Object.create(QualityManager.prototype), {
    config: json('quality'), level: 'medium', scale: 1, mode: 'auto',
  });
  assert.ok(q.pixelRatio(2560,1440) ** 2 * 2560 * 1440 <= 1450001);
  q.mode = 'medium';
  assert.equal(q.pixelRatio(2560,1440),1);
  delete globalThis.devicePixelRatio;
});
