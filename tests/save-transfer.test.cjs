const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const sandbox = vm.createContext({ btoa, atob });
for (const file of ['skillTree.js', 'buried.js', 'engine.js', 'saveTransfer.js']) {
  vm.runInContext(readFileSync(join(__dirname, '..', file), 'utf8'), sandbox);
}
const { MineWorld, WORLD, decodeMineSave, encodeMineSave, MAX_SAVE_FILE } = vm.runInContext(
  '({ MineWorld, WORLD, decodeMineSave, encodeMineSave, MAX_SAVE_FILE })', sandbox);

test('exports and imports damage, charge, skills, relics, and the camera view', () => {
  const world = new MineWorld();
  world.reset(1042);
  const index = world.specialType.indexOf(0);
  world.mine(index % WORLD.columns, Math.floor(index / WORLD.columns), 3, 2.5);
  world.charge = 24;
  world.points = 2;
  world.buy('velocity_coil');
  world.unlockedRelics.add('first_resonance');

  const view = [3980, 2220, .75];
  const text = encodeMineSave(world.snapshot(), view);
  const decoded = decodeMineSave(text);
  const target = new MineWorld();
  assert.ok(target.restore(decoded));
  assert.equal(target.health[index], world.health[index]);
  assert.equal(target.charge, 24);
  assert.equal(target.ranks.velocity_coil, 1);
  assert.ok(target.unlockedRelics.has('first_resonance'));
  assert.deepEqual(Array.from(decoded.view), view);
});

test('invalid and unsupported backups do not replace the active world', () => {
  const world = new MineWorld();
  world.reset(227);
  world.charge = 91;
  assert.equal(decodeMineSave('{oops'), null);
  assert.equal(decodeMineSave('{"damage":"***"}'), null);
  assert.equal(decodeMineSave('x'.repeat(MAX_SAVE_FILE + 1)), null);
  const text = encodeMineSave({ ...world.snapshot(), seed: 99, version: 999 }, []);
  assert.equal(world.restore(decodeMineSave(text)), false);
  assert.equal(world.seed, 227);
  assert.equal(world.charge, 91);
});
