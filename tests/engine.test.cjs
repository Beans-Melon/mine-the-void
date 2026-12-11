const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const sandbox = vm.createContext({});
for (const file of ['skillTree.js', 'buried.js', 'engine.js']) {
  vm.runInContext(readFileSync(join(__dirname, '..', file), 'utf8'), sandbox);
}
const { MineWorld, WORLD, CELL_COUNT, TREASURE_COUNT, SKILL_NODES, getComputedStats, MAX_AUTO_BALLS, MAX_TOTAL_BALLS, HP_UNITS, TILE_TYPE, BURIED_COUNTS, VOID_RELICS } = vm.runInContext(
  '({ MineWorld, WORLD, CELL_COUNT, TREASURE_COUNT, SKILL_NODES, getComputedStats, MAX_AUTO_BALLS, MAX_TOTAL_BALLS, HP_UNITS, TILE_TYPE, BURIED_COUNTS, VOID_RELICS })', sandbox);

function purchaseJackpot(world) {
  for (const id of ['deep_void_battery', 'deep_void_battery', 'seismic_sonar', 'seismic_sonar',
    'seismic_sonar', 'gravity_well', 'gravity_well', 'golden_jackpot']) assert.ok(world.buy(id));
}

function emptyField(world) {
  for (const row of world.grid) row.fill(0);
  world.treasures.clear();
  world.specialType.fill(0);
  world.relicFor.fill(0);
  world.goldValue.fill(0);
}

test('one continuous 600-by-360 world is solid and generates deterministically', () => {
  const world = new MineWorld();
  world.reset(1337);
  assert.equal(CELL_COUNT, 216000);
  assert.equal(world.health.length, CELL_COUNT);
  assert.ok(world.health.every((value, index) => world.specialType[index] ? value >= 40 && value <= 100 : value === 40));
  assert.equal(world.treasures.size, TREASURE_COUNT + BURIED_COUNTS.vaults);
  const copy = new MineWorld();
  copy.reset(1337);
  assert.deepEqual(copy.health, world.health);
  assert.deepEqual(copy.treasures, world.treasures);
  assert.equal(world.grid[359].buffer, world.health.buffer);
});

test('a shot crosses former field boundaries without reflecting unless it hits a tile', () => {
  const world = new MineWorld();
  emptyField(world);
  const x = WORLD.tile * 60 - 2;
  const y = WORLD.tile * 36 + 2;
  world.fire(0, { x, y }, 0);
  world.advance(.02);
  assert.ok(world.balls[0].x > WORLD.tile * 60);
  assert.equal(world.balls[0].vx, 450);
});

test('Pulse reflects, Nova applies one hit per cell, and Phase loses life once per crossed tile', () => {
  for (const mode of [0, 1, 2]) {
    const world = new MineWorld();
    emptyField(world);
    const col = 15;
    const row = 11;
    for (let y = row - 1; y <= row + 1; y++) world.grid[y].fill(40, col, col + 2);
    world.charge = 30;
    assert.ok(world.fire(mode, { x: col * WORLD.tile - 1, y: (row + .5) * WORLD.tile }, 0));
    const ball = world.balls[0];
    const before = ball.life;
    world.advance(.016);
    assert.equal(world.grid[row][col], [36, 28, 30][mode]);
    assert.equal(world.grid[row - 1][col], mode === 1 ? 32 : 40);
    assert.equal(world.grid[row + 1][col + 1], mode === 1 ? 32 : 40);
    assert.equal(Math.sign(ball.vx), mode === 2 ? 1 : -1);
    assert.ok(Math.abs(ball.life - (before - .016 - (mode === 2 ? .35 : 0))) < .001);
  }
});

test('a fast diagonal Phase shot visits both boundary crossings', () => {
  const world = new MineWorld();
  emptyField(world);
  world.charge = 22;
  world.ranks.velocity_coil = 5;
  world.updateStats();
  world.grid[10][11] = world.grid[11][11] = 40;
  world.fire(2, { x: 164, y: 163 }, Math.PI / 4);
  world.advance(.013);
  assert.equal(world.grid[10][11], 30);
  assert.equal(world.grid[11][11], 30);
  assert.equal(world.speed, 630);
});

test('clearing and treasure awards only occur on the final layer', () => {
  const world = new MineWorld();
  const index = [...world.treasures][0];
  const row = Math.floor(index / WORLD.columns);
  const col = index % WORLD.columns;
  world.grid[row][col] = 8;
  world.mine(col, row, 0);
  assert.equal(world.charge, 0);
  assert.equal(world.points, 0);
  world.mine(col, row, 0);
  world.mine(col, row, 0);
  assert.equal(world.charge, 1);
  assert.equal(world.points, 1);
  assert.equal(world.found, 1);
  assert.equal(world.hitStop, .035);
});

test('wall bounce steers toward the closest remaining tile after 98 percent', () => {
  const world = new MineWorld();
  emptyField(world);
  const row = 2;
  const col = 0;
  world.cleared = world.cleanupStart - 1;
  world.grid[row][col] = world.grid[3][3] = 1;
  world.mine(3, 3, 0);
  assert.equal(world.remaining.size, 1);
  world.fire(0, { x: 1, y: 150 }, Math.PI);
  const ball = world.balls[0];
  world.advance(.01);
  assert.ok(ball.vx > 0 && ball.vy < -40);
  assert.ok(Math.abs(Math.hypot(ball.vx, ball.vy) - 450) < .001);
});

test('sparse save restores partial tile damage, treasure, charge, and upgrades', () => {
  const world = new MineWorld();
  world.reset(42);
  const treasure = [...world.treasures][0];
  const col = treasure % WORLD.columns;
  const row = Math.floor(treasure / WORLD.columns);
  while (world.grid[row][col]) world.mine(col, row, 0);
  const partial = world.health.findIndex((health, index) => index !== treasure && health >= 2);
  world.mine(partial % WORLD.columns, Math.floor(partial / WORLD.columns), 0);
  assert.ok(world.buy('velocity_coil'));
  const saved = world.snapshot();
  assert.equal(saved.damage.length, 8);
  const copy = new MineWorld();
  assert.ok(copy.restore(saved));
  assert.deepEqual(copy.health, world.health);
  assert.equal(copy.cleared, 1);
  assert.equal(copy.found, 1);
  assert.equal(copy.charge, world.charge);
  assert.equal(copy.points, 0);
  assert.ok(Math.abs(copy.speed - 486) < .001);
  assert.equal(copy.restore({ ...saved, damage: saved.damage.subarray(1) }), false);
});

test('clearing the final tile completes the world without replacing it', () => {
  const events = [];
  const world = new MineWorld(event => events.push(event));
  emptyField(world);
  world.cleared = CELL_COUNT - 1;
  world.grid[0][0] = 1;
  world.mine(0, 0, 0);
  world.advance(1);
  assert.equal(world.cleared, CELL_COUNT);
  assert.equal(world.grid[0][0], 0);
  assert.equal(events.at(-1), 'complete');
  assert.equal(world.fire(0, { x: 15, y: 15 }, 0), false);
});

test('cooldown throttles shots, life upgrades extend active balls, and expired balls are removed', () => {
  const world = new MineWorld();
  emptyField(world);
  const origin = { x: 100, y: 100 };
  assert.ok(world.fire(0, origin, 0));
  assert.equal(world.fire(0, origin, 0), false);
  world.points = 3;
  assert.ok(world.buy('velocity_coil'));
  assert.ok(world.buy('velocity_coil'));
  assert.ok(world.buy('superball_alloy'));
  assert.equal(world.balls[0].life, 15);
  world.balls[0].life = .005;
  world.advance(.01);
  assert.equal(world.balls.length, 0);
});

test('the radial web offers 32 skills and refunds progressive Kinetic purchases', () => {
  const world = new MineWorld();
  assert.equal(new Set(SKILL_NODES.map(node => node.branch)).size, 4);
  assert.equal(SKILL_NODES.length, 32);
  world.points = 100;
  assert.equal(world.buy('superball_alloy'), false);
  assert.ok(world.buy('velocity_coil', true));
  assert.equal(world.ranks.velocity_coil, 10);
  assert.equal(world.speed, 810);
  assert.equal(world.points, 58);
  assert.ok(world.buy('superball_alloy'));
  assert.equal(world.respec(), 43);
  assert.equal(world.points, 100);
});

test('expanded-web saves retain original ranks and refund retired skills', () => {
  const world = new MineWorld();
  const saved = world.snapshot();
  saved.version = 5;
  saved.points = 3;
  saved.skillSpent = 45;
  Object.assign(saved.ranks, { velocity_coil: 2, elastic_spin: 3, juggernaut_overdrive: 1, infinite_momentum: 2 });
  assert.ok(world.restore(saved));
  assert.equal(world.ranks.velocity_coil, 2);
  assert.equal(world.points, 45);
  assert.equal(world.respec(), 3);
  assert.equal(world.points, 48);
});

test('version four ranks refund the actual legacy prices', () => {
  const world = new MineWorld();
  const saved = { ...world.snapshot(), version: 4, points: 5, ranks: { ...Object.fromEntries(['velocity_coil', 'superball_alloy', 'ricochet_amplifier', 'perpetual_motion',
    'overclocked_trigger', 'twin_barrel_cursor', 'kinetic_siphon', 'bullet_hell_void', 'capacitor_efficiency',
    'volatile_core', 'quantum_tunneling', 'singularity_reaction', 'deep_void_battery', 'seismic_sonar',
    'gravity_well', 'golden_jackpot'].map(id => [id, 0])), velocity_coil: 2, perpetual_motion: 1 } };
  assert.ok(world.restore(saved));
  assert.equal(world.ranks.perpetual_motion, 1);
  assert.equal(world.respec(), 5);
  assert.equal(world.points, 10);
});

test('legacy saves refund old upgrade costs and new saves preserve skill ranks and extra treasure', () => {
  const world = new MineWorld();
  const legacy = { ...world.snapshot(), version: 1, points: 1, levels: { speed: 2, rate: 1, life: 3 } };
  assert.ok(world.restore(legacy));
  assert.equal(world.points, 11);
  world.points = 100;
  purchaseJackpot(world);
  const saved = world.snapshot();
  assert.ok(world.restore(saved));
  assert.equal(world.ranks.golden_jackpot, 1);
  assert.equal(world.extraTreasures.length, 100);
  assert.equal(world.treasures.size, 400 + BURIED_COUNTS.vaults);
});

test('ricochet charge strips two layers, gold extends life, and only full-sized balls split', () => {
  const world = new MineWorld();
  emptyField(world);
  world.ranks.ricochet_amplifier = 4;
  world.ranks.perpetual_motion = 1;
  world.ranks.superball_alloy = 4;
  world.updateStats();
  world.grid[20][20] = 40;
  world.treasures.add(20 * WORLD.columns + 20);
  const ball = world.makeBall(0, { x: 300, y: 300 }, 0);
  for (let count = 0; count < 7; count++) world.bounce(ball);
  assert.equal(ball.charged, true);
  world.impact(ball, 20, 20);
  assert.equal(ball.charged, false);
  assert.equal(world.grid[20][20], 30);
  assert.equal(ball.life, 26);
  world.balls.push(ball);
  ball.life = .001;
  world.advance(.01);
  assert.equal(world.balls.length, 2);
  assert.ok(world.balls.every(child => child.mini && child.life === 4 &&
    Math.abs(Math.hypot(child.vx, child.vy) - world.speed * 1.25) < .001));
  world.treasures.clear();
  world.grid[20][20] = 0;
  for (const child of world.balls) child.life = .001;
  world.advance(.01);
  assert.equal(world.balls.length, 0);
});

test('Twin-Barrel, held fire, and the 25th-trigger Nova combine with Siphon', () => {
  const world = new MineWorld(() => {}, () => 0);
  emptyField(world);
  world.points = 40;
  for (const id of ['overclocked_trigger', 'overclocked_trigger', 'twin_barrel_cursor', 'twin_barrel_cursor',
    'kinetic_siphon', 'kinetic_siphon', 'bullet_hell_void']) assert.ok(world.buy(id));
  const origin = { x: 900, y: 450 };
  assert.ok(world.fire(0, origin, 0, 3));
  assert.equal(world.balls.length, 3);
  assert.ok(world.balls[0].vy < 0 && world.balls[1].vy === 0 && world.balls[2].vy > 0);
  assert.equal(world.nextShot, 1 / (world.fireRate * 2));
  world.pulseShots = 24;
  world.time = world.nextShot;
  assert.ok(world.fire(0, origin, 0));
  assert.equal(world.balls.length, 4);
  assert.equal(world.balls[3].mode, 1);
  assert.equal(world.charge, 0);
  world.grid[100][100] = 1;
  world.mine(100, 100, 0);
  world.advance(.001);
  assert.equal(world.balls.length, 5);
});

test('Arsenal upgrades change Nova geometry, Phase corridor and Singularity cooldown', () => {
  const world = new MineWorld();
  emptyField(world);
  world.points = 40;
  for (const id of ['capacitor_efficiency', 'capacitor_efficiency', 'volatile_core', 'volatile_core', 'volatile_core',
    'quantum_tunneling', 'quantum_tunneling', 'quantum_tunneling', 'singularity_reaction']) assert.ok(world.buy(id));
  for (let row = 15; row <= 25; row++) world.grid[row].fill(40, 15, 26);
  const nova = world.makeBall(1, { x: 300, y: 300 }, 0);
  world.impact(nova, 20, 20);
  assert.equal(world.grid[20][20], 16);
  assert.equal(world.grid[21][21], 24);
  assert.equal(world.grid[22][22], 32);
  const phase = world.makeBall(2, { x: 300, y: 300 }, 0);
  world.impact(phase, 19, 20, true);
  assert.equal(phase.reactionAt, .5);
  assert.equal(world.grid[23][23], 36);
  assert.equal(world.grid[19][19], 10);
  assert.ok(Math.abs(phase.life - (12 - .35 * .25)) < .001);
  world.impact(phase, 20, 20, true);
  assert.equal(world.grid[23][23], 36);
});

test('armored mining, earlier cleanup, and Golden Jackpot shockwaves work in one world', () => {
  const world = new MineWorld();
  world.points = 40;
  purchaseJackpot(world);
  assert.equal(world.cleanupStart, 194400);
  const center = [...world.treasures].find(index => {
    const row = Math.floor(index / WORLD.columns), col = index % WORLD.columns;
    return row > 3 && col > 3 && row < WORLD.rows - 4 && col < WORLD.columns - 4;
  });
  const col = center % WORLD.columns, row = Math.floor(center / WORLD.columns);
  world.maxHealth[center] = 80;
  world.grid[row][col] = 1;
  world.grid[row + 3][col + 3] = 6;
  world.mine(col, row, 0);
  assert.equal(world.charge, 3);
  world.advance(.04);
  world.advance(.04);
  assert.equal(world.grid[row + 3][col + 3], 2);
});

test('expiry near the active cap admits mini-orbs without exceeding the cap', () => {
  const world = new MineWorld();
  emptyField(world);
  world.ranks.perpetual_motion = 1;
  world.updateStats();
  for (let i = 0; i < MAX_AUTO_BALLS; i++) {
    const ball = world.makeBall(0, { x: 330, y: 210 }, 0);
    ball.life = .001;
    world.balls.push(ball);
  }
  world.advance(.01);
  assert.equal(world.balls.length, MAX_AUTO_BALLS);
  assert.ok(world.balls.every(ball => ball.mini));
});

test('buried placement is stable, spaced by depth, and keeps vault and relic shapes intact', () => {
  const world = new MineWorld();
  world.reset(5039);
  const types = Object.values(TILE_TYPE).map(type => world.specialType.filter(value => value === type).length);
  assert.equal(types[TILE_TYPE.GOLD], 333);
  assert.equal(types[TILE_TYPE.CAPACITOR], 500);
  assert.equal(types[TILE_TYPE.VOLATILE_MINE], 300);
  assert.equal(types[TILE_TYPE.PRISM], 150);
  assert.equal(types[TILE_TYPE.VAULT_WALL], 33 * 8);
  assert.equal(types[TILE_TYPE.RELIC_QUAD], 5 * 4);
  for (let id = 1; id <= 33; id++) {
    const members = [];
    for (let i = 0; i < CELL_COUNT; i++) if (world.vaultFor[i] === id) members.push(i);
    assert.equal(members.length, 9);
    assert.equal(world.goldValue[members[4]], 2);
    assert.equal(members[8] - members[0], 2 * WORLD.columns + 2);
    assert.ok(members.filter((_, idx) => idx !== 4).every(index => world.health[index] >= 70 && world.health[index] <= 100));
  }
  const copy = new MineWorld();
  copy.reset(5039);
  assert.deepEqual(copy.specialType, world.specialType);
  assert.deepEqual(copy.relicFor, world.relicFor);
});

test('capacitors award twenty extra charge and vault cores award two upgrade points', () => {
  const world = new MineWorld();
  const capacitor = world.specialType.indexOf(TILE_TYPE.CAPACITOR);
  const core = world.goldValue.indexOf(2);
  for (const index of [capacitor, core]) {
    const col = index % WORLD.columns, row = Math.floor(index / WORLD.columns);
    const initialPoints = world.points;
    world.mine(col, row, 0, (world.health[index] - 1) / HP_UNITS);
    assert.equal(world.points, initialPoints);
    world.mine(col, row, 0);
    world.mine(col, row, 0);
  }
  assert.equal(world.charge, 27);
  assert.equal(world.points, 2);
  assert.equal(world.found, 1);
});

test('volatile mines damage inner and outer rings and chain after 60 ms, even across a reload', () => {
  const events = [];
  const world = new MineWorld((event, data) => { if (event === 'mine-blast') events.push(data.depth); });
  emptyField(world);
  const first = 25 * WORLD.columns + 25;
  world.specialType[first] = TILE_TYPE.VOLATILE_MINE;
  const row = Math.floor(first / WORLD.columns), col = first % WORLD.columns;
  const direction = col < WORLD.columns - 5 ? 1 : -1;
  const second = first + direction * 2;
  world.specialType[second] = TILE_TYPE.VOLATILE_MINE;
  world.health[first] = world.health[second] = 1;
  world.health[first + direction] = 40;
  world.health[first + direction * 3] = 40;
  world.mine(col, row, 0);
  world.advance(.01);
  assert.deepEqual(events, [0]);
  assert.equal(world.health[first + direction], 20);
  assert.equal(world.health[first + direction * 3], 40);
  world.advance(.059);
  assert.deepEqual(events, [0]);
  world.advance(.002);
  assert.deepEqual(events, [0, 1]);
  assert.equal(world.health[first + direction * 3], 20);

  // A genuine generated mine can be restored while its blast is still queued.
  world.reset(44);
  const pending = world.specialType.indexOf(TILE_TYPE.VOLATILE_MINE);
  world.mine(pending % WORLD.columns, Math.floor(pending / WORLD.columns), 0, 50);
  const snapshot = world.snapshot();
  assert.ok(world.restore(snapshot));
  assert.equal(world.pendingMines.length, 1);
  world.advance(.001);
  assert.equal(world.pendingMines.length, 0);
});

test('prisms count as cleared, split with opposite angles, and enforce cooldown and cap', () => {
  const world = new MineWorld();
  const index = world.specialType.indexOf(TILE_TYPE.PRISM);
  const col = index % WORLD.columns, row = Math.floor(index / WORLD.columns);
  world.mine(col, row, 0, 50);
  assert.equal(world.cleared, 1);
  const origin = { x: col * WORLD.tile + 7.5, y: row * WORLD.tile + 7.5 };
  const pulse = world.makeBall(0, origin, 0);
  pulse.life = 7;
  assert.equal(world.impact(pulse, col, row), 'prism');
  const twin = world.pendingBalls[0];
  assert.ok(pulse.vy > 0 && twin.vy < 0);
  assert.equal(twin.life, 7);
  assert.equal(twin.prismAt, .4);
  assert.equal(world.refract(pulse, col, row), false);
  const nova = world.makeBall(1, origin, 0);
  assert.equal(world.refract(nova, col, row), false);
  world.unlockedRelics.add('harmonic_core');
  assert.equal(world.refract(nova, col, row), true);
  world.time = 1;
  assert.equal(world.refract(nova, col, row), false);
  world.balls.length = MAX_AUTO_BALLS;
  world.pendingBalls.length = 0;
  assert.equal(world.refract(world.makeBall(0, origin, 0), col, row), true);
  assert.equal(world.pendingBalls.length, 0);
});

test('relic quadrants unlock once, persist, and grant passives across new worlds', () => {
  const world = new MineWorld();
  function uncover(id) {
    const order = VOID_RELICS.findIndex(relic => relic.id === id) + 1;
    const indices = Array.from(world.relicFor.entries()).filter(([, value]) => value === order).map(([index]) => index);
    assert.equal(indices.length, 4);
    for (const [offset, index] of indices.entries()) {
      world.mine(index % WORLD.columns, Math.floor(index / WORLD.columns), 0, 50);
      assert.equal(world.unlockedRelics.has(id), offset === indices.length - 1);
    }
  }
  uncover('first_resonance');
  world.cleared = 9;
  const ordinary = world.specialType.indexOf(TILE_TYPE.NONE);
  const charge = world.charge;
  world.damageChargeBuffer = 0;
  world.mine(ordinary % WORLD.columns, Math.floor(ordinary / WORLD.columns), 0, 50);
  assert.equal(world.charge, charge + 4);
  uncover('zero_point_shard');
  assert.equal(world.pendingBalls.length, 3);
  const save = world.snapshot();
  assert.ok(world.restore(save));
  assert.ok(world.unlockedRelics.has('first_resonance'));
  assert.ok(world.unlockedRelics.has('zero_point_shard'));
  world.reset(36);
  assert.equal(world.balls.length, 3);
  assert.equal(world.relicFor.includes(1), false);
  assert.equal(world.relicFor.includes(4), false);
});

test("Architect's Cipher extends both Nova and mine blasts", () => {
  const world = new MineWorld();
  emptyField(world);
  world.unlockedRelics.add('architects_cipher');
  const { tile, columns } = WORLD;
  const nova = world.makeBall(1, { x: 20 * tile, y: 20 * tile }, 0);
  world.grid[20][20] = world.grid[22][22] = 40;
  world.impact(nova, 20, 20);
  assert.equal(world.grid[22][22], 32);
  world.specialType[30 * columns + 30] = TILE_TYPE.VOLATILE_MINE;
  world.grid[30][30] = 1;
  world.grid[33][33] = 40;
  world.mine(30, 30, 0);
  world.advance(.01);
  assert.equal(world.grid[33][33], 28);
});

test('pre-Codex saves reserve old Jackpot gold and preserve partial mining and ranks', () => {
  const world = new MineWorld();
  const reserved = world.specialType.indexOf(TILE_TYPE.PRISM);
  const previousHealth = world.generate(2);
  const ordinary = previousHealth.findIndex((health, index) => health > 1 && !world.specialType[index]);
  const oldRemaining = previousHealth[ordinary] - 1;
  const packed = ordinary * 8 + oldRemaining;
  world.points = 5;
  world.buy('velocity_coil');
  const legacy = { ...world.snapshot(), version: 2, extraTreasures: [reserved], jackpotPlanted: true,
    damage: Uint8Array.of(packed & 255, (packed >>> 8) & 255, packed >>> 16) };
  assert.ok(world.restore(legacy));
  assert.equal(world.health[ordinary], Math.round(oldRemaining * 40 / previousHealth[ordinary]));
  assert.equal(world.specialType[reserved], TILE_TYPE.GOLD);
  assert.equal(world.ranks.velocity_coil, 1);
  const types = world.specialType.slice();
  assert.ok(world.restore(world.snapshot()));
  assert.deepEqual(world.specialType, types);
});

test('Tachyon deals half-point impacts and actual damage alone generates charge', () => {
  const world = new MineWorld();
  emptyField(world);
  world.grid[8][8] = 40;
  const tachyon = world.makeBall(3, { x: 120, y: 120 }, 0);
  assert.equal(tachyon.vx, 1440);
  for (let hit = 0; hit < 19; hit++) {
    tachyon.contact = -1;
    world.impact(tachyon, 8, 8);
  }
  assert.equal(world.grid[8][8], 21);
  assert.equal(world.charge, 0);
  tachyon.contact = -1;
  world.impact(tachyon, 8, 8);
  assert.equal(world.charge, 1);
  world.mine(8, 8, 1, 100);
  assert.equal(world.charge, 3);
  assert.equal(world.damageChargeBuffer, 0);
});

test('Ricochet multiplies direct damage by 2.5 while overflow adds one HP', () => {
  const world = new MineWorld();
  emptyField(world);
  for (const [mode, damage] of [[0, 2], [1, 6], [2, 5], [3, .5]]) {
    const ball = world.makeBall(mode, { x: 120, y: 120 }, 0);
    ball.charged = true;
    ball.bonusDamage = 1;
    world.grid[8][8] = 40;
    world.impact(ball, 8, 8);
    assert.equal(world.grid[8][8], 40 - Math.round((damage * 2.5 + 1) * HP_UNITS));
    assert.equal(ball.bonusDamage, 0);
  }
});

test('automatic overflow grants damage and player fire evicts the shortest-lived Pulse', () => {
  const world = new MineWorld();
  emptyField(world);
  const origin = { x: 120, y: 120 };
  for (let i = 0; i < MAX_AUTO_BALLS; i++) world.balls.push(world.makeBall(0, origin, 0));
  const source = world.balls[0];
  assert.equal(world.queuePulse(origin, 0, false, source), false);
  assert.equal(world.pendingBalls.length, 0);
  assert.equal(source.bonusDamage, 1);
  for (let i = MAX_AUTO_BALLS; i < MAX_TOTAL_BALLS; i++) world.balls.push(world.makeBall(0, origin, 0));
  const shortest = world.balls[120];
  shortest.life = .2;
  assert.ok(world.fire(3, origin, 0));
  assert.equal(world.balls.length, 280);
  assert.ok(!world.balls.includes(shortest));
  assert.equal(world.balls.at(-1).mode, 3);
  assert.equal(world.balls.at(-1).playerSpecial, true);
});

test('an arena full of player specials still accepts a paid shot', () => {
  const world = new MineWorld();
  emptyField(world);
  const origin = { x: 120, y: 120 };
  for (let i = 0; i < MAX_TOTAL_BALLS; i++) {
    const ball = world.makeBall(2, origin, 0);
    ball.playerSpecial = true;
    world.balls.push(ball);
  }
  const shortest = world.balls[47];
  shortest.life = .2;
  world.charge = 12;
  assert.ok(world.fire(1, origin, 0));
  assert.equal(world.balls.length, MAX_TOTAL_BALLS);
  assert.ok(!world.balls.includes(shortest));
  assert.equal(world.balls.at(-1).mode, 1);
});

test('the near-axis edge collision stays within the arena and terminates', () => {
  const world = new MineWorld();
  emptyField(world);
  world.grid[8][599] = 40;
  const ball = world.makeBall(0, { x: 8998, y: 120 - 2 ** -46 }, 0);
  ball.vy = .75 * 2 ** -46 / .01;
  world.stepBall(ball, .01);
  assert.ok(ball.x < WORLD.width);
  world.stepBall(ball, .01);
  assert.ok(ball.vx < 0 && ball.x < WORLD.width);
});

test('Kinetic tier gates count lower-tier spending and Buy max pays progressive prices', () => {
  const w = new MineWorld();
  w.points = 1000;
  assert.ok(w.buy('deep_void_battery', true));
  assert.ok(w.buy('velocity_coil'));
  assert.equal(w.buy('superball_alloy', true), false);
  assert.ok(w.buy('velocity_coil'));
  assert.ok(w.buy('superball_alloy', true));
  assert.ok(w.buy('ricochet_amplifier'));
  assert.equal(w.buy('juggernaut_overdrive'), false);
  for (const id of ['aero_core','terminal_velocity','slipstream_wake','twin_split_trajectory','perpetual_engine','juggernaut_overdrive']) assert.ok(w.buy(id));
  const before = w.points;
  assert.ok(w.buy('infinite_momentum'));
  assert.equal(w.points, before - 10);
  assert.ok(w.buy('infinite_momentum'));
  assert.equal(w.points, before - 23);
  assert.ok(w.respec() > 0);
  assert.equal(w.points, 1000);
});

test('a save with ranks below the new threshold keeps the effects and must meet the gate for new purchases', () => {
  const w = new MineWorld();
  const saved = w.snapshot();
  Object.assign(saved.ranks, { velocity_coil: 1, superball_alloy: 1 });
  saved.points = 8;
  saved.skillSpent = 2;
  assert.ok(w.restore(saved));
  assert.equal(w.lifespan, 15);
  assert.equal(w.buy('superball_alloy', true), false);
  assert.ok(w.buy('velocity_coil'));
  assert.ok(w.buy('superball_alloy', true));
  assert.equal(w.lifespan, 24);
});

test('turrets launch Pulse balls without player input, rotate, and wait at the automatic cap', () => {
  const world = new MineWorld();
  assert.equal(world.toggleTurret(-1), 'invalid');
  assert.equal(world.toggleTurret(100), 'placed');
  world.advance(.016);
  assert.equal(world.balls.length, 1);
  assert.equal(world.balls[0].mode, 0);
  const first = [world.balls[0].vx, world.balls[0].vy];
  world.advance(.49);
  assert.equal(world.balls.length, 1);
  world.advance(.02);
  assert.equal(world.balls.length, 2);
  assert.ok(world.balls[1].vx !== first[0] || world.balls[1].vy !== first[1]);
  world.balls = Array.from({length: MAX_AUTO_BALLS}, () => world.makeBall(0, {x:100,y:100}, 0));
  world.time += 1;
  world.fireTurrets();
  assert.equal(world.pendingBalls.length, 0);
  assert.ok(world.balls.every(ball => ball.bonusDamage === 0));
  assert.equal(world.toggleTurret(100), 'removed');
});

test('turrets respect placement limits and survive saves, while older saves start without them', () => {
  const world = new MineWorld();
  for(let tile = 0; tile < 8; tile++) assert.equal(world.toggleTurret(tile), 'placed');
  assert.equal(world.toggleTurret(8), 'limit');
  const saved = world.snapshot();
  assert.equal(world.restore({...saved, turrets: [0, 0]}), false);
  assert.ok(world.restore(saved));
  assert.equal(world.turrets.size, 8);
  assert.equal(world.toggleTurret(0), 'removed');
  assert.equal(world.toggleTurret(8), 'placed');
  assert.ok(world.restore({...saved, version: 6}));
  assert.equal(world.turrets.size, 0);
  assert.equal(world.toggleTurret(5), 'placed');
  world.reset();
  assert.equal(world.turrets.size, 0);
});

test('Kinetic wall capacitor, clone, Echo, charge and Juggernaut obey combat rules', () => {
  const w = new MineWorld(() => {}, () => 0);
  emptyField(w);
  Object.assign(w.ranks, {wall_capacitor: 1, twin_split_trajectory: 5, kinetic_echo: 1,
    juggernaut_overdrive: 1, ricochet_amplifier: 1});
  w.updateStats();
  const ball = w.makeBall(0, {x: 20, y: 20}, 0);
  ball.bounceCount = 9;
  w.grid[1][1] = 8;
  w.bounce(ball, true, true);
  assert.equal(ball.life, 12.3);
  assert.ok(Math.abs(ball.vx - 495) < .0001);
  assert.equal(w.pendingBalls[0].life, 6.15);
  assert.equal(ball.juggernaut, true);
  assert.equal(ball.charged, true);
  assert.equal(w.impact(ball, 1, 1), 'pierce');
  assert.equal(w.grid[1][1], 0);
  assert.equal(w.kineticEchoes.length, 1);
});

test('Kinetic fission creates bounded three-second shards and does not recurse', () => {
  const w = new MineWorld();
  w.ranks.shard_fission = 5;
  w.updateStats();
  const ball = w.makeBall(0, {x: 900, y: 900}, 0);
  w.expireKineticBall(ball);
  assert.equal(w.pendingBalls.length, 6);
  assert.ok(w.pendingBalls.every(shard => shard.shard && shard.life === 3));
  w.expireKineticBall(w.pendingBalls[0]);
  assert.equal(w.pendingBalls.length, 6);
});
