'use strict';

const WORLD = Object.freeze({ width: 9000, height: 5400, columns: 600, rows: 360, tile: 15 });
const CELL_COUNT = WORLD.columns * WORLD.rows;
const MAX_AUTO_BALLS = 200;
const MAX_TOTAL_BALLS = 280;
const STANDARD_HP = 20;
const HP_UNITS = 2;
const SAVE_VERSION = 4;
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
  const x = dx - Math.sign(dx);
  const y = dy - Math.sign(dy);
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
    this.spawnOccupancy = null;
    this.time = this.nextShot = 0;
  }

  reset(seed = Math.floor(this.randomSeed() * 0x100000000)) {
    this.seed = seed >>> 0;
    this.charge = this.points = this.pulseShots = this.damageChargeBuffer = 0;
    this.ranks = emptyRanks();
    this.stats = getComputedStats(this.ranks);
    this.extraTreasures = [];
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
      ranks: { ...this.ranks }, extraTreasures: [...this.extraTreasures], jackpotPlanted: this.jackpotPlanted,
      unlockedRelics: [...this.unlockedRelics], relicsAtStart: [...this.relicsAtStart],
      legacyGold: [...this.legacyGold], pendingMines: this.pendingMines.map(mine =>
        ({ index: mine.index, depth: mine.depth, delay: Math.max(0, mine.at - this.time) })),
      damage: new Uint8Array(damage) };
  }

  restore(data) {
    const deep = data?.version === SAVE_VERSION;
    const stride = deep ? 4 : 3;
    const shift = deep ? 7 : 3;
    const mask = (1 << shift) - 1;
    const packedAt = offset => data.damage[offset] + data.damage[offset + 1] * 256 +
      data.damage[offset + 2] * 65536 + (deep ? data.damage[offset + 3] * 16777216 : 0);
    if (![1, 2, 3, SAVE_VERSION].includes(data?.version) || !Number.isInteger(data.seed) || data.seed < 0 || data.seed > 0xffffffff ||
        ![data.charge, data.points].every(value => Number.isSafeInteger(value) && value >= 0) ||
        !(data.damage instanceof Uint8Array) || data.damage.length % stride !== 0 ||
        data.damage.length > CELL_COUNT * stride || (deep && (!Number.isInteger(data.damageChargeBuffer) ||
          data.damageChargeBuffer < 0 || data.damageChargeBuffer >= 10 * HP_UNITS))) return false;

    const legacy = data.version === 1;
    if (legacy && (!data.levels || !['speed', 'rate', 'life'].every(type =>
      Number.isInteger(data.levels[type]) && data.levels[type] >= 0 && data.levels[type] <= 12))) return false;
    if (!legacy && (!validRanks(data.ranks) ||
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
      SKILL_NODES.map(node => [node.id, data.ranks[node.id]]));
    this.stats = getComputedStats(this.ranks);
    this.clearTransient();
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

  updateStats() {
    const previous = this.stats;
    this.stats = getComputedStats(this.ranks);
    const ratio = this.speed / previous.speed;
    const lifeDelta = this.lifespan - previous.lifespan;
    for (const ball of [...this.balls, ...this.pendingBalls]) {
      ball.vx *= ratio;
      ball.vy *= ratio;
      if (!ball.mini) ball.life = Math.max(0, ball.life + lifeDelta);
      if (!this.stats.ricochetInterval) ball.charged = false;
    }
    this.remaining.clear();
    if (this.cleared >= this.cleanupStart) this.trackRemaining();
  }

  buy(id) {
    if (!skillCost(id, this.ranks, this.points).available) return false;
    this.points -= SKILLS_BY_ID[id].costPerRank;
    this.ranks[id]++;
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
    let refund = 0;
    for (const node of SKILL_NODES) {
      refund += this.ranks[node.id] * node.costPerRank;
    }
    if (!refund) return 0;
    this.ranks = emptyRanks();
    this.points += refund;
    this.updateStats();
    this.nextShot = this.time;
    this.onEvent('respec');
    return refund;
  }

  makeBall(mode, origin, angle, mini = false) {
    const speed = this.speed * (SHOTS[mode].speedMultiplier ?? 1) * (mini ? 1.25 : 1);
    return {
      x: clamp(origin.x, 0, WORLD.width - .001), y: clamp(origin.y, 0, WORLD.height - .001),
      vx: speed * Math.cos(angle), vy: speed * Math.sin(angle), mode, mini, bonusDamage: 0, playerSpecial: false,
      life: mini ? 4 : this.lifespan, prismAt: 0, hasPrismSplit: false, bounceCount: 0, charged: false, reactionAt: 0,
      contact: -1, trail: new Float32Array(16), trailCount: 0, trailHead: 0,
    };
  }

  queueAutoBall(source, createBall) {
    if (this.cleared === CELL_COUNT) return false;
    if ((this.spawnOccupancy ?? this.balls.length) + this.pendingBalls.length >= MAX_AUTO_BALLS) {
      const recipient = source?.life > 0 ? source : this.balls.find(ball => ball.life > 0)
        ?? this.pendingBalls.find(ball => ball.life > 0);
      if (recipient) recipient.bonusDamage++;
      return false;
    }
    this.pendingBalls.push(createBall());
    return true;
  }

  queuePulse(origin, angle, mini = false, source = null) {
    return this.queueAutoBall(source, () => this.makeBall(0, origin, angle, mini));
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
    const capstone = this.ranks.bullet_hell_void;
    const actualMode = mode === 0 && capstone && (this.pulseShots + 1) % 25 === 0 ? 1 : mode;
    const spread = PULSE_SPREAD[actualMode === 0 ? this.ranks.twin_barrel_cursor : 0];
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
      this.charge += 1 + (this.maxHealth[index] >= 4 ? this.ranks.deep_void_battery : 0);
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
        this.points += goldValue;
        this.found++;
        this.hitStop = .035;
        if (this.ranks.golden_jackpot) this.pendingShockwaves.push({ col, row });
      }
      if (this.ranks.kinetic_siphon && this.randomSeed() < .05 * this.ranks.kinetic_siphon) {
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
          this.mine(col + dx, row + dy, 1, Math.max(Math.abs(dx), Math.abs(dy)) < radius ? 10 : 6, mine.depth);
        }
      }
      this.onEvent('mine-blast', { col, row, radius, depth: mine.depth });
    }
  }

  refract(ball, col, row) {
    if (ball.prismAt > this.time || (ball.mode !== 0 && (ball.mode !== 1 || ball.hasPrismSplit ||
        !this.unlockedRelics.has('harmonic_core')))) return false;
    const speed = Math.hypot(ball.vx, ball.vy);
    const heading = Math.atan2(ball.vy, ball.vx);
    const spread = Math.PI / 6;
    ball.vx = Math.cos(heading + spread) * speed;
    ball.vy = Math.sin(heading + spread) * speed;
    ball.prismAt = this.time + .4;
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
    if (!this.ranks.singularity_reaction || ball.reactionAt > this.time || !this.novaZones.size) return;
    const reach = this.unlockedRelics.has('architects_cipher') ? 3 : 2;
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
    const rank = ball.mode === 1 ? this.ranks.volatile_core : 0;
    if (!this.health[index]) {
      if (ball.mode === 2) this.react(ball, col, row);
      return false;
    }
    const damage = (ball.mode === 1 ? novaDamage(rank, 0, 0) : SHOTS[ball.mode].damage)
      * (charged ? 2 : 1) + ball.bonusDamage;
    ball.charged = false;
    ball.bonusDamage = 0;
    this.mine(col, row, ball.mode, damage, -1, ball);
    if (ball.mode === 2) this.react(ball, col, row);
    if (treasure && this.ranks.perpetual_motion) ball.life += 2;
    if (ball.mode === 2) {
      ball.life = Math.max(0, ball.life - this.stats.phaseDrain);
      if (this.ranks.quantum_tunneling === 3) {
        const dx = verticalFace ? 0 : 1;
        const dy = verticalFace ? 1 : 0;
        this.mine(col - dx, row - dy, 2, SHOTS[2].damage, -1, ball);
        this.mine(col + dx, row + dy, 2, SHOTS[2].damage, -1, ball);
      }
    }
    if (ball.mode === 1) {
      const expanded = this.unlockedRelics.has('architects_cipher');
      const radius = (rank >= 2 ? 2 : 1) + Number(expanded);
      for (let y = -radius; y <= radius; y++) {
        for (let x = -radius; x <= radius; x++) {
          const damage = expandedNovaDamage(rank, x, y, expanded);
          if ((x || y) && damage) this.mine(col + x, row + y, 1, damage, -1, ball);
        }
      }
      if (this.ranks.singularity_reaction) this.novaZones.set(index, { until: this.time + .45, rank, expanded });
      this.onEvent('nova', { col, row, radius });
    }
    return true;
  }

  bounce(ball) {
    ball.bounceCount++;
    const interval = this.stats.ricochetInterval;
    if (interval && ball.bounceCount % interval === 0 && !ball.charged) {
      ball.charged = true;
      this.onEvent('ricochet', { col: Math.floor(ball.x / WORLD.tile), row: Math.floor(ball.y / WORLD.tile) });
    }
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
      if (!impact || ball.mode === 2) continue;
      const beforeImpact = Math.max(0, Math.min(crossX, crossY) - .0001);
      ball.x = clamp(startX + dx * beforeImpact, 0, width - .001);
      ball.y = clamp(startY + dy * beforeImpact, 0, height - .001);
      ball.contact = Math.floor(ball.y / tile) * WORLD.columns + Math.floor(ball.x / tile);
      if (verticalFace) ball.vx *= -1;
      if (horizontalFace) ball.vy *= -1;
      this.bounce(ball);
      return;
    }

    ball.x = endX;
    ball.y = endY;
    if (wallX) ball.vx *= -1;
    if (wallY) ball.vy *= -1;
    if (wallX || wallY) {
      this.bounce(ball);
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
    for (const [index, zone] of this.novaZones) {
      if (zone.until <= this.time) this.novaZones.delete(index);
    }
    let survivors = 0;
    this.spawnOccupancy = this.balls.length;
    for (let index = 0; index < this.balls.length; index++) {
      const ball = this.balls[index];
      const speed = Math.hypot(ball.vx, ball.vy);
      if (!Number.isFinite(speed) || !Number.isFinite(ball.x) || !Number.isFinite(ball.y)) {
        this.spawnOccupancy--;
        continue;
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
      if (ball.life > 0) this.balls[survivors++] = ball;
      else {
        this.spawnOccupancy--;
        if (!ball.mini && this.ranks.perpetual_motion) {
          const heading = Math.atan2(ball.vy, ball.vx);
          this.queuePulse(ball, heading - .38, true);
          this.queuePulse(ball, heading + .38, true);
        }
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
