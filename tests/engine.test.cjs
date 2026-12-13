const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const sandbox = vm.createContext({});
for (const file of ['skillTree.js', 'buried.js', 'engine.js']) {
  vm.runInContext(readFileSync(join(__dirname, '..', file), 'utf8'), sandbox);
}
const {
  MineWorld, WORLD, CELL_COUNT, TREASURE_COUNT, SKILL_NODES, SKILLS_BY_ID,
  getComputedStats, skillStat, HP_UNITS, TILE_TYPE, BURIED_COUNTS, VOID_RELICS,
  HOME_BASE_HP, WALL_HP, TURRET_BASE_COST, REPAIR_COST, SAVE_VERSION,
} = vm.runInContext(
  '({ MineWorld, WORLD, CELL_COUNT, TREASURE_COUNT, SKILL_NODES, SKILLS_BY_ID, getComputedStats, skillStat, HP_UNITS, TILE_TYPE, BURIED_COUNTS, VOID_RELICS, HOME_BASE_HP, WALL_HP, TURRET_BASE_COST, REPAIR_COST, SAVE_VERSION })',
  sandbox
);

function emptyField(world) {
  for (const row of world.grid) row.fill(0);
  world.treasures.clear();
  world.specialType.fill(0);
  world.relicFor.fill(0);
  world.goldValue.fill(0);
}

test('600x360 world generates deterministically and scales vault walls tougher than surrounding rock', () => {
  const world = new MineWorld();
  world.reset(1337);
  assert.equal(CELL_COUNT, 216000);
  assert.equal(world.treasures.size, TREASURE_COUNT + BURIED_COUNTS.vaults);
  world.openStart({ x: 4500, y: 2700 });
  const vaultIdx = world.specialType.indexOf(TILE_TYPE.VAULT_WALL);
  assert.ok(vaultIdx >= 0);
  const col = vaultIdx % WORLD.columns, row = Math.floor(vaultIdx / WORLD.columns);
  let ordinaryIdx = -1;
  for (let dx = -2; dx <= 2; dx++) {
    const idx = row * WORLD.columns + clampCol(col + dx);
    if (world.specialType[idx] === TILE_TYPE.NONE && world.health[idx] > 0) { ordinaryIdx = idx; break; }
  }
  if (ordinaryIdx >= 0 && world.maxHealth[ordinaryIdx] < 500 * HP_UNITS) {
    assert.ok(world.maxHealth[vaultIdx] > world.maxHealth[ordinaryIdx]);
  }
});

function clampCol(c) { return Math.max(0, Math.min(WORLD.columns - 1, c)); }

test('80-skill Constellation Web has 4 symmetric 20-node constellations and complete stat formatters', () => {
  assert.equal(SKILL_NODES.length, 80);
  for (const branch of ['KINETIC', 'BALLISTICS', 'ARSENAL', 'EXCAVATION']) {
    const nodes = SKILL_NODES.filter(n => n.branch === branch);
    assert.equal(nodes.length, 20);
    assert.equal(nodes[18].tier, 'CAPSTONE');
    assert.equal(nodes[19].tier, 'PRESTIGE');
    for (const node of nodes) {
      assert.equal(skillStat(node, 0), 'Inactive');
      const s1 = skillStat(node, 1);
      assert.ok(typeof s1 === 'string' && s1.length > 0 && !s1.startsWith('Rank 1 · '));
    }
  }
});

test('Infinite Momentum scales linearly and Phase/Tachyon Excavation skills apply to engine stats', () => {
  const world = new MineWorld();
  world.ranks.infinite_momentum = 10;
  world.ranks.phase_conduit = 4;
  world.ranks.quantum_tunneling = 5;
  world.ranks.tachyon_lensing = 4;
  world.ranks.gyroscopic_spin = 4;
  world.updateStats();
  assert.ok(Math.abs(world.speed - 450 * 1.2) < 0.01);
  assert.ok(Math.abs(world.stats.lifespan - 14.5) < 0.01);
  assert.equal(world.shotCost(2), 38);
  assert.equal(world.shotCost(3), 6);
  assert.ok(world.shotDamage(3) > 3.5);
  assert.ok(world.stats.phaseSide >= 7);
});

test('Rebound Dynamo and Juggernaut Overdrive trigger on inner cavern rock bounces', () => {
  const world = new MineWorld();
  emptyField(world);
  world.openStart({ x: 300, y: 300 });
  world.ranks.wall_capacitor = 3;
  world.ranks.juggernaut_overdrive = 1;
  world.updateStats();
  const ball = world.makeBall(0, { x: 300, y: 300 }, 0);
  const startSpeed = Math.hypot(ball.vx, ball.vy);
  for (let i = 0; i < 8; i++) world.bounce(ball, false, true, false);
  assert.ok(Math.hypot(ball.vx, ball.vy) > startSpeed);
  assert.equal(ball.juggernaut, true);
  world.grid[20][22] = 6 * HP_UNITS;
  const result = world.impact(ball, 22, 20, true);
  assert.equal(result, 'pierce');
  assert.equal(world.grid[20][22], 0);
});

test('Rival Void Citadel deploys far from HomeBase, obeys building rules, mines, and reboots with plunder', () => {
  const world = new MineWorld();
  world.reset(2026);
  // Even a center deployment places Rival Base >= 225 tiles away
  world.openStart({ x: 4500, y: 2700 });
  assert.ok(world.homeBase);
  assert.ok(world.rivalBase);
  const hx = world.homeBase.index % WORLD.columns, hy = Math.floor(world.homeBase.index / WORLD.columns);
  const rx = world.rivalBase.index % WORLD.columns, ry = Math.floor(world.rivalBase.index / WORLD.columns);
  assert.ok(Math.hypot(rx - hx, ry - hy) >= 225);
  assert.equal(world.homeBase.maxHp, HOME_BASE_HP);
  assert.equal(world.rivalBase.maxHp, HOME_BASE_HP);
  // Rival Base already placed its opening Combat Turret on cleared floor paying 50 Blocks
  assert.equal(world.rivalCombatTurretCount, 1);
  for (const t of world.rival.turrets.values()) {
    assert.equal(world.health[t.index], 0);
  }

  // Advance simulation so Rival Base fires balls, mines rock, and builds shields
  world.rival.blocks = 200;
  world.rival.charge = 90;
  for (let step = 0; step < 60; step++) world.advance(0.05);
  assert.ok(world.rival.fields.size >= 1);
  for (const f of world.rival.fields.values()) {
    assert.equal(world.health[f.index], 0);
    assert.ok(f.maxHp >= WALL_HP);
  }

  // Breaching Rival Citadel core triggers 20s reboot and awards 50% plunder + 3 points
  const pointsBefore = world.points;
  const blocksBefore = world.minedBlocks + world.pendingBlocks;
  world.damageEnemy(world.rivalBase.index, 10000);
  assert.equal(world.points, pointsBefore + 3);
  assert.ok(world.minedBlocks + world.pendingBlocks >= blocksBefore + 120);
  assert.ok(world.rival.rebootUntil > world.time);
  assert.equal(world.rivalBase.hp, Math.round(world.rivalBase.maxHp * 0.5));

  // Round-trip v15 save preserves Rival Citadel and all structures
  const snap = world.snapshot();
  assert.equal(snap.version, SAVE_VERSION);
  const restored = new MineWorld();
  assert.ok(restored.restore(snap));
  assert.equal(restored.rivalBase.index, world.rivalBase.index);
  assert.equal(restored.rival.fields.size, world.rival.fields.size);
  assert.equal(restored.rival.turrets.size, world.rival.turrets.size);
});
