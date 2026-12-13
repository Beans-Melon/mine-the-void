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

test('Rival Void Citadel and Enemy Outposts share exact Void unit damage, terrain scaling, player limits, and aggressive fortress building', () => {
  const events = [];
  const world = new MineWorld((ev, data) => events.push({ ev, data }));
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

  // 1. Symmetric Void HP around both bases (~30 HP first ring, no 480 HP penalty around Rival)
  const homeRingIdx = hy * WORLD.columns + (hx + 2);
  const rivalRingIdx = ry * WORLD.columns + (rx + 2);
  if (world.specialType[homeRingIdx] === TILE_TYPE.NONE && world.specialType[rivalRingIdx] === TILE_TYPE.NONE) {
    assert.equal(world.maxHealth[homeRingIdx], 30 * HP_UNITS);
    assert.equal(world.maxHealth[rivalRingIdx], 30 * HP_UNITS);
  }

  // 2. Exact same starting limitation as player: 3x3 breach resources (<= 9 Blocks, 0 pre-built cheat turrets, 1 slot)
  assert.ok(world.rival.blocks <= 9);
  assert.equal(world.rivalCombatTurretCount, 0);
  assert.equal(world.rivalTurretLimit, 1);

  // 3. Exact same Unit Damage effect on Voids for Rival balls AND wild Enemy Outpost hostiles
  const testRockIdx = ry * WORLD.columns + (rx + 2);
  world.specialType[testRockIdx] = TILE_TYPE.NONE;
  world.armored[testRockIdx] = 0;
  world.health[testRockIdx] = world.maxHealth[testRockIdx] = 40 * HP_UNITS;
  const rBall = world.makeRivalBall(0, { x: (rx + 1.5) * WORLD.tile, y: (ry + .5) * WORLD.tile }, 0);
  world.impactRival(rBall, rx + 2, ry, true);
  assert.equal(world.health[testRockIdx], (40 - 2) * HP_UNITS, 'Rival Pulse deals exact 2.0 unit damage');

  // Wild Enemy Outpost hostile orb launched from cleared floor (rx + 1.6) also deals 2.0 unit damage on bounce
  world.hostiles.push({
    x: (rx + 1.6) * WORLD.tile, y: (ry + .5) * WORLD.tile,
    vx: 250, vy: 0, life: 5, contact: -1,
  });
  world.updateDefense(0.05);
  assert.equal(world.health[testRockIdx], (38 - 2) * HP_UNITS, 'Wild hostile shot deals exact 2.0 unit damage to Void');

  // 4. Aggressive Fortress Building under exact player limits (500-tile 2nd turret unlock, skills, shields, repair turret)
  for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
    const idx = (ry + dy) * WORLD.columns + (rx + dx);
    if (world.health[idx] && !world.treasures.has(idx) && !world.relicFor[idx]) {
      world.health[idx] = 0;
      world.cleared++;
      world.rival.cleared++;
    }
  }
  world.rival.cleared = 600; // Crosses player TURRET_UNLOCKS[0] === 500 -> 2 turret slots
  assert.equal(world.rivalTurretLimit, 2);
  world.rival.points = 12;
  world.rival.blocks = 650;
  world.rival.charge = 160;
  for (let step = 0; step < 30; step++) world.advance(0.1);

  assert.ok(world.rival.skillSpent > 0, 'Rival invested earned points into Skill Web');
  assert.ok(world.rivalCombatTurretCount >= 2, 'Rival filled unlocked Combat Turret slots');
  assert.ok(world.rival.fields.size >= 6, 'Rival built connected Force Field bastion');
  assert.ok([...world.rival.turrets.values()].some(t => t.repair), 'Rival deployed Repair Turret');
  assert.ok([...world.rival.turrets.values()].some(t => !t.repair && t.mode !== 0), 'Rival specialized turret mode for 50 Charge');
  for (const s of [...world.rival.fields.values(), ...world.rival.turrets.values()]) {
    assert.equal(world.health[s.index], 0);
    assert.ok(world.isRivalLinkedStructure(s.index), 'Rival structures form an edge-connected fortress');
  }

  // 5. Breaching Rival Citadel core triggers 15s reboot and awards plunder + 3 points (+ vaulted gold)
  world.rival.vaultedGold = 2;
  const pointsBefore = world.points;
  const blocksBefore = world.minedBlocks + world.pendingBlocks;
  world.damageEnemy(world.rivalBase.index, 20000);
  assert.equal(world.points, pointsBefore + 5);
  assert.ok(world.minedBlocks + world.pendingBlocks >= blocksBefore + 120);
  assert.ok(world.rival.rebootUntil > world.time);
  assert.equal(world.rivalBase.hp, Math.round(world.rivalBase.maxHp * 0.5));

  // 6. Round-trip v16 save preserves Rival Citadel, skills, shields, and turrets
  const snap = world.snapshot();
  assert.equal(snap.version, SAVE_VERSION);
  const restored = new MineWorld();
  assert.ok(restored.restore(snap));
  assert.equal(restored.rivalBase.index, world.rivalBase.index);
  assert.equal(restored.rival.skillSpent, world.rival.skillSpent);
  assert.equal(restored.rival.fields.size, world.rival.fields.size);
  assert.equal(restored.rival.turrets.size, world.rival.turrets.size);
});
