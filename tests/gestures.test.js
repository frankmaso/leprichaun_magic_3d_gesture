import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OneEuroFilter } from '../src/gestures/OneEuroFilter.js';
import { computeFeatures } from '../src/gestures/handFeatures.js';
import { classifyPose, DEFAULT_CALIBRATION } from '../src/gestures/PoseClassifier.js';
import { GestureEngine } from '../src/gestures/GestureEngine.js';
import { syntheticResult } from '../src/gestures/syntheticHand.js';

const ASPECT = 4 / 3;
const FPS = 30;

function flat(res, i = 0) {
  const img = []; const world = [];
  for (const p of res.landmarks[i]) img.push(1 - p.x, p.y, p.z);
  for (const p of res.worldLandmarks[i]) world.push(-p.x, p.y, p.z);
  return { img, world };
}

/** Esegue una "registrazione": frames(t) → mani; raccoglie gli eventi. */
function run(engine, duration, handsAt, t0 = 0) {
  const events = [];
  const off = engine.on('*', (type, p) => events.push({ type, ...p, t: engine.stats.lastT }));
  for (let i = 0; i <= duration * FPS; i++) {
    const t = t0 + i / FPS;
    engine.process(syntheticResult(handsAt((t - t0)), ASPECT), t * 1000, ASPECT);
  }
  off();
  return events;
}

test('One Euro: valore costante resta costante e il rumore si riduce', () => {
  const f = new OneEuroFilter({ minCutoff: 1, beta: 0 });
  let out = 0;
  for (let i = 0; i < 60; i++) out = f.filter(0.5, i / 60);
  assert.ok(Math.abs(out - 0.5) < 1e-9);
  const g = new OneEuroFilter({ minCutoff: 1, beta: 0 });
  let varIn = 0, varOut = 0;
  for (let i = 0; i < 300; i++) {
    const n = Math.sin(i * 12.9898) * 0.01;
    const y = g.filter(0.5 + n, i / 60);
    varIn += n * n; if (i > 30) varOut += (y - 0.5) ** 2;
  }
  assert.ok(varOut < varIn * 0.3, `rumore non ridotto: ${varOut} vs ${varIn}`);
});

test('Classificatore: riconosce palmo, pugno, pizzico, due dita', () => {
  for (const pose of ['palm', 'fist', 'pinch', 'two', 'point']) {
    const { img, world } = flat(syntheticResult([{ pose, x: 0.5, y: 0.6, scale: 0.15 }], ASPECT));
    const f = computeFeatures(img, world, ASPECT);
    assert.equal(classifyPose(f, DEFAULT_CALIBRATION).pose, pose);
  }
});

test('Posa tenuta: il palmo si conferma dopo ~0.4 s, non prima', () => {
  const e = new GestureEngine();
  const ev = run(e, 1.0, () => [{ pose: 'palm', x: 0.5, y: 0.6, scale: 0.15 }]);
  const start = ev.filter((x) => x.type === 'pose:start');
  assert.equal(start.length, 1);
  assert.equal(start[0].pose, 'palm');
  assert.ok(start[0].t >= 0.39 && start[0].t < 0.55, `t=${start[0].t}`);
});

test('Scorrimento: palmo veloce di lato → swipe, nessuno scudo', () => {
  const e = new GestureEngine();
  const ev = run(e, 0.6, (t) => [{ pose: 'palm', x: 0.25 + Math.min(1, t / 0.3) * 0.45, y: 0.6, scale: 0.15 }]);
  const sw = ev.filter((x) => x.type === 'swipe');
  assert.equal(sw.length, 1);
  assert.equal(sw[0].dir, 1);
  assert.equal(ev.filter((x) => x.type === 'pose:start' && x.pose === 'palm').length, 0);
});

test('Colpo di energia: pugno tirato indietro e spinto → push carico', () => {
  const e = new GestureEngine();
  const scale = (t) => {
    if (t < 0.5) return 0.15;
    if (t < 1.3) return 0.15 - ((t - 0.5) / 0.8) * 0.03; // tira indietro
    if (t < 1.5) return 0.12 + ((t - 1.3) / 0.2) * 0.06; // spinge
    return 0.18;
  };
  const ev = run(e, 1.8, (t) => [{ pose: 'fist', x: 0.5, y: 0.6, scale: scale(t) }]);
  const push = ev.filter((x) => x.type === 'push');
  assert.equal(push.length, 1, JSON.stringify(ev.map((x) => x.type)));
  assert.ok(push[0].strength > 0.6, `strength ${push[0].strength}`);
  assert.ok(push[0].t > 1.3);
});

test('Telecinesi: pizzico → trascina → apri le dita (lancio con velocità)', () => {
  const e = new GestureEngine();
  const hands = (t) => {
    if (t < 0.5) return [{ pose: 'pinch', x: 0.4, y: 0.5, scale: 0.15 }];
    if (t < 0.8) return [{ pose: 'pinch', x: 0.4 + (t - 0.5) * 1.0, y: 0.5, scale: 0.15 }];
    return [{ pose: 'palm', x: 0.7 + (t - 0.8) * 1.0, y: 0.5, scale: 0.15 }];
  };
  const ev = run(e, 1.2, hands);
  assert.equal(ev.filter((x) => x.type === 'pinch:start').length, 1);
  assert.ok(ev.filter((x) => x.type === 'pinch:move').length > 5);
  const end = ev.filter((x) => x.type === 'pinch:end');
  assert.equal(end.length, 1);
  assert.ok(end[0].vx > 0.3, `vx ${end[0].vx}`);
});

test('Presa con l\'indice: indica → trascina; pugno o letture incerte non la interrompono; mano aperta la chiude', () => {
  const e = new GestureEngine();
  const hands = (t) => {
    if (t < 0.5) return [{ pose: 'point', x: 0.4, y: 0.5, scale: 0.15 }];
    if (t < 0.9) return [{ pose: 'fist', x: 0.4 + (t - 0.5), y: 0.5, scale: 0.15 }];   // la camera legge "pugno"
    if (t < 1.2) return [{ pose: 'two', x: 0.8, y: 0.5, scale: 0.15 }];                // poi "due dita"
    if (t < 1.4) return [{ pose: 'point', x: 0.8, y: 0.5, scale: 0.15 }];
    return [{ pose: 'palm', x: 0.8, y: 0.5, scale: 0.15 }];
  };
  const ev = run(e, 2.2, hands);
  assert.equal(ev.filter((x) => x.type === 'pinch:start').length, 1);
  const end = ev.filter((x) => x.type === 'pinch:end');
  assert.equal(end.length, 1);
  assert.ok(end[0].t > 1.4, `rilasciata troppo presto: ${end[0].t}`);
  // durante la presa niente colpo né esplosione; dopo, la mano aperta non alza lo scudo
  assert.equal(ev.filter((x) => x.type === 'push' || x.type === 'burst').length, 0);
  assert.equal(ev.filter((x) => x.type === 'pose:start' && x.pose === 'palm').length, 0);
});

test('Due mani che si allargano → spread', () => {
  const e = new GestureEngine();
  const hands = (t) => {
    const gap = t < 0.6 ? 0.08 : Math.min(0.35, 0.08 + (t - 0.6) * 1.2);
    return [
      { pose: 'palm', x: 0.5 - gap, y: 0.6, scale: 0.13 },
      { pose: 'palm', x: 0.5 + gap, y: 0.6, scale: 0.13 },
    ];
  };
  const ev = run(e, 1.2, hands);
  assert.equal(ev.filter((x) => x.type === 'spread').length, 1);
});

test('Sequenza di rune: due dita → pugno → due dita', () => {
  const e = new GestureEngine({ sequences: [{ id: 'rune_test', poses: ['two', 'fist', 'two'] }] });
  const hands = (t) => {
    const pose = t < 0.7 ? 'two' : t < 1.4 ? 'fist' : 'two';
    return [{ pose, x: 0.5, y: 0.6, scale: 0.15 }];
  };
  const ev = run(e, 3.4, hands);
  assert.equal(ev.filter(x => x.type === 'sight').length, 0);
  assert.equal(ev.filter((x) => x.type === 'sequence' && x.id === 'rune_test').length, 1);
  const prog = ev.filter((x) => x.type === 'sequence:progress').map((x) => x.step);
  assert.deepEqual(prog.slice(0, 3), [1, 2, 3]);
});

test('Esplosione a una mano: pugno → mano aperta di scatto → burst, senza scudo', () => {
  const e = new GestureEngine();
  const hands = (t) => [{ pose: t < 0.7 ? 'fist' : 'palm', x: 0.5, y: 0.6, scale: 0.15 }];
  const ev = run(e, 2.0, hands);
  assert.equal(ev.filter((x) => x.type === 'burst').length, 1);
  assert.equal(ev.filter((x) => x.type === 'push').length, 0);
  // il palmo rimasto aperto dopo l'esplosione non deve alzare lo scudo
  assert.equal(ev.filter((x) => x.type === 'pose:start' && x.pose === 'palm').length, 0);
});

test('Palmo aperto senza pugno prima → scudo, nessuna esplosione', () => {
  const e = new GestureEngine();
  const ev = run(e, 1.0, () => [{ pose: 'palm', x: 0.5, y: 0.6, scale: 0.15 }]);
  assert.equal(ev.filter((x) => x.type === 'burst').length, 0);
  assert.equal(ev.filter((x) => x.type === 'pose:start' && x.pose === 'palm').length, 1);
});

test('Mano persa → hand:lost e fine della posa', () => {
  const e = new GestureEngine();
  run(e, 0.8, () => [{ pose: 'palm', x: 0.5, y: 0.6, scale: 0.15 }]);
  const ev = run(e, 0.6, () => [], 0.8 + 1 / FPS);
  assert.ok(ev.some((x) => x.type === 'pose:end'));
  assert.ok(ev.some((x) => x.type === 'hand:lost'));
});

test('Vista Arcana richiede 1,5 secondi e si attiva una sola volta per posa', () => {
  const events = run(new GestureEngine(), 4, () => [{ pose: 'two', x: 0.5, y: 0.5, scale: 0.15 }]);
  const sight = events.filter(x => x.type === 'sight');
  assert.equal(sight.length, 1);
  assert.ok(sight[0].t >= 1.5);
});
