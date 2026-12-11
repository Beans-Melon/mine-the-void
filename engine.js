'use strict';

const WORLD = Object.freeze({ width: 9000, height: 5400, columns: 600, rows: 360, tile: 15 });
const CELL_COUNT = WORLD.columns * WORLD.rows;
const MAX_AUTO_BALLS = 200;
const MAX_TOTAL_BALLS = 280;
const STANDARD_HP = 20;
const HP_UNITS = 2;
const SAVE_VERSION = 8;
const MAX_KINETIC_SPEED = 4800;
const MAX_KINETIC_ECHOES = 96;
const MAX_TURRETS = 8;
const TURRET_INTERVAL = .5;
const TURRET_SWEEP = Math.PI * (3 - Math.sqrt(5));
const AUTO_MODES = [0, 1, 3];
const NEIGHBORS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
const TREASURE_COUNT = 300;
const SHOTS = [
  { name: 'Pulse', cost: 0, color: '#38F6FF', damage: 2 },
  { name: 'Nova', cost: 12, color: '#FF47A3', damage: 6 },
  { name: 'Phase', cost: 22, color: '#2EE59D', damage: 5 },
  { name: 'Tachyon', cost: 0, color: '#A984FF', damage: .5, speedMultiplier: 3.2 },
];
const PULSE_SPREAD = [[0], [-5, 5], [-7, 0, 7]];
function novaDamage(rank, dx, dy) {
  const x = Math.abs(dx);
  const y = Math.abs(dy);
  if (Math.max(x, y) > 2) return 0;
  if (!x && !y) return SHOTS[1].damage * (rank ? 2 : 1);
  if (rank === 3) return Math.max(x, y) <= 1 ? 8 : 4;
  return Math.max(x, y) <= 1 || (rank === 2 && (!x || !y)) ? 4 : 0;
}

function expandedNovaDamage(rank, dx, dy, expanded) {
  const damage = novaDamage(rank, dx, dy);
  if (damage || !expanded) return damage;
  const trim = value => Math.sign(value) * Math.max(0, Math.abs(value) - expanded);
  const x = trim(dx);
  const y = trim(dy);
  return novaDamage(rank, x, y) ? 4 : 0;
}

const GOLD = '#FFD166';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

class MineWorld {
  constructor(onEvent = () => {}, random = Math.random) {
    this.onEvent = onEvent;
    this.randomSeed = random;
    this.health = new Uint8Array(CELL_COUNT);
    this.grid = Array.from({ length: WORLD.rows }, (_, row) =>
      this.health.subarray(row * WORLD.columns, (row + 1) * WORLD.columns));
    this.maxHealth = new Uint8Array(CELL_COUNT);
    this.tileColors = new Uint32Array(CELL_COUNT);
    this.specialType = new Uint8Array(CELL_COUNT);
    this.relicFor = new Uint8Array(CELL_COUNT);
    this.vaultFor = new Uint8Array(CELL_COUNT);
    this.goldValue = new Uint8Array(CELL_COUNT);
    this.relicRemaining = new Uint8Array(VOID_RELICS.length);
    this.unlockedRelics = new Set();
    this.treasures = new Set();
    this.remaining = new Set();
    this.balls = [];
    this.pendingBalls = [];
    this.novaZones = new Map();
    this.pendingShockwaves = [];
    this.pendingMines = [];
    this.seedBursts = [];
    this.autoTime = [0, 0, 0];
    this.reset();
  }

  get speed() { return this.stats.speed; }
  get fireRate() { return this.stats.fireRate; }
  get lifespan() { return this.stats.lifespan; }
  get cleanupStart() { return Math.ceil(CELL_COUNT * this.stats.homingThreshold); }

  shotCost(mode) {
    return mode === 1 ? this.stats.novaCost : mode === 2 ? this.stats.phaseCost : 0;
  }

  clearTransient() {
    this.balls.length = this.pendingBalls.length = this.pendingShockwaves.length = this.pendingMines.length = 0;
    this.novaZones.clear();
    this.kineticEchoes = [];
    this.kineticBounces = 0;
    this.seedBursts.length = 0;
    this.autoTime.fill(0);
    this.launchOrigin = null;
    this.spawnOccupancy = null;
    this.time = this.nextShot = 0;
  }

  reset(seed = Math.floor(this.randomSeed() * 0x100000000)) {
    this.seed = seed >>> 0;
    this.charge = this.points = this.pulseShots = this.damageChargeBuffer = 0;
    this.ranks = emptyRanks();
    this.skillSpent = 0;
    this.openingUsed = false;
    this.stats = computeSkillModifiers(this.ranks);
    this.extraTreasures = [];
    this.turrets = new Map();
    this.legacyGold = [];
    this.relicsAtStart = new Set(this.unlockedRelics);
    this.jackpotPlanted = false;
    this.clearTransient();
    this.generate();
    if (this.unlockedRelics.has('zero_point_shard')) {
      this.launchShard();
      this.balls.push(...this.pendingBalls.splice(0));
    }
    this.onEvent('world');
  }

  generate(previousVersion = 0) {
    this.cleared = this.found = 0;
    this.hitStop = 0;
    this.remaining.clear();
    this.treasures.clear();
    let seed = this.seed;
    const random = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let value = Math.imul(seed ^ seed >>> 15, seed | 1);
      value ^= value + Math.imul(value ^ value >>> 7, value | 61);
      return ((value ^ value >>> 14) >>> 0) / 0x100000000;
    };
    const phase = random() * Math.PI * 2;
    for (let row = 0; row < WORLD.rows; row++) {
      for (let col = 0; col < WORLD.columns; col++) {
        const index = row * WORLD.columns + col;
        const distance = Math.hypot((col - WORLD.columns / 2) / WORLD.columns,
          (row - WORLD.rows / 2) / WORLD.rows);
        const depth = Math.min(1, distance * 1.55);
        const roll = random();
        const health = 1 + Number(roll >= .58 - depth * .5) +
          Number(roll >= .92 - depth * .62) + Number(roll >= .99 - depth * .39);
        this.health[index] = this.maxHealth[index] = health;
        const band = Math.abs((col - WORLD.columns / 2) * .72) + Math.abs((row - WORLD.rows / 2) * 1.16);
        const hue = (col * .91 - row * .61 + phase * 29 + 38 * Math.sin(band * .08 + phase) + 720) % 360;
        const light = Math.round(140 + 34 * Math.cos(band * .23 + phase));
        const sector = hue / 60;
        const secondary = Math.round(light * (1 - Math.abs(sector % 2 - 1)));
        const red = sector < 1 || sector >= 5 ? light : sector < 2 || sector >= 4 ? secondary : 0;
        const green = sector >= 1 && sector < 3 ? light : sector < 1 || sector < 4 && sector >= 3 ? secondary : 0;
        const blue = sector >= 3 && sector < 5 ? light : sector >= 2 ? secondary : 0;
        this.tileColors[index] = ((red + 18) << 16) | ((green + 18) << 8) | (blue + 18);
      }
    }
    while (this.treasures.size < TREASURE_COUNT) {
      const col = Math.floor(random() * WORLD.columns);
      const row = Math.floor(random() * WORLD.rows);
      let nearby = false;
      for (let y = Math.max(0, row - 2); y <= Math.min(WORLD.rows - 1, row + 2); y++) {
        for (let x = Math.max(0, col - 2); x <= Math.min(WORLD.columns - 1, col + 2); x++) {
          nearby ||= this.treasures.has(y * WORLD.columns + x);
        }
      }
      if (nearby) continue;
      const index = row * WORLD.columns + col;
      this.treasures.add(index);
      this.health[index] = this.maxHealth[index] = Math.max(2, this.health[index]);
      if (Math.hypot(col - WORLD.columns / 2, row - WORLD.rows / 2) < 150) continue;
      for (let y = Math.max(0, row - 1); y <= Math.min(WORLD.rows - 1, row + 1); y++) {
        for (let x = Math.max(0, col - 1); x <= Math.min(WORLD.columns - 1, col + 1); x++) {
          const neighbor = y * WORLD.columns + x;
          this.health[neighbor] = this.maxHealth[neighbor] = 5;
        }
      }
    }
    let oldHealth = previousVersion && previousVersion < 3 ? this.maxHealth.slice() : null;
    generateBuried(this);
    if (previousVersion === 3) oldHealth = this.maxHealth.slice();
    for (let index = 0; index < CELL_COUNT; index++) {
      const type = this.specialType[index];
      let hp = STANDARD_HP;
      if (type === TILE_TYPE.VAULT_WALL) {
        const depth = Math.max(Math.abs((index % WORLD.columns + .5) / WORLD.columns * 2 - 1),
          Math.abs((Math.floor(index / WORLD.columns) + .5) / WORLD.rows * 2 - 1));
        hp = 35 + Math.round(clamp((depth - .28) / .71, 0, 1) * 15);
      } else if (this.goldValue[index] === 2) {
        hp = 30;
      } else if (type === TILE_TYPE.RELIC_QUAD) {
        hp = this.maxHealth[index] >= 5 ? 28 : 24;
      } else if (type !== TILE_TYPE.NONE && type !== TILE_TYPE.GOLD) {
        hp = this.maxHealth[index] > STANDARD_HP * HP_UNITS ? 26 : 22;
      }
      this.health[index] = this.maxHealth[index] = hp * HP_UNITS;
    }
    return oldHealth;
  }

  launchShard() {
    const origin = { x: WORLD.width / 2, y: WORLD.height / 2 };
    for (const angle of [-Math.PI / 2, Math.PI / 6, Math.PI * 5 / 6]) this.queuePulse(origin, angle);
  }

  trackRemaining() {
    for (let index = 0; index < CELL_COUNT; index++) {
      if (this.health[index]) this.remaining.add(index);
    }
  }

  snapshot() {
    const damage = [];
    for (let index = 0; index < CELL_COUNT; index++) {
      const health = this.health[index];
      if (health === this.maxHealth[index]) continue;
      const value = index * 128 + health;
      damage.push(value & 255, (value >>> 8) & 255, (value >>> 16) & 255, value >>> 24);
    }
    return { version: SAVE_VERSION, damageChargeBuffer: this.damageChargeBuffer, seed: this.seed, charge: this.charge, points: this.points, pulseShots: this.pulseShots,
      ranks: { ...this.ranks }, skillSpent: this.skillSpent, openingUsed: this.openingUsed, extraTreasures: [...this.extraTreasures], jackpotPlanted: this.jackpotPlanted,
      unlockedRelics: [...this.unlockedRelics], relicsAtStart: [...this.relicsAtStart],
      legacyGold: [...this.legacyGold], pendingMines: this.pendingMines.map(mine =>
        ({ index: mine.index, depth: mine.depth, delay: Math.max(0, mine.at - this.time) })),
      turrets: [...this.turrets.keys()], damage: new Uint8Array(damage) };
  }

  restore(data) {
    const deep = data?.version >= 4;
    const stride = deep ? 4 : 3;
    const shift = deep ? 7 : 3;
    const mask = (1 << shift) - 1;
    const packedAt = offset => data.damage[offset] + data.damage[offset + 1] * 256 +
      data.damage[offset + 2] * 65536 + (deep ? data.damage[offset + 3] * 16777216 : 0);
    if (![1, 2, 3, 4, 5, 6, 7, SAVE_VERSION].includes(data?.version) || !Number.isInteger(data.seed) || data.seed < 0 || data.seed > 0xffffffff ||
        ![data.charge, data.points].every(value => Number.isSafeInteger(value) && value >= 0) ||
        !(data.damage instanceof Uint8Array) || data.damage.length % stride !== 0 ||
        data.damage.length > CELL_COUNT * stride || (deep && (!Number.isInteger(data.damageChargeBuffer) ||
          data.damageChargeBuffer < 0 || data.damageChargeBuffer >= 10 * HP_UNITS))) return false;

    if (data.version >= 7 && (!Array.isArray(data.turrets) || data.turrets.length > MAX_TURRETS ||
        data.turrets.some(index => !Number.isInteger(index) || index < 0 || index >= CELL_COUNT) ||
        new Set(data.turrets).size !== data.turrets.length)) return false;

    const legacy = data.version === 1;
    if (legacy && (!data.levels || !['speed', 'rate', 'life'].every(type =>
      Number.isInteger(data.levels[type]) && data.levels[type] >= 0 && data.levels[type] <= 12))) return false;
    if (data.version >= 5 && (!Number.isSafeInteger(data.skillSpent) || data.skillSpent < 0 ||
        !Number.isSafeInteger(data.points + data.skillSpent) || typeof data.openingUsed !== 'boolean')) return false;
    if (!legacy && (!validRanks(data.ranks, data.version < SAVE_VERSION) ||
        !Number.isSafeInteger(data.pulseShots) || data.pulseShots < 0 ||
        typeof data.jackpotPlanted !== 'boolean' || !Array.isArray(data.extraTreasures) ||
        data.extraTreasures.length > 100 || new Set(data.extraTreasures).size !== data.extraTreasures.length ||
        data.extraTreasures.some(index => !Number.isInteger(index) || index < 0 || index >= CELL_COUNT))) return false;

    const current = data.version >= 3;
    const validIds = list => Array.isArray(list) && list.length <= VOID_RELICS.length &&
      list.every(id => RELIC_IDS.has(id));
    if (current && (!validIds(data.unlockedRelics) || !validIds(data.relicsAtStart) ||
        data.relicsAtStart.some(id => !data.unlockedRelics.includes(id)) ||
        !Array.isArray(data.legacyGold) || data.legacyGold.length > 100 ||
        data.legacyGold.some(index => !data.extraTreasures.includes(index)) ||
        !Array.isArray(data.pendingMines) || data.pendingMines.length > BURIED_COUNTS.mines ||
        data.pendingMines.some(mine => !mine || !Number.isInteger(mine.index) || mine.index < 0 ||
          mine.index >= CELL_COUNT || !Number.isInteger(mine.depth) || mine.depth < 0 ||
          mine.depth > BURIED_COUNTS.mines || !Number.isFinite(mine.delay) || mine.delay < 0 || mine.delay > .061) ||
        new Set(data.pendingMines.map(mine => mine.index)).size !== data.pendingMines.length)) return false;

    let previous = -1;
    for (let offset = 0; offset < data.damage.length; offset += stride) {
      const value = packedAt(offset);
      const index = value >>> shift;
      if (index <= previous || index >= CELL_COUNT || (value & mask) > (deep ? 100 : current ? 7 : 4)) return false;
      previous = index;
    }

    this.seed = data.seed;
    this.unlockedRelics = new Set(current ? data.unlockedRelics : []);
    this.relicsAtStart = new Set(current ? data.relicsAtStart : []);
    this.legacyGold = current ? [...data.legacyGold] : legacy ? [] : [...data.extraTreasures];
    const oldHealth = this.generate(deep ? 0 : data.version);
    this.jackpotPlanted = legacy ? false : data.jackpotPlanted;
    this.extraTreasures = legacy ? [] : data.extraTreasures.filter(index => !this.treasures.has(index));
    for (const index of this.extraTreasures) {
      this.treasures.add(index);
      this.specialType[index] = TILE_TYPE.GOLD;
      this.goldValue[index] = 1;
    }
    for (let offset = 0; offset < data.damage.length; offset += stride) {
      const value = packedAt(offset);
      const index = value >>> shift;
      const saved = value & mask;
      const maxHealth = this.maxHealth[index];
      const health = deep || !saved ? Math.min(saved, maxHealth)
        : clamp(Math.round(saved * maxHealth / oldHealth[index]), 1, maxHealth - 1);
      this.health[index] = health;
      if (!health) {
        this.cleared++;
        if (this.treasures.has(index)) this.found++;
        if (this.relicFor[index]) this.relicRemaining[this.relicFor[index] - 1]--;
      }
    }
    this.charge = data.charge;
    this.damageChargeBuffer = deep ? data.damageChargeBuffer : 0;
    const refund = legacy
      ? ['speed', 'rate', 'life'].reduce((total, type) => {
        const level = data.levels[type];
        return total + level * (level + 1) / 2;
      }, 0)
      : 0;
    this.points = data.points + refund;
    this.pulseShots = legacy ? 0 : data.pulseShots;
    this.ranks = legacy ? emptyRanks() : Object.fromEntries(
      Object.keys(emptyRanks()).map(id => [id, data.version === 5 && !Object.hasOwn(LEGACY_SKILLS, id) ? 0 : data.ranks[id] ?? 0]));
    const retiredRefund = data.version === 5 ? refundRetiredSkills(data.ranks, data.skillSpent) : 0;
    this.points += retiredRefund;
    this.skillSpent = legacy ? 0 : data.version >= 5 ? data.skillSpent - retiredRefund :
      Object.entries(LEGACY_SKILLS).reduce((sum, [id, [, cost]]) => sum + this.ranks[id] * cost, 0);
    this.openingUsed = data.version >= 5 ? data.openingUsed : this.cleared > 0;
    this.stats = computeSkillModifiers(this.ranks);
    this.clearTransient();
    this.turrets = new Map((data.version >= 7 ? data.turrets : [])
      .map(index => [index, this.createTurret(index)]));
    if (current) {
      for (const mine of data.pendingMines) {
        if (!this.health[mine.index] && this.specialType[mine.index] === TILE_TYPE.VOLATILE_MINE) {
          this.pendingMines.push({ index: mine.index, depth: mine.depth, at: mine.delay });
        }
      }
    }
    for (const [id, relic] of VOID_RELICS.entries()) {
      if (!this.relicsAtStart.has(relic.id) && !this.relicRemaining[id]) this.unlockedRelics.add(relic.id);
    }
    if (this.cleared >= this.cleanupStart) this.trackRemaining();
    this.onEvent('world');
    return true;
  }

  speedFor(stats, mode, mini) {
    return stats.speed * (mode === 3 ? stats.tachyonSpeed : 1) * (mini ? stats.miniSpeed : 1);
  }

  lifeFor(stats, mode, mini) {
    return mini ? stats.miniLife : stats.lifespan + (mode === 3 ? stats.tachyonLife : mode === 2 ? stats.phaseLife : 0);
  }

  updateStats() {
    const previous = this.stats;
    this.stats = computeSkillModifiers(this.ranks);
    for (const ball of [...this.balls, ...this.pendingBalls]) {
      const ratio = this.speedFor(this.stats, ball.mode, ball.mini) / this.speedFor(previous, ball.mode, ball.mini);
      ball.vx *= ratio;
      ball.vy *= ratio;
      if (!ball.shard) ball.life = Math.max(0, ball.life + this.lifeFor(this.stats, ball.mode, ball.mini) -
        this.lifeFor(previous, ball.mode, ball.mini));
      if (!this.stats.kinetic.juggernaut_overdrive) ball.juggernaut = false;
      if (!this.stats.kinetic.hyper_elasticity) ball.kineticStacks = 0;
      if (!this.stats.kinetic.pinball_bumper) ball.pinball = 0;
      if (!this.stats.ricochetInterval && !this.stats.wallCharge) ball.charged = false;
    }
    this.remaining.clear();
    if (this.cleared >= this.cleanupStart) this.trackRemaining();
  }

  buy(id, bulk = false) {
    if (!skillCost(id, this.ranks, this.points).available) return false;
    const { count, spent } = affordableRanks(SKILLS_BY_ID[id], this.ranks[id], this.points, bulk);
    if (!count) return false;
    this.points -= spent;
    this.skillSpent += spent;
    this.ranks[id] += count;
    this.updateStats();
    if (id === 'golden_jackpot' && !this.jackpotPlanted) {
      this.jackpotPlanted = true;
      let index = this.seed % CELL_COUNT;
      // The stride is coprime with 216,000, so this visits every tile once.
      for (let visited = 0; visited < CELL_COUNT && this.extraTreasures.length < 100; visited++) {
        if (this.health[index] && this.specialType[index] === TILE_TYPE.NONE) {
          this.treasures.add(index);
          this.specialType[index] = TILE_TYPE.GOLD;
          this.goldValue[index] = 1;
          this.extraTreasures.push(index);
        }
        index = (index + 7919) % CELL_COUNT;
      }
    }
    this.onEvent('upgrade');
    return true;
  }

  respec() {
    const refund = this.skillSpent;
    if (!refund) return 0;
    this.skillSpent = 0;
    this.ranks = emptyRanks();
    this.points += refund;
    this.updateStats();
    this.nextShot = this.time;
    this.onEvent('respec');
    return refund;
  }

  makeBall(mode, origin, angle, mini = false) {
    const speed = Math.min(MAX_KINETIC_SPEED, this.speedFor(this.stats, mode, mini));
    return {
      x: clamp(origin.x, 0, WORLD.width - .001), y: clamp(origin.y, 0, WORLD.height - .001),
      vx: speed * Math.cos(angle), vy: speed * Math.sin(angle), mode, mini, bonusDamage: 0, playerSpecial: false,
      life: this.lifeFor(this.stats, mode, mini), skillAt: 0, prismAt: 0, hasPrismSplit: false, bounceCount: 0, charged: false, reactionAt: 0,
      kineticStacks: 0, pinball: 0, wakeTime: 0, juggernaut: false, shard: false, contact: -1, trail: new Float32Array(16), trailCount: 0, trailHead: 0,
    };
  }

  queueAutoBall(source, createBall) {
    if (this.cleared === CELL_COUNT) return false;
    if ((this.spawnOccupancy ?? this.balls.length) + this.pendingBalls.length >= MAX_AUTO_BALLS) {
      const recipient = source?.life > 0 ? source : this.balls.find(ball => ball.life > 0)
        ?? this.pendingBalls.find(ball => ball.life > 0);
      if (recipient) recipient.bonusDamage += this.stats.capBonus;
      return false;
    }
    this.pendingBalls.push(createBall());
    return true;
  }

  queuePulse(origin, angle, mini = false, source = null) {
    return this.queueAutoBall(source, () => this.makeBall(0, origin, angle, mini));
  }

  createTurret(index) {
    return {
      x: (index % WORLD.columns + .5) * WORLD.tile,
      y: (Math.floor(index / WORLD.columns) + .5) * WORLD.tile,
      angle: index * TURRET_SWEEP % (Math.PI * 2),
      nextShot: this.time,
    };
  }

  toggleTurret(index) {
    if (!Number.isInteger(index) || index < 0 || index >= CELL_COUNT) return 'invalid';
    if (this.turrets.delete(index)) {
      this.onEvent('turret');
      return 'removed';
    }
    if (this.cleared === CELL_COUNT) return 'complete';
    if (this.turrets.size >= MAX_TURRETS) return 'limit';
    this.turrets.set(index, this.createTurret(index));
    this.onEvent('turret');
    return 'placed';
  }

  fireTurrets() {
    if (this.cleared === CELL_COUNT) return;
    for (const turret of this.turrets.values()) {
      if (turret.nextShot > this.time) continue;
      turret.nextShot = this.time + TURRET_INTERVAL;
      // Persistent placements wait at the cap instead of banking overflow damage.
      if (this.balls.length + this.pendingBalls.length >= MAX_AUTO_BALLS) continue;
      this.queuePulse(turret, turret.angle);
      turret.angle = (turret.angle + TURRET_SWEEP) % (Math.PI * 2);
    }
  }

  makeShotRoom() {
    if (this.balls.length + this.pendingBalls.length < MAX_TOTAL_BALLS) return;
    let victim = 0;
    let priority = Infinity;
    let life = Infinity;
    for (let index = 0; index < this.balls.length; index++) {
      const ball = this.balls[index];
      const tier = ball.playerSpecial ? 2 : ball.mode === 0 ? 0 : 1;
      if (tier < priority || (tier === priority && ball.life < life)) {
        victim = index;
        priority = tier;
        life = ball.life;
      }
    }
    this.balls.splice(victim, 1);
  }

  fire(mode, origin, angle, holdSeconds = 0) {
    const cost = this.shotCost(mode);
    if (!SHOTS[mode] || this.cleared === CELL_COUNT || this.time < this.nextShot ||
        this.hitStop || this.charge < cost) return false;
    const capstone = this.stats.bulletHell;
    const actualMode = mode === 0 && capstone && (this.pulseShots + 1) % 25 === 0 ? 1 : mode;
    const spread = PULSE_SPREAD[actualMode === 0 ? this.stats.twinRank : 0];
    if (mode === 0) this.pulseShots++;
    this.charge -= cost;
    const ramp = capstone ? 1 + clamp(holdSeconds, 0, 3) / 3 : 1;
    this.nextShot = this.time + 1 / (this.fireRate * ramp);
    for (const degrees of spread) {
      this.makeShotRoom();
      const ball = this.makeBall(actualMode, origin, angle + degrees * Math.PI / 180);
      ball.playerSpecial = actualMode !== 0;
      this.balls.push(ball);
    }
    this.launchOrigin = { x: origin.x, y: origin.y, angle };
    if (!this.openingUsed) {
      this.openingUsed = true;
      for (let index = 0; index < this.stats.opening; index++) {
        this.queuePulse(origin, angle + (index - (this.stats.opening - 1) / 2) * .16);
      }
    }
    this.onEvent('shot', { mode: actualMode });
    return true;
  }

  mine(col, row, mode, damage = SHOTS[mode].damage, chain = -1, source = null) {
    if (col < 0 || col >= WORLD.columns || row < 0 || row >= WORLD.rows || !this.grid[row][col]) return false;
    const index = row * WORLD.columns + col;
    const previous = this.health[index];
    const dealt = Math.min(previous, Math.round(damage * HP_UNITS));
    if (!Number.isFinite(dealt) || dealt <= 0) return false;
    const health = this.health[index] = previous - dealt;
    this.damageChargeBuffer += dealt;
    this.charge += Math.floor(this.damageChargeBuffer / (10 * HP_UNITS));
    this.damageChargeBuffer %= 10 * HP_UNITS;
    const treasure = !health && this.treasures.has(index);
    const goldValue = treasure ? this.goldValue[index] || 1 : 0;
    const type = this.specialType[index];
    if (!health) {
      if (source && this.stats.kinetic.momentum_conservation) {
        this.restoreKineticLife(source, .15 * this.stats.kinetic.momentum_conservation);
        this.kineticFX('siphon', source, col, row);
      }
      const yieldBonus = this.stats.chargeYield;
      this.charge += 1 + (this.maxHealth[index] > STANDARD_HP * HP_UNITS ? this.stats.battery : 0) +
        Math.floor(yieldBonus) + Number(this.roll(yieldBonus % 1));
      this.cleared++;
      if (this.cleared % 10 === 0 && this.unlockedRelics.has('first_resonance')) this.charge++;
      if (type === TILE_TYPE.CAPACITOR) {
        this.charge += 20;
        this.onEvent('capacitor', { col, row });
      } else if (type === TILE_TYPE.VOLATILE_MINE) {
        this.pendingMines.push({ index, depth: chain + 1, at: this.time + (chain >= 0 ? .06 : 0) });
      } else if (type === TILE_TYPE.RELIC_QUAD) {
        const id = this.relicFor[index] - 1;
        const relic = VOID_RELICS[id];
        if (--this.relicRemaining[id] === 0 && !this.unlockedRelics.has(relic.id)) {
          this.unlockedRelics.add(relic.id);
          if (relic.id === 'zero_point_shard') this.launchShard();
          this.onEvent('relic', { col, row, relic });
        }
      }
      const threshold = this.cleanupStart;
      if (this.cleared === threshold) {
        this.trackRemaining();
      } else if (this.cleared > threshold) {
        this.remaining.delete(index);
      }
      if (treasure) {
        this.points += goldValue + Number(this.roll(this.stats.goldYield));
        this.found++;
        this.hitStop = .035;
        if (this.stats.jackpot) this.pendingShockwaves.push({ col, row });
      }
      if (this.roll(this.stats.siphon)) {
        this.queuePulse({ x: (col + .5) * WORLD.tile, y: (row + .5) * WORLD.tile }, this.randomSeed() * Math.PI * 2, false, source);
      }
    }
    this.onEvent('hit', { col, row, health, maxHealth: this.maxHealth[index], treasure, goldValue, mode });
    if (this.cleared === CELL_COUNT) this.onEvent('complete');
    return true;
  }

  blast(col, row, mode, event) {
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) this.mine(col + dx, row + dy, mode, 2);
    }
    this.onEvent(event, { col, row });
  }

  detonateMines() {
    for (let count = 0; count < 12; count++) {
      const next = this.pendingMines.findIndex(mine => mine.at <= this.time);
      if (next < 0) break;
      const [mine] = this.pendingMines.splice(next, 1);
      const col = mine.index % WORLD.columns;
      const row = Math.floor(mine.index / WORLD.columns);
      const radius = this.unlockedRelics.has('architects_cipher') ? 3 : 2;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          this.mine(col + dx, row + dy, 1, (Math.max(Math.abs(dx), Math.abs(dy)) < radius ? 10 : 6) * this.stats.mineDamage, mine.depth);
        }
      }
      this.onEvent('mine-blast', { col, row, radius, depth: mine.depth });
    }
  }

  refract(ball, col, row) {
    const eligible = ball.mode === 0 || (!ball.hasPrismSplit &&
      (ball.mode === 1 && this.unlockedRelics.has('harmonic_core') || ball.mode === 2 && this.stats.phasePrism));
    if (!eligible || ball.prismAt > this.time) return false;
    const speed = Math.hypot(ball.vx, ball.vy);
    const heading = Math.atan2(ball.vy, ball.vx);
    const spread = Math.PI / 6;
    ball.vx = Math.cos(heading + spread) * speed;
    ball.vy = Math.sin(heading + spread) * speed;
    ball.prismAt = this.time + .4;
    ball.life += this.stats.prismBonus;
    ball.hasPrismSplit = true;
    this.queueAutoBall(ball, () => {
      const center = { x: (col + .5) * WORLD.tile, y: (row + .5) * WORLD.tile };
      const twin = this.makeBall(ball.mode, center, heading - spread, ball.mini);
      twin.vx = Math.cos(heading - spread) * speed;
      twin.vy = Math.sin(heading - spread) * speed;
      twin.life = ball.life;
      twin.prismAt = ball.prismAt;
      twin.hasPrismSplit = true;
      twin.contact = row * WORLD.columns + col;
      return twin;
    });
    this.onEvent('prism', { col, row });
    return true;
  }

  react(ball, col, row) {
    if (!this.stats.reaction || ball.reactionAt > this.time || !this.novaZones.size) return;
    const reach = 2 + Number(this.unlockedRelics.has('architects_cipher')) + this.stats.novaRadius;
    for (let dy = -reach; dy <= reach; dy++) {
      const y = row + dy;
      if (y < 0 || y >= WORLD.rows) continue;
      for (let dx = -reach; dx <= reach; dx++) {
        const x = col + dx;
        if (x < 0 || x >= WORLD.columns) continue;
        const zone = this.novaZones.get(y * WORLD.columns + x);
        if (zone && zone.until > this.time && expandedNovaDamage(zone.rank, dx, dy, zone.expanded)) {
          ball.reactionAt = this.time + .5;
          this.blast(x, y, 2, 'singularity');
          return;
        }
      }
    }
  }

  impact(ball, col, row, verticalFace = Math.abs(ball.vx) >= Math.abs(ball.vy)) {
    const index = row * WORLD.columns + col;
    if (ball.contact === index) return false;
    ball.contact = index;
    if (this.specialType[index] === TILE_TYPE.PRISM && !this.health[index]) {
      if (ball.mode === 2) this.react(ball, col, row);
      return this.refract(ball, col, row) ? 'prism' : false;
    }
    const charged = ball.charged;
    const treasure = this.treasures.has(index);
    const rank = ball.mode === 1 ? this.stats.volatileRank : 0;
    if (!this.health[index]) {
      if (ball.mode === 2) this.react(ball, col, row);
      return false;
    }
    const stats = this.stats;
    const base = ball.mode === 1 ? novaDamage(rank, 0, 0) * stats.novaDamage :
      ball.mode === 2 ? SHOTS[2].damage * stats.phaseDamage :
      ball.mode === 3 ? stats.tachyonHP * stats.tachyonDamage : SHOTS[0].damage * stats.pulseDamage;
    const armor = this.maxHealth[index] > STANDARD_HP * HP_UNITS ? stats.armorDamage : 1;
    const vault = this.specialType[index] === TILE_TYPE.VAULT_WALL ? stats.vaultDamage : 1;
    const k = stats.kinetic;
    const weak = this.health[index] < 5 * HP_UNITS;
    const crush = ball.juggernaut;
    const fastCrit = k.terminal_velocity && Math.hypot(ball.vx, ball.vy) > 1500 && this.roll(.35);
    const ram = this.health[index] > 15 * HP_UNITS ? 1 + .15 * k.kinetic_battering_ram : 1;
    const damage = (ball.shard ? 1 : base) * stats.damage * armor * vault * ram *
      (charged ? 2.5 : 1) * (fastCrit ? 2.5 : 1) * (crush ? 4 : 1) *
      (1 + .2 * ball.kineticStacks) * (1 + Math.min(1, ball.pinball * .04 * k.pinball_bumper)) + ball.bonusDamage;
    const priorHealth = this.health[index] / HP_UNITS;
    if (charged || fastCrit || ram > 1) this.kineticFX(fastCrit ? 'crit' : charged ? 'charged' : 'ram', ball, col, row);
    ball.charged = false;
    ball.bonusDamage = 0;
    this.mine(col, row, ball.mode, damage, -1, ball);
    if (ball.mode === 2) this.react(ball, col, row);
    if (treasure && (stats.perpetual || k.perpetual_engine)) {
      this.restoreKineticLife(ball, (stats.perpetual ? 2 : 0) + k.perpetual_engine);
      ball.goldUntil = this.time + .35;
      this.kineticFX('gold', ball, col, row);
    }
    if (k.shatter_impact && damage > priorHealth && !this.health[index]) {
      const nearby = this.nearbySolid(col, row);
      if (nearby) {
        this.mine(nearby.col, nearby.row, ball.mode, (damage - priorHealth) * (.25 + .1875 * (k.shatter_impact - 1)), -1, ball);
        this.kineticFX('fracture', ball, col, row, nearby);
      }
    }
    if (crush && !weak) ball.juggernaut = false;
    if (ball.mode === 2) {
      ball.life = Math.max(0, ball.life - this.stats.phaseDrain);
      if (stats.phaseSide >= .25) {
        const dx = verticalFace ? 0 : 1;
        const dy = verticalFace ? 1 : 0;
        this.mine(col - dx, row - dy, 2, stats.phaseSide, -1, ball);
        this.mine(col + dx, row + dy, 2, stats.phaseSide, -1, ball);
      }
    }
    if (ball.mode === 1) {
      const expanded = Number(this.unlockedRelics.has('architects_cipher')) + stats.novaRadius;
      const radius = (rank >= 2 ? 2 : 1) + Number(expanded);
      for (let y = -radius; y <= radius; y++) {
        for (let x = -radius; x <= radius; x++) {
          const damage = expandedNovaDamage(rank, x, y, expanded);
          if ((x || y) && damage) this.mine(col + x, row + y, 1, damage * stats.novaSplash, -1, ball);
        }
      }
      if (stats.reaction) this.novaZones.set(index, { until: this.time + .45, rank, expanded });
      this.onEvent('nova', { col, row, radius });
    }
    this.runImpactSkills(ball, col, row);
    return crush && weak ? 'pierce' : true;
  }

  roll(chance) {
    return chance > 0 && this.randomSeed() < chance;
  }

  runImpactSkills(ball, col, row) {
    if (ball.skillAt > this.time) return;
    const stats = this.stats;
    let triggered = false;
    if (ball.mode === 0) {
      const targets = (this.roll(stats.wake) ? 1 : 0) + (this.roll(stats.lightning) ? 1 : 0);
      if (targets) {
        triggered = true;
        let left = targets;
        for (const [x, y] of NEIGHBORS) {
          if (this.mine(col + x, row + y, 0, 2, -1, ball) && --left === 0) break;
        }
      }
    } else if (ball.mode === 1) {
      if (this.roll(stats.clusters)) {
        const position = { x: (col + .5) * WORLD.tile, y: (row + .5) * WORLD.tile };
        const angle = Math.atan2(ball.vy, ball.vx);
        this.queuePulse(position, angle - .64, true, ball);
        this.queuePulse(position, angle + .64, true, ball);
        triggered = true;
      }
      if (this.seedBursts.length < 32 && this.roll(stats.seeder)) {
        this.seedBursts.push({ col, row, at: this.time + .14 });
        triggered = true;
      }
    } else {
      const horizontal = Math.abs(ball.vx) >= Math.abs(ball.vy);
      const dx = horizontal ? Math.sign(ball.vx) : 0;
      const dy = horizontal ? 0 : Math.sign(ball.vy);
      if (ball.mode === 2 && stats.rail) {
        for (let offset = 1; offset <= stats.rail; offset++) {
          this.mine(col + dx * offset, row + dy * offset, 2, 2, -1, ball);
        }
        triggered = true;
      }
      if (this.roll(stats.rift)) {
        this.mine(col + dx * 3, row + dy * 3, ball.mode, 4, -1, ball);
        triggered = true;
      }
      if (ball.mode === 3 && this.roll(stats.heat)) {
        for (const [x, y] of NEIGHBORS.slice(0, 4)) this.mine(col + x, row + y, 3, 1, -1, ball);
        triggered = true;
      }
    }
    if (triggered) ball.skillAt = this.time + .24;
  }

  runAutoSkills(dt) {
    if (!this.launchOrigin || this.cleared === CELL_COUNT) return;
    const stats = this.stats;
    const rates = [stats.drones, stats.meteors, stats.fleet];
    const origin = this.launchOrigin;
    for (let i = 0; i < AUTO_MODES.length; i++) {
      if (!rates[i]) continue;
      this.autoTime[i] += rates[i] * dt;
      if (this.autoTime[i] < 1) continue;
      this.autoTime[i] -= 1;
      const mode = AUTO_MODES[i];
      this.queueAutoBall(null, () => this.makeBall(mode, origin, origin.angle + (i - 1) * .35));
    }
    for (let i = this.seedBursts.length - 1, budget = 4; i >= 0 && budget > 0; i--) {
      const seed = this.seedBursts[i];
      if (seed.at > this.time) continue;
      this.seedBursts.splice(i, 1);
      budget--;
      for (let y = -2; y <= 2; y++) {
        for (let x = -2; x <= 2; x++) {
          const inner = Math.max(Math.abs(x), Math.abs(y)) <= 1;
          this.mine(seed.col + x, seed.row + y, 1, inner ? 6 : 3);
        }
      }
      this.onEvent('mine-blast', { col: seed.col, row: seed.row, radius: 2, depth: 0 });
    }
  }

  pullTowardTile(ball) {
    const strength = this.stats.pull;
    if (!strength) return;
    const col = Math.floor(ball.x / WORLD.tile);
    const row = Math.floor(ball.y / WORLD.tile);
    for (let distance = 2; distance <= 4; distance++) {
      for (const [x, y] of NEIGHBORS) {
        if (!this.grid[row + y * distance]?.[col + x * distance] || ball.vx * x + ball.vy * y <= 0) continue;
        const speed = Math.hypot(ball.vx, ball.vy);
        const length = Math.hypot(x, y);
        const vx = ball.vx * (1 - strength) + x * speed / length * strength;
        const vy = ball.vy * (1 - strength) + y * speed / length * strength;
        const ratio = speed / Math.hypot(vx, vy);
        ball.vx = vx * ratio;
        ball.vy = vy * ratio;
        return;
      }
    }
  }

  kineticFX(kind, ball, col = Math.floor(ball.x / WORLD.tile), row = Math.floor(ball.y / WORLD.tile), target = null) {
    this.onEvent('kinetic-fx', { kind, x: ball.x, y: ball.y, angle: Math.atan2(ball.vy || 0, ball.vx || 0), col, row, target });
  }

  restoreKineticLife(ball, seconds) {
    const ceiling = this.lifeFor(this.stats, ball.mode, ball.mini) + 12;
    if (ball.life < ceiling) ball.life = Math.min(ceiling, ball.life + seconds);
  }

  nearbySolid(col, row) {
    const first = Math.floor(this.randomSeed() * 8);
    for (let i = 0; i < 8; i++) {
      const [dx, dy] = NEIGHBORS[(first + i) % 8];
      const x = col + dx, y = row + dy;
      if (this.grid[y]?.[x]) return { col: x, row: y };
    }
    return null;
  }

  bounce(ball, wall = false, vertical = false, horizontal = false) {
    ball.bounceCount++;
    const k = this.stats.kinetic;
    const interval = this.stats.ricochetInterval;
    if (!ball.charged && interval && ball.bounceCount % interval === 0) {
      ball.charged = true;
      this.onEvent('ricochet', { col: Math.floor(ball.x / WORLD.tile), row: Math.floor(ball.y / WORLD.tile) });
    }
    const speed = Math.hypot(ball.vx, ball.vy);
    const normal = vertical === horizontal ? 0 : Math.abs(vertical ? ball.vx : ball.vy);
    if (speed && (vertical && horizontal || normal / speed < .55 && (vertical || horizontal))) {
      const factor = 1 - .08 * (1 - .15 * k.aero_core);
      ball.vx *= factor;
      ball.vy *= factor;
      if (k.aero_core) this.kineticFX('aero', ball);
    }
    const col = Math.floor(ball.x / WORLD.tile), row = Math.floor(ball.y / WORLD.tile);
    if (wall) {
      ball.pinball = 0;
      if (k.wall_capacitor && speed) {
        const ceiling = Math.min(MAX_KINETIC_SPEED, this.speedFor(this.stats, ball.mode, ball.mini) * 1.8);
        const multiplier = Math.min(1.1, Math.max(1, ceiling / speed));
        ball.vx *= multiplier;
        ball.vy *= multiplier;
        this.restoreKineticLife(ball, .3);
        this.kineticFX('wall', ball);
      }
      if (!ball.shard && this.roll(.02 * k.twin_split_trajectory)) {
        const angle = Math.atan2(ball.vy, ball.vx) + (vertical && !horizontal ? Math.sign(ball.vy || 1) : -Math.sign(ball.vx || 1)) * .18;
        if (this.queueAutoBall(ball, () => {
          const clone = this.makeBall(ball.mode, ball, angle, ball.mini);
          const cloneSpeed = Math.hypot(ball.vx, ball.vy);
          clone.vx = Math.cos(angle) * cloneSpeed;
          clone.vy = Math.sin(angle) * cloneSpeed;
          if (vertical && clone.vx * ball.vx < 0) clone.vx *= -1;
          if (horizontal && clone.vy * ball.vy < 0) clone.vy *= -1;
          clone.life = ball.life * .5;
          return clone;
        })) this.kineticFX('split', ball);
      }
    } else if (k.pinball_bumper) {
      ball.pinball++;
      if (ball.pinball % 5 === 0) this.onEvent('ricochet', { col, row, streak: ball.pinball });
    }
    if (k.gyroscopic_spin && speed) {
      const target = this.nearbySolid(col, row);
      if (target) {
        const angle = Math.atan2(ball.vy, ball.vx);
        const desired = Math.atan2((target.row + .5) * WORLD.tile - ball.y, (target.col + .5) * WORLD.tile - ball.x);
        const delta = Math.atan2(Math.sin(desired - angle), Math.cos(desired - angle));
        const turn = clamp(delta, -.0698132 * k.gyroscopic_spin, .0698132 * k.gyroscopic_spin);
        const nextX = Math.cos(angle + turn), nextY = Math.sin(angle + turn);
        if ((!vertical || nextX * ball.vx >= 0) && (!horizontal || nextY * ball.vy >= 0)) {
          const current = Math.hypot(ball.vx, ball.vy);
          ball.vx = nextX * current;
          ball.vy = nextY * current;
        }
      }
    }
    if (k.hyper_elasticity && ball.bounceCount % 15 === 0) ball.kineticStacks++;
    if (k.juggernaut_overdrive && ball.bounceCount % 10 === 0 && !ball.shard) {
      ball.juggernaut = true;
      this.kineticFX('juggernaut', ball);
    }
    if (k.kinetic_echo && this.kineticEchoes.length < MAX_KINETIC_ECHOES && (!ball.echoAt || ball.echoAt <= this.time)) {
      ball.echoAt = this.time + .3;
      const target = this.grid[row]?.[col] ? { col, row } : this.nearbySolid(col, row);
      if (target) {
        this.kineticEchoes.push({ ...target, at: ball.echoAt, mode: ball.mode });
        this.kineticFX('echo', ball, target.col, target.row);
      }
    }
    if (k.kinetic_resonance && ++this.kineticBounces % 50 === 0) {
      const source = this.kineticCursor || this.launchOrigin || ball;
      const x = Math.floor(source.x / WORLD.tile), y = Math.floor(source.y / WORLD.tile);
      const radius = 1 + k.kinetic_resonance;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy <= radius * radius) this.mine(x + dx, y + dy, 0, 2);
        }
      }
      this.kineticFX('resonance', source, x, y);
    }
  }

  kineticWake(ball, dt) {
    const rank = this.stats.kinetic.slipstream_wake;
    if (!rank || ball.vx * ball.vx + ball.vy * ball.vy <= 640000) return;
    ball.wakeTime += dt;
    if (ball.wakeTime < .5) return;
    ball.wakeTime -= .5;
    const x = Math.floor(ball.x / WORLD.tile), y = Math.floor(ball.y / WORLD.tile);
    const dx = Number(Math.abs(ball.vy) > Math.abs(ball.vx)), dy = 1 - dx;
    let grazed = false;
    for (let offset = 1; offset <= Math.ceil(rank / 2); offset++) {
      const first = this.mine(x + dx * offset, y + dy * offset, ball.mode, .5, -1, ball);
      const second = this.mine(x - dx * offset, y - dy * offset, ball.mode, .5, -1, ball);
      grazed ||= first || second;
    }
    if (grazed) this.kineticFX('wake', ball, x, y);
  }

  expireKineticBall(ball) {
    if (ball.mini || ball.shard) return;
    const fission = this.stats.kinetic.shard_fission;
    if (!fission && !this.stats.perpetual) return;
    const heading = Math.atan2(ball.vy, ball.vx);
    const count = fission ? fission + 1 : 2;
    for (let i = 0; i < count; i++) {
      const angle = fission ? heading + i * Math.PI * 2 / count : heading + (i ? .38 : -.38);
      this.queueAutoBall(null, () => {
        const shard = this.makeBall(0, ball, angle, true);
        if (fission) {
          shard.shard = true;
          shard.life = 3;
        }
        return shard;
      });
    }
    if (fission) this.kineticFX('fission', ball);
  }

  steer(ball, wallX, wallY) {
    let nearest = Infinity;
    let targetX = 0;
    let targetY = 0;
    for (const index of this.remaining) {
      const x = (index % WORLD.columns + .5) * WORLD.tile - ball.x;
      const y = (Math.floor(index / WORLD.columns) + .5) * WORLD.tile - ball.y;
      const distance = x * x + y * y;
      if (distance > 0 && distance < nearest) {
        nearest = distance;
        targetX = x;
        targetY = y;
      }
    }
    if (!Number.isFinite(nearest)) return;
    const speed = Math.hypot(ball.vx, ball.vy);
    const toward = speed / Math.sqrt(nearest);
    const blend = this.stats.homingBlend;
    let vx = ball.vx * (1 - blend) + targetX * toward * blend;
    let vy = ball.vy * (1 - blend) + targetY * toward * blend;
    if (wallX && ball.x <= .001) vx = Math.abs(vx);
    if (wallX && ball.x > .001) vx = -Math.abs(vx);
    if (wallY && ball.y <= .001) vy = Math.abs(vy);
    if (wallY && ball.y > .001) vy = -Math.abs(vy);
    const blendSpeed = Math.hypot(vx, vy);
    ball.vx = vx * speed / blendSpeed;
    ball.vy = vy * speed / blendSpeed;
  }

  stepBall(ball, dt) {
    const { width, height, tile } = WORLD;
    const startX = clamp(ball.x, 0, width - .001);
    const startY = clamp(ball.y, 0, height - .001);
    const dx = ball.vx * dt;
    const dy = ball.vy * dt;
    const endX = clamp(startX + dx, 0, width - .001);
    const endY = clamp(startY + dy, 0, height - .001);
    const wallX = endX !== startX + dx;
    const wallY = endY !== startY + dy;
    let col = Math.floor(startX / tile);
    let row = Math.floor(startY / tile);
    const endCol = Math.floor(endX / tile);
    const endRow = Math.floor(endY / tile);
    if (ball.contact === -1 && this.impact(ball, col, row) === 'prism') return;

    // Each substep travels less than half a tile. Visit crossed faces in time
    // order so a diagonal path cannot skip a tile it clips near a corner.
    for (let faces = 0; faces < 2 && ball.life > 0 && (col !== endCol || row !== endRow); faces++) {
      const stepX = Math.sign(endCol - col);
      const stepY = Math.sign(endRow - row);
      const crossX = stepX ? clamp(((col + Number(stepX > 0)) * tile - startX) / dx, 0, 1) : Infinity;
      const crossY = stepY ? clamp(((row + Number(stepY > 0)) * tile - startY) / dy, 0, 1) : Infinity;
      const verticalFace = !!stepX && crossX <= crossY;
      const horizontalFace = !!stepY && crossY <= crossX;
      if (verticalFace) col += stepX;
      if (horizontalFace) row += stepY;
      const impact = this.impact(ball, col, row, verticalFace);
      if (impact === 'prism') {
        const crossed = Math.min(crossX, crossY);
        ball.x = clamp(startX + dx * crossed + (verticalFace ? Math.sign(dx) * .001 : 0), 0, width - .001);
        ball.y = clamp(startY + dy * crossed + (horizontalFace ? Math.sign(dy) * .001 : 0), 0, height - .001);
        return;
      }
      if (!impact) ball.pinball = 0;
      if (!impact || impact === 'pierce' || ball.mode === 2) continue;
      const beforeImpact = Math.max(0, Math.min(crossX, crossY) - .0001);
      ball.x = clamp(startX + dx * beforeImpact, 0, width - .001);
      ball.y = clamp(startY + dy * beforeImpact, 0, height - .001);
      ball.contact = Math.floor(ball.y / tile) * WORLD.columns + Math.floor(ball.x / tile);
      if (verticalFace) ball.vx *= -1;
      if (horizontalFace) ball.vy *= -1;
      this.bounce(ball, false, verticalFace, horizontalFace);
      if (this.stats.pull) this.pullTowardTile(ball);
      return;
    }

    ball.x = endX;
    ball.y = endY;
    if (wallX) ball.vx *= -1;
    if (wallY) ball.vy *= -1;
    if (wallX || wallY) {
      this.bounce(ball, true, wallX, wallY);
      if (this.remaining.size) this.steer(ball, wallX, wallY);
    }
  }

  advance(dt) {
    this.time += dt;
    this.detonateMines();
    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - dt);
      return;
    }
    this.runAutoSkills(dt);
    this.fireTurrets();
    while (this.kineticEchoes.length && this.kineticEchoes[0].at <= this.time) {
      const { col, row, mode } = this.kineticEchoes.shift();
      this.mine(col, row, mode, 1.5);
      this.kineticFX('echo-pop', {x: (col + .5) * WORLD.tile, y: (row + .5) * WORLD.tile}, col, row);
    }
    for (const [index, zone] of this.novaZones) {
      if (zone.until <= this.time) this.novaZones.delete(index);
    }
    let survivors = 0;
    this.spawnOccupancy = this.balls.length;
    for (let index = 0; index < this.balls.length; index++) {
      const ball = this.balls[index];
      let speed = Math.hypot(ball.vx, ball.vy);
      if (!Number.isFinite(speed) || !Number.isFinite(ball.x) || !Number.isFinite(ball.y)) {
        this.spawnOccupancy--;
        continue;
      }
      if (speed > MAX_KINETIC_SPEED) {
        ball.vx *= MAX_KINETIC_SPEED / speed;
        ball.vy *= MAX_KINETIC_SPEED / speed;
        speed = MAX_KINETIC_SPEED;
      }
      const offset = ball.trailHead * 2;
      ball.trail[offset] = ball.x;
      ball.trail[offset + 1] = ball.y;
      ball.trailHead = (ball.trailHead + 1) % 8;
      ball.trailCount = Math.min(8, ball.trailCount + 1);
      const duration = Math.min(dt, ball.life);
      const steps = Math.max(1, Math.ceil(speed * duration / (WORLD.tile * .4)));
      const slice = duration / steps;
      for (let i = 0; i < steps && ball.life > 0; i++) {
        this.stepBall(ball, Math.min(slice, ball.life));
        ball.life -= slice;
        if (this.hitStop > 0) break;
      }
      if (ball.life > 0) {
        this.kineticWake(ball, dt);
        this.balls[survivors++] = ball;
      }
      else {
        this.spawnOccupancy--;
        this.expireKineticBall(ball);
      }
      if (this.hitStop > 0) {
        // The remaining balls are still alive and resume after the hit-stop.
        for (let i = index + 1; i < this.balls.length; i++) this.balls[survivors++] = this.balls[i];
        break;
      }
    }
    this.balls.length = survivors;
    this.spawnOccupancy = null;
    for (let count = 0; count < 12 && this.pendingShockwaves.length; count++) {
      const { col, row } = this.pendingShockwaves.shift();
      this.blast(col, row, 1, 'jackpot');
    }
    this.detonateMines();
    this.balls.push(...this.pendingBalls);
    this.pendingBalls.length = 0;
  }
}
