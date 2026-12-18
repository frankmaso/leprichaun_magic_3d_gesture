import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { Guardian } from '../src/entities/enemies/Guardian.js';
import { Director } from '../src/world/Director.js';

const json = path => JSON.parse(readFileSync(new URL('../public/data/' + path + '.json', import.meta.url)));
const level = json('levels/marsh');
const { enemies, sight } = json('marsh');

test('Il secondo capitolo usa Wis e dispone di tutte le pose', () => {
  assert.equal(json('levels/clearing').next, level.id);
  assert.equal(level.hero.character, 'wis');
  assert.equal(sight.trigger.gesture, 'sight');
  for (const def of Object.values(enemies)) {
    const poses = def.sprite.poses;
    for (const key of ['idle','attack','weak']) assert.ok(poses[key]);
    for (const p of Object.values(poses)) {
      assert.ok(existsSync(new URL('../public/' + p.image, import.meta.url)), p.image);
      assert.ok(p.foot > 0 && p.foot <= p.size[1]);
    }
  }
});

for (const first of ['roots', 'ruins']) {
  test('Il bivio conserva il percorso completato dopo la ripresa da ' + first, async () => {
    const fork = level.script.find(s => s.id === 'fork');
    const game = { choice: { open({ options }) {
      assert.equal(options.length, 1);
      assert.notEqual(options[0].id, first);
      return 0;
    } } };
    const director = new Director(game, { def: level }, {}, {});
    director.index = director.program.indexOf(fork);
    director.choices.fork = [first];
    await director.step_explore(fork);
    assert.deepEqual(new Set(director.choices.fork), new Set(['roots', 'ruins']));
    const length = director.program.length;
    await director.step_explore(fork);
    assert.equal(director.program.length, length);
  });
}

test('Il Guardiano richiede Vista e massi, poi una breccia nel guscio', () => {
  let active = false;
  const boss = Object.assign(Object.create(Guardian.prototype), {
    targetable: true, phase: 1, state: 'approach', alive: true, health: enemies.guardian.health,
    maxHealth: enemies.guardian.health, vulnerable: 0,
    world: {
      spells: { isActive: id => active && id === 'sight' },
      events: { emit() {} }, fx: { glow: { burst() {} } },
      audio: { play() {} }, camera: { shake() {} },
    },
    center() {}, _summonRocks() {}, die() { this.state = 'dying'; },
  });
  const hit = kind => boss.damage(999, null, kind);
  hit('bolt');
  hit('rock');
  assert.equal(boss.health, 360);
  active = true;
  hit('bolt');
  hit('rock');
  assert.equal(boss.health, 270);
  hit('rock');
  hit('bolt');
  assert.equal(boss.health, 180);
  hit('gust');
  assert.equal(boss.vulnerable, 5);
  hit('bolt');
  assert.equal(boss.state, 'dying');
});
