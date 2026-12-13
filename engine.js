'use strict';

const WORLD = Object.freeze({ width: 9000, height: 5400, columns: 600, rows: 360, tile: 15 });
const CELL_COUNT = WORLD.columns * WORLD.rows;
const MAX_AUTO_BALLS = 200;
const MAX_TOTAL_BALLS = 280;
const STANDARD_HP = 100; // Pre-deployment and v13 save baseline
const MIN_VOID_HP = 30;
const MAX_VOID_HP = 500;
const HP_UNITS = 2;
const SAVE_VERSION = 16;
const MAX_KINETIC_SPEED = 4800;
const MAX_KINETIC_ECHOES = 96;
const MAX_TURRETS = 10;
const TURRET_BASE_COST = 50;
const TURRET_BASE_HP = 160;
const HOME_BASE_HP = 500;
const BARRIER_HP = 40;
const TURRET_SWITCH_COST = 50;
const TURRET_LIMITS = Object.freeze({cadence:30, power:5});
const MAX_ENEMIES = 7000;
const SAFE_ZONE_RADIUS = 15;
const MAX_HOSTILES = 48;
const RIVAL_BUILD_ORDER = Object.freeze([
  'overclocked_trigger', 'velocity_coil', 'twin_barrel_cursor', 'block_masons',
  'cargo_magnetics', 'citadel_plating', 'aegis_grid', 'leyline_extraction',
  'superball_alloy', 'blast_radius_core', 'thermobaric_payload', 'tachyon_lensing',
  'phase_conduit', 'ricochet_amplifier', 'auto_turret_beacon', 'kinetic_battering_ram',
  'concussive_wave', 'wall_capacitor', 'quantum_tunneling', 'tachyon_thermal_shear',
  'nanite_auto_grid', 'critical_ballistics', 'ordnance_economizer', 'vault_cracker',
  'cluster_sub_munitions', 'juggernaut_overdrive', 'infinite_architect',
  'bullet_hell_void', 'infinite_momentum', 'infinite_ordnance',
]);
const BALL_GUN = Object.freeze({range:10 * WORLD.tile, cooldown:.75, damage:6});
const ENEMY_HP = 900;
const MIN_ENEMY_HP = 280;
const ENEMY_SHIELD_INTERVAL = 6;
const MAX_BARRIERS = MAX_ENEMIES * 8;
// Seconds per volley, indexed by the stable shot IDs.
const TURRET_COOLDOWNS = [1.1, 2.2, 3.3, .85];
const REPAIR_COST = 120;
const REPAIR_HP = 12;
const REPAIR_FIELD_HP = 36;
const WALL_SCALE = 24;
const WALL_HP = 25 * WALL_SCALE;
const WALL_STEP = 5 * WALL_SCALE;
const TURRET_UNLOCKS = [500, 2500, 10000, 25000, 50000, 90000, 140000];
const MILESTONES = new Set([...TURRET_UNLOCKS, 175000, 200000, CELL_COUNT]);
const TURRET_SWEEP = Math.PI * (3 - Math.sqrt(5));
const AUTO_MODES = [0, 1, 3];
const NEIGHBORS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
const TREASURE_COUNT = 300;
const SHOTS = [
  { name: 'Pulse', cost: 0, color: '#38F6FF', damage: 2 },
  { name: 'Nova', cost: 25, color: '#FF47A3', damage: 12 },
  { name: 'Phase', cost: 50, color: '#2EE59D', damage: 10 },
  { name: 'Tachyon', cost: 10, color: '#A984FF', damage: .5, speedMultiplier: 3.2 },
  { name: 'Cluster Bomb', cost: 60, color: '#FFD166', damage: 6 },
];
const PULSE_SPREAD = [[0], [-5, 5], [-7, 0, 7], [-9,-3,3,9], [-10,-5,0,5,10]];
// Pre-sort local target offsets once. Never scan the entire world for a wall.
const WALL_OFFSETS = [];
for (let y=-18;y<=18;y++) for (let x=-18;x<=18;x++) {
  if (x*x+y*y<=324) WALL_OFFSETS.push([x,y,x*x+y*y]);
}
WALL_OFFSETS.sort((a,b)=>a[2]-b[2]);
// The cross is a square with four single-cell arms. Share the mask with
// plasma, Phase reactions and the renderer so all four use the same edge.
function blastGap(x,y,radius,cross) {
  const edge=Math.max(Math.abs(x),Math.abs(y));
  if(!cross) return edge-radius;
  return Math.min(edge-cross,Math.max(edge-radius,Math.min(Math.abs(x),Math.abs(y))-(2*cross-radius)));
}

const GOLD = '#FFD166';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

class MineWorld {
  constructor(onEvent = () => {}, random = Math.random) {
    this.onEvent = onEvent;
    this.randomSeed = random;
    this.health = new Uint16Array(CELL_COUNT);
    this.grid = Array.from({ length: WORLD.rows }, (_, row) =>
      this.health.subarray(row * WORLD.columns, (row + 1) * WORLD.columns));
    this.maxHealth = new Uint16Array(CELL_COUNT);
    this.armored = new Uint8Array(CELL_COUNT);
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
    this.ballCellHead = new Int32Array(CELL_COUNT).fill(-1);
    this.reset();
  }

  get speed() { return this.stats.speed; }
  get fireRate() { return this.stats.fireRate; }
  get explorationLife() { return Math.floor(this.cleared * 20 / CELL_COUNT); }
  get lifespan() { return this.stats.lifespan + this.explorationLife; }
  get cleanupStart() { return Math.ceil(CELL_COUNT * this.stats.homingThreshold); }

  shotCost(mode,hold=0) {
    if(mode===4 && !this.stats.arsenal.cluster_sub_munitions) return Infinity;
    if(mode===4) return Math.max(20, SHOTS[4].cost - this.stats.clusterDiscount);
    if(mode===1 && this.freeNova) return 0;
    if(mode===1 && this.canOvercharge(hold)) return this.megaNovaCost;
    if(mode===3) return this.stats.tachyonCost;
    return mode === 1 ? this.stats.novaCost : mode === 2 ? this.stats.phaseCost : SHOTS[mode]?.cost ?? 0;
  }

  get megaNovaCost() {
    return Math.max(25, 50 - this.stats.clusterDiscount);
  }

  canOvercharge(hold) {
    const rank=this.stats.arsenal.mega_nova_overcharge;
    return rank>0 && hold+1e-8>=.8-.1*rank && (this.freeNova || this.charge>=this.megaNovaCost);
  }

  clearTransient() {
    this.balls.length = this.pendingBalls.length = this.pendingShockwaves.length = this.pendingMines.length = 0;
    this.novaZones.clear();
    this.chains=[];
    this.plasma=[];
    this.heated=new Map();
    this.seeded=new Set();
    this.novaShots=0;
    this.freeNova=false;
    this.kineticEchoes = [];
    this.drones = [];
    this.bursts = [];
    this.triggerCount = this.staticDistance = this.linkAt = this.lastTrigger = 0;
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
    this.legacySlots = 1;
    this.legacyGold = [];
    this.relicsAtStart = new Set(this.unlockedRelics);
    this.jackpotPlanted = false;
    this.clearTransient();
    this.generate();
    this.resetDefense();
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
    if (previousVersion >= 4) oldHealth = new Uint8Array(CELL_COUNT);
    for (let index = 0; index < CELL_COUNT; index++) {
      const type = this.specialType[index];
      // Preserve armor perks independently of the uniform 100 HP durability.
      const vein=(Math.imul(index ^ this.seed,0x9e3779b1)>>>0)%100;
      this.armored[index]=type===TILE_TYPE.NONE ? vein<10 : type===TILE_TYPE.VAULT_WALL;
      if(previousVersion<4) continue;
      // Reconstruct historical maxima only for migration.
      let hp = 20;
      if (type === TILE_TYPE.VAULT_WALL) {
        const depth = Math.max(Math.abs((index % WORLD.columns + .5) / WORLD.columns * 2 - 1),
          Math.abs((Math.floor(index / WORLD.columns) + .5) / WORLD.rows * 2 - 1));
        hp = 35 + Math.round(clamp((depth - .28) / .71, 0, 1) * 15);
      } else if (this.goldValue[index] === 2) {
        hp = 30;
      } else if (type === TILE_TYPE.RELIC_QUAD) {
        hp = this.maxHealth[index] >= 5 ? 28 : 24;
      } else if (type !== TILE_TYPE.NONE && type !== TILE_TYPE.GOLD) {
        hp = this.maxHealth[index] > 60 ? 26 : 22;
      }
      if(previousVersion===12) hp=type===TILE_TYPE.NONE ? (vein<2?45:vein<10?40:30) : Math.max(30,hp);
      oldHealth[index]=hp*HP_UNITS;
    }
    this.health.fill(STANDARD_HP*HP_UNITS);
    this.maxHealth.fill(STANDARD_HP*HP_UNITS);
    return oldHealth;
  }

  launchShard() {
    const origin = this.homeBase || { x: WORLD.width / 2, y: WORLD.height / 2 };
    for (const angle of [-Math.PI / 2, Math.PI / 6, Math.PI * 5 / 6]) this.queuePulse(origin, angle);
  }

  // Run only on deployment and restore. The first mineable ring around both
  // HomeBase and Rival Citadel starts at 30 HP and scales up to 500 HP in deep space.
  scaleTerrain(home, rival = null) {
    const {columns,rows}=WORLD;
    const x=home%columns, y=Math.floor(home/columns);
    const hasRival=Number.isInteger(rival) && rival>=0 && rival<CELL_COUNT;
    const rx=hasRival ? rival%columns : -1, ry=hasRival ? Math.floor(rival/columns) : -1;
    let far=0;
    if(hasRival) {
      for(let sr=0;sr<rows;sr+=15) for(let sc=0;sc<columns;sc+=20) {
        const d=Math.min(Math.hypot(sc-x,sr-y), Math.hypot(sc-rx,sr-ry));
        if(d>far) far=d;
      }
      for(const [sc,sr] of [[0,0],[columns-1,0],[0,rows-1],[columns-1,rows-1]]) {
        const d=Math.min(Math.hypot(sc-x,sr-y), Math.hypot(sc-rx,sr-ry));
        if(d>far) far=d;
      }
      far=Math.max(40, far);
    } else {
      far=Math.hypot(Math.max(x,columns-1-x),Math.max(y,rows-1-y));
    }
    const slope=(MAX_VOID_HP-MIN_VOID_HP)/Math.max(1, far-2);
    for(let row=0;row<rows;row++) {
      const dy2=(row-y)**2;
      const rdy2=hasRival ? (row-ry)**2 : 0;
      for(let col=0;col<columns;col++) {
        const i=row*columns+col;
        const dHome=(col-x)**2+dy2;
        const dMin=hasRival ? Math.sqrt(Math.min(dHome, (col-rx)**2+rdy2)) : Math.sqrt(dHome);
        const type=this.specialType[i];
        const mult=type===TILE_TYPE.VAULT_WALL ? 1.65 : type===TILE_TYPE.RELIC_QUAD ? 1.35 : 1;
        const max=Math.min(MAX_VOID_HP*HP_UNITS, Math.round((MIN_VOID_HP+Math.round(Math.max(0,dMin-2)*slope))*mult)*HP_UNITS);
        const hp=this.health[i], old=this.maxHealth[i];
        this.health[i]=hp===old ? max : hp===0 ? 0 : clamp(Math.round(hp*max/old),1,max-1);
        this.maxHealth[i]=max;
      }
    }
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
      const value = index * 1024 + health;
      damage.push(value & 255, (value >>> 8) & 255, (value >>> 16) & 255, value >>> 24);
    }
    return { version: SAVE_VERSION, defense:this.defenseSave(), seeded:[...this.seeded], novaShots:this.novaShots, freeNova:this.freeNova, damageChargeBuffer: this.damageChargeBuffer, seed: this.seed, charge: this.charge, points: this.points, pulseShots: this.pulseShots, triggerCount:this.triggerCount,
      ranks: { ...this.ranks }, skillSpent: this.skillSpent, openingUsed: this.openingUsed, extraTreasures: [...this.extraTreasures], jackpotPlanted: this.jackpotPlanted,
      unlockedRelics: [...this.unlockedRelics], relicsAtStart: [...this.relicsAtStart],
      legacyGold: [...this.legacyGold], pendingMines: this.pendingMines.map(mine =>
        ({ index: mine.index, depth: mine.depth, delay: Math.max(0, mine.at - this.time) })),
      legacySlots: this.legacySlots, turrets: [...this.turrets.keys()], damage: new Uint8Array(damage) };
  }

  restore(data) {
    if (data?.version >= 9 && (!Number.isSafeInteger(data.triggerCount) || data.triggerCount < 0)) return false;
    if (data?.version>=10 && (!Number.isSafeInteger(data.novaShots) || data.novaShots<0 ||
      typeof data.freeNova!=='boolean' || !Array.isArray(data.seeded) || data.seeded.length>1024 ||
      data.seeded.some(i=>!Number.isInteger(i)||i<0||i>=CELL_COUNT))) return false;
    const deep = data?.version >= 4;
    const stride = deep ? 4 : 3;
    const shift = data?.version>=14 ? 10 : data?.version>=13 ? 8 : deep ? 7 : 3;
    const mask = (1 << shift) - 1;
    const packedAt = offset => data.damage[offset] + data.damage[offset + 1] * 256 +
      data.damage[offset + 2] * 65536 + (deep ? data.damage[offset + 3] * 16777216 : 0);
    if (![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, SAVE_VERSION].includes(data?.version) || !Number.isInteger(data.seed) || data.seed < 0 || data.seed > 0xffffffff ||
        typeof data.charge !== "number" || !Number.isSafeInteger(data.charge*2) || data.charge<0 || !Number.isSafeInteger(data.points) || data.points<0 ||
        !(data.damage instanceof Uint8Array) || data.damage.length % stride !== 0 ||
        data.damage.length > CELL_COUNT * stride || (deep && (!Number.isInteger(data.damageChargeBuffer) ||
          data.damageChargeBuffer < 0 || data.damageChargeBuffer >= 10 * HP_UNITS))) return false;

    if (data.version >= 7 && (!Array.isArray(data.turrets) || data.turrets.length > (data.version>=11 ? CELL_COUNT : data.version===9 ? 12 : MAX_TURRETS) ||
        data.turrets.some(index => !Number.isInteger(index) || index < 0 || index >= CELL_COUNT) ||
        new Set(data.turrets).size !== data.turrets.length)) return false;

    if(data.version>=11 && !this.validDefense(data.defense,data.turrets)) return false;
    const combatCount = data.version>=11 ? data.defense.allies.filter(t=>!t[5]).length : Math.min(MAX_TURRETS,data.turrets?.length||0);
    if(combatCount>MAX_TURRETS) return false;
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
        !Array.isArray(data.pendingMines) || data.pendingMines.length > BURIED_COUNTS.mines+1024 ||
        data.pendingMines.some(mine => !mine || !Number.isInteger(mine.index) || mine.index < 0 ||
          mine.index >= CELL_COUNT || !Number.isInteger(mine.depth) || mine.depth < 0 ||
          mine.depth > BURIED_COUNTS.mines+1024 || !Number.isFinite(mine.delay) || mine.delay < 0 || mine.delay > .061) ||
        new Set(data.pendingMines.map(mine => mine.index)).size !== data.pendingMines.length)) return false;

    let previous = -1;
    for (let offset = 0; offset < data.damage.length; offset += stride) {
      const value = packedAt(offset);
      const index = value >>> shift;
      if (index <= previous || index >= CELL_COUNT || (value & mask) > (shift===10 ? MAX_VOID_HP*HP_UNITS : shift===8 ? STANDARD_HP*HP_UNITS : deep ? 100 : current ? 7 : 4)) return false;
      previous = index;
    }

    this.seed = data.seed;
    this.unlockedRelics = new Set(current ? data.unlockedRelics : []);
    this.relicsAtStart = new Set(current ? data.relicsAtStart : []);
    this.legacyGold = current ? [...data.legacyGold] : legacy ? [] : [...data.extraTreasures];
    const oldHealth = this.generate(data.version>=13 ? 0 : data.version);
    // Current saves already store radial damage in half-HP units.
    if(data.version>=14 && data.defense?.home) {
      this.scaleTerrain(data.defense.home[0], data.version>=16 ? data.defense?.rival?.base?.[0] : null);
    }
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
      const health = !oldHealth || !saved ? Math.min(saved, maxHealth)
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
    if(data.version>=10) {
      this.novaShots=data.novaShots;
      this.freeNova=data.freeNova && !!this.stats.arsenal.thermal_venting;
      for(const i of data.seeded) if(!this.specialType[i]) {
        this.seeded.add(i);
        this.specialType[i]=TILE_TYPE.VOLATILE_MINE;
      }
    }
    this.triggerCount = data.version >= 9 ? data.triggerCount : this.pulseShots;
    this.legacySlots = data.version >= 7 ? Math.max(1, combatCount - this.stats.ballistics.auto_turret_beacon,
      Number.isInteger(data.legacySlots) && data.legacySlots <= TURRET_UNLOCKS.length + 1 ? data.legacySlots : 1) : 1;
    this.turrets = new Map((data.version >= 7 ? data.turrets.slice(0,data.version===9 ? MAX_TURRETS : CELL_COUNT) : [])
      .map(index => [index, this.createTurret(index)]));
    this.loadDefense(data.version>=11 ? data.defense : null, data.version);
    if(this.homeBase && !this.rival.base) this.deployRivalBase();
    if(data.version<16 && this.homeBase) this.scaleTerrain(this.homeBase.index, this.rival.base?.index);
    this.syncStructureStats();
    this.syncRivalStructureStats();
    this.secureHomeBase();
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
    return mini ? stats.miniLife : stats.lifespan + this.explorationLife + (mode === 3 ? stats.tachyonLife : mode === 2 ? stats.phaseLife : 0);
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
      if (!this.stats.ricochetInterval) ball.charged = false;
    }
    this.syncStructureStats();
    this.remaining.clear();
    if (this.cleared >= this.cleanupStart) this.trackRemaining();
  }

  syncStructureStats() {
    const d = this.stats.defense;
    if (this.homeBase) {
      const targetMax = Math.round((HOME_BASE_HP + d.baseHpBonus) * d.structureScale);
      if (targetMax !== this.homeBase.maxHp) {
        const ratio = this.homeBase.maxHp ? this.homeBase.hp / this.homeBase.maxHp : 1;
        this.homeBase.baseHp = HOME_BASE_HP + d.baseHpBonus;
        this.homeBase.maxHp = targetMax;
        this.homeBase.hp = clamp(Math.round(ratio * targetMax), 1, targetMax);
      }
    }
    for (const field of this.fields.values()) {
      const tier = clamp(Math.round((field.maxHp / (field.appliedScale || 1) - WALL_HP) / WALL_STEP), 0, 5);
      const nextBase = Math.round(WALL_HP * d.shieldHpScale);
      const nextMax = Math.round((WALL_HP + tier * WALL_STEP) * d.shieldHpScale);
      const ratio = field.maxHp ? field.hp / field.maxHp : 1;
      field.appliedScale = d.shieldHpScale;
      field.baseHp = nextBase;
      field.maxHp = nextMax;
      field.hp = clamp(Math.round(ratio * nextMax), 1, nextMax);
    }
    for (const turret of this.turrets.values()) {
      const nextMax = Math.round(TURRET_BASE_HP * d.structureScale);
      if (nextMax !== turret.maxHp) {
        const ratio = turret.maxHp ? turret.hp / turret.maxHp : 1;
        turret.baseHp = nextMax;
        turret.maxHp = nextMax;
        turret.hp = clamp(Math.round(ratio * nextMax), 1, nextMax);
      }
    }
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
        if (this.health[index] && !this.footprints[index] && this.specialType[index] === TILE_TYPE.NONE) {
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
    this.freeNova=false;
    this.novaShots=this.chains.length=this.plasma.length=0;
    this.heated.clear();
    this.bursts.length = this.drones.length = 0;
    const combat=[...this.turrets.values()].filter(t=>!t.repair);
    while (combat.length>this.turretLimit) {
      const t=combat.pop();
      this.turrets.delete(t.index);
      this.baseLinks=null;
      for(const rank of [t.cadence,t.power,!!t.repair,t.mode]) this.minedBlocks+=25*rank*(rank+1)/2;
      this.minedBlocks+=t.repair?REPAIR_COST:this.turretBuildCost;
    }
    for (const turret of this.turrets.values()) turret.volleys=0;
    this.nextShot = this.time;
    this.onEvent('respec');
    return refund;
  }

  makeBall(mode, origin, angle, mini = false) {
    const speed = Math.min(MAX_KINETIC_SPEED, this.speedFor(this.stats, mode, mini));
    return {
      x: clamp(origin.x, 0, WORLD.width - .001), y: clamp(origin.y, 0, WORLD.height - .001),
      vx: speed * Math.cos(angle), vy: speed * Math.sin(angle), mode, mini, cargoBlocks:0, cargoCharge:0, bonusDamage: 0, playerSpecial: false,
      nextBullet:0, turretCadence: origin.turretCadence ?? origin.cadence ?? 0,
      firstFlight: !mini, life: this.lifeFor(this.stats, mode, mini), skillAt: 0, prismAt: 0, hasPrismSplit: false, bounceCount: 0, charged: false, reactionAt: 0,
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

  get turretBuildCost() {
    return Math.max(20, TURRET_BASE_COST - this.stats.defense.turretDiscount);
  }

  createTurret(index) {
    const maxHp = Math.round(TURRET_BASE_HP * this.stats.defense.structureScale);
    return {
      ...this.structure(index, maxHp), cadence:0, power:0, mode:0,
      x: (index % WORLD.columns + .5) * WORLD.tile,
      y: (Math.floor(index / WORLD.columns) + .5) * WORLD.tile,
      angle: index * TURRET_SWEEP % (Math.PI * 2),
      nextShot: this.time,
    };
  }

  get combatTurretCount() {
    let count=0;
    for(const t of this.turrets.values()) if(!t.repair) count++;
    return count;
  }

  get turretLimit() {
    let slots = 1;
    for (const threshold of TURRET_UNLOCKS) if (this.cleared >= threshold) slots++;
    return Math.min(MAX_TURRETS, Math.max(this.legacySlots, slots) + this.stats.ballistics.auto_turret_beacon);
  }

  get nextUnlock() {
    if (this.turretLimit>=MAX_TURRETS) return undefined;
    return TURRET_UNLOCKS[this.turretLimit - this.stats.ballistics.auto_turret_beacon - 1];
  }

  canLaunch({ x, y }) {
    if (!(x >= 0 && y >= 0 && x < WORLD.width && y < WORLD.height)) return false;
    const i=Math.floor(y/WORLD.tile)*WORLD.columns+Math.floor(x/WORLD.tile);
    return !this.homeBase || (!this.health[i] && !this.hostileAt(i));
  }

  // Defense entities occupy cleared cells independently of the terrain buffers.
  get fieldNumber() { return Math.min(12,1+Math.floor(this.cleared/18000)); }
  get fieldCost() { return 15+3*this.fields.size; }
  structure(index,baseHp) {
    return {index,x:(index%WORLD.columns+.5)*WORLD.tile,y:(Math.floor(index/WORLD.columns)+.5)*WORLD.tile,
      hp:baseHp,maxHp:baseHp,baseHp};
  }

  get rivalBase() { return this.rival?.base || null; }
  get rivalFieldCost() { return 15 + 3 * this.rival.fields.size; }
  get rivalTurretBuildCost() {
    return Math.max(20, TURRET_BASE_COST - this.rival.stats.defense.turretDiscount);
  }
  get rivalCombatTurretCount() {
    let count = 0;
    for (const t of this.rival.turrets.values()) if (!t.repair) count++;
    return count;
  }
  get rivalTurretLimit() {
    let slots = 1;
    for (const threshold of TURRET_UNLOCKS) if (this.rival.cleared >= threshold) slots++;
    return Math.min(MAX_TURRETS, slots + this.rival.stats.ballistics.auto_turret_beacon);
  }

  resetDefense(populate=true) {
    this.homeBase=null;
    this.baseLinks=null;
    this.baseAuraLinks=null;
    this.drops=new Map();
    this.pendingBlocks=this.pendingCharge=0;
    this.minedBlocks=0;
    this.fields=new Map();
    this.enemies=new Map();
    this.activeEnemies=new Map();
    this.footprints=new Uint8Array(CELL_COUNT);
    this.barriers=new Map();
    this.hostiles=[];
    this.deployedEnemies=0;
    this.nextShooter=0;
    const rivalRanks=emptyRanks();
    this.rival={
      base:null, blocks:0, charge:0, pendingBlocks:0, pendingCharge:0,
      cleared:0, points:0, skillSpent:0, vaultedGold:0,
      ranks:rivalRanks, stats:computeSkillModifiers(rivalRanks),
      fields:new Map(), turrets:new Map(), balls:[], pendingBalls:[],
      links:null, auraLinks:null, cavern:new Set(), frontier:[],
      cursor:null, nextShot:0, nextBuild:0, nextScan:0, holdSince:0,
      pulseShots:0, triggerCount:0, novaShots:0, freeNova:false,
      aim:0, rebootUntil:0, raidsDefeated:0,
    };
    if(populate) this.buryEnemies();
  }

  get safeZoneVisible() {
    // A defeated enemy still counts as discovered, including after a reload.
    return !this.activeEnemies.size && this.enemies.size===this.deployedEnemies;
  }

  insideSafeZone(i) {
    if(this.homeBase) {
      const home=this.homeBase.index;
      const dx=i%WORLD.columns-home%WORLD.columns;
      const dy=Math.floor(i/WORLD.columns)-Math.floor(home/WORLD.columns);
      if(dx*dx+dy*dy<=SAFE_ZONE_RADIUS**2) return true;
    }
    if(this.rival?.base) {
      const rv=this.rival.base.index;
      const dx=i%WORLD.columns-rv%WORLD.columns;
      const dy=Math.floor(i/WORLD.columns)-Math.floor(rv/WORLD.columns);
      if(dx*dx+dy*dy<=SAFE_ZONE_RADIUS**2) return true;
    }
    return false;
  }

  enemyMaxHpAt(index) {
    if(!this.homeBase) return ENEMY_HP;
    const hx=this.homeBase.index%WORLD.columns, hy=Math.floor(this.homeBase.index/WORLD.columns);
    const far=Math.max(40, Math.hypot(Math.max(hx,WORLD.columns-1-hx),Math.max(hy,WORLD.rows-1-hy)));
    let dist=Math.hypot(index%WORLD.columns-hx, Math.floor(index/WORLD.columns)-hy);
    if(this.rival?.base) {
      const rx=this.rival.base.index%WORLD.columns, ry=Math.floor(this.rival.base.index/WORLD.columns);
      dist=Math.min(dist, Math.hypot(index%WORLD.columns-rx, Math.floor(index/WORLD.columns)-ry));
    }
    const t=clamp((dist-SAFE_ZONE_RADIUS)/Math.max(1,far-SAFE_ZONE_RADIUS), 0, 1);
    return Math.round(MIN_ENEMY_HP + (ENEMY_HP - MIN_ENEMY_HP) * t);
  }

  // The base location is unknown during terrain generation. Recheck only
  // buried enemies when deploying or loading a run, preserving active fights.
  secureHomeBase() {
    for(const [i,e] of this.enemies) {
      if(e.buried && this.enemyCells(i).some(cell=>this.insideSafeZone(cell))) {
        this.enemies.delete(i);
        this.deployedEnemies--;
      } else if(e.buried && e.hp===e.maxHp) {
        e.baseHp=e.maxHp=e.hp=this.enemyMaxHpAt(i);
      }
    }
    this.buryEnemies();
  }

  enemyCells(i) {
    const x=i%WORLD.columns, y=Math.floor(i/WORLD.columns);
    const cells=[i];
    for(const [dx,dy] of NEIGHBORS) {
      if(this.grid[y+dy]?.[x+dx]!==undefined) cells.push(i+dy*WORLD.columns+dx);
    }
    return cells;
  }

  buryEnemies() {
    this.footprints.fill(0);
    this.activeEnemies.clear();
    for(const [i,e] of this.enemies) {
      for(const j of this.enemyCells(i)) this.footprints[j]=1;
      if(!e.buried) this.activeEnemies.set(i,e);
    }
    if(this.deployedEnemies>=MAX_ENEMIES) return;

    // Balance 60×60 sampling regions without drawing boundaries on the map.
    // A seeded permutation visits each candidate once per spacing pass.
    const side=60, area=side*side, across=WORLD.columns/side;
    let seed=this.seed;
    const random=n=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      return Math.floor(seed/4294967296*n);
    };
    const order=Uint16Array.from({length:area},(_,i)=>i);
    const regions=Array.from({length:CELL_COUNT/area},(_,id)=>({
      start:(id%across)*side+Math.floor(id/across)*side*WORLD.columns,
      count:0,order:order.slice(),cursor:0
    }));
    for(const i of this.enemies.keys()) {
      regions[Math.floor(i%WORLD.columns/side)+across*Math.floor(i/(WORLD.columns*side))].count++;
    }
    for(let j=regions.length-1;j>0;j--) {
      const k=random(j+1);
      [regions[j],regions[k]]=[regions[k],regions[j]];
    }
    // Prefer a four-block gap between centers. Fill dense areas with non-overlapping 3×3 footprints.
    const excluded=new Uint8Array(CELL_COUNT);
    const mark=i=>{
      const x=i%WORLD.columns, y=Math.floor(i/WORLD.columns);
      for(let dy=-3;dy<=3;dy++) {
        const row=y+dy;
        if(row<0 || row>=WORLD.rows) continue;
        const width=Math.floor(Math.sqrt(15-dy*dy));
        const base=row*WORLD.columns;
        excluded.fill(1,base+Math.max(0,x-width),base+Math.min(WORLD.columns,x+width+1));
      }
    };
    for(const i of this.enemies.keys()) mark(i);
    for(const spaced of [true,false]) {
      for(const region of regions) region.cursor=0;
      let remaining=regions;
      while(remaining.length) {
        const lowest=Math.min(...remaining.map(r=>r.count));
        for(const r of remaining) {
          if(r.count!==lowest) continue;
          while(r.cursor<area) {
            const pick=r.cursor+random(area-r.cursor);
            const local=r.order[pick];
            r.order[pick]=r.order[r.cursor];
            r.order[r.cursor++]=local;
            const i=r.start+local%side+Math.floor(local/side)*WORLD.columns;
            if((spaced && excluded[i]) || this.footprints[i] || !this.health[i] || this.specialType[i]) continue;
            const cells=this.enemyCells(i);
            if(cells.length!==9 || cells.some(j=>this.footprints[j] || this.specialType[j] ||
              this.health[j]!==this.maxHealth[j] || this.insideSafeZone(j))) continue;
            for(const j of cells) this.footprints[j]=1;
            this.enemies.set(i,{...this.structure(i,this.enemyMaxHpAt(i)),buried:true,angle:0});
            if(spaced) mark(i);
            r.count++;
            if(++this.deployedEnemies>=MAX_ENEMIES) return;
            break;
          }
        }
        remaining=remaining.filter(r=>r.cursor<area);
      }
    }
  }

  revealEnemy(e,mode,source) {
    e.buried=false;
    e.nextShot=this.time+2.4-.04*(this.fieldNumber-1);
    e.fortifyAt=this.time;
    this.activeEnemies.set(e.index,e);
    // Use normal mining accounting without duplicating rewards on cleared floor.
    for(const i of this.enemyCells(e.index)) {
      if(!this.health[i] || this.enemies.has(i)) continue;
      this.mine(i%WORLD.columns,Math.floor(i/WORLD.columns),mode,this.health[i]/HP_UNITS,-1,source);
    }
    this.onEvent('defense',{kind:'awake',index:e.index});
  }

  // Cache the edge-connected component. Set iteration visits newly added
  // neighbors, so even long or circular walls require no recursive traversal.
  ensureBaseLinks() {
    if(!this.baseLinks && this.homeBase) {
      const links=new Set([this.homeBase.index]);
      const visit=i=>{
        if(this.fields.has(i) || this.turrets.has(i)) links.add(i);
      };
      for(const i of links) {
        const col=i%WORLD.columns;
        if(col>0) visit(i-1);
        if(col<WORLD.columns-1) visit(i+1);
        if(i>=WORLD.columns) visit(i-WORLD.columns);
        if(i+WORLD.columns<CELL_COUNT) visit(i+WORLD.columns);
      }
      this.baseLinks=links;
      this.baseAuraLinks=null;
    }
    return this.baseLinks;
  }

  isLinkedStructure(index) {
    if(!this.homeBase) return false;
    return this.ensureBaseLinks().has(index);
  }

  isDropOff(index) {
    if(!this.homeBase) return false;
    const links=this.ensureBaseLinks();
    if(links.has(index)) return true;
    const aura=this.stats.defense.dropAura;
    if(!aura) return false;
    if(!this.baseAuraLinks) {
      const expanded=new Set(links);
      for(const base of links) {
        const bx=base%WORLD.columns, by=Math.floor(base/WORLD.columns);
        for(let dy=-aura;dy<=aura;dy++) {
          const r=by+dy;
          if(r<0 || r>=WORLD.rows) continue;
          for(let dx=-aura;dx<=aura;dx++) {
            const c=bx+dx;
            if(c>=0 && c<WORLD.columns) expanded.add(r*WORLD.columns+c);
          }
        }
      }
      this.baseAuraLinks=expanded;
    }
    return this.baseAuraLinks.has(index);
  }

  ensureRivalLinks() {
    const rv=this.rival;
    if(!rv?.base) return new Set();
    if(!rv.links) {
      const links=new Set([rv.base.index]);
      const visit=i=>{
        if(rv.fields.has(i) || rv.turrets.has(i)) links.add(i);
      };
      for(const i of links) {
        const col=i%WORLD.columns;
        if(col>0) visit(i-1);
        if(col<WORLD.columns-1) visit(i+1);
        if(i>=WORLD.columns) visit(i-WORLD.columns);
        if(i+WORLD.columns<CELL_COUNT) visit(i+WORLD.columns);
      }
      rv.links=links;
      rv.auraLinks=null;
    }
    return rv.links;
  }

  isRivalLinkedStructure(index) {
    if(!this.rival?.base) return false;
    return this.ensureRivalLinks().has(index);
  }

  isRivalDropOff(index) {
    const rv=this.rival;
    if(!rv?.base) return false;
    const links=this.ensureRivalLinks();
    if(links.has(index)) return true;
    const aura=rv.stats.defense.dropAura;
    if(!aura) return false;
    if(!rv.auraLinks) {
      const expanded=new Set(links);
      for(const base of links) {
        const bx=base%WORLD.columns, by=Math.floor(base/WORLD.columns);
        for(let dy=-aura;dy<=aura;dy++) {
          const r=by+dy;
          if(r<0 || r>=WORLD.rows) continue;
          for(let dx=-aura;dx<=aura;dx++) {
            const c=bx+dx;
            if(c>=0 && c<WORLD.columns) expanded.add(r*WORLD.columns+c);
          }
        }
      }
      rv.auraLinks=expanded;
    }
    return rv.auraLinks.has(index);
  }

  friendlyAt(i) {
    return this.homeBase?.index===i ? this.homeBase : this.fields.get(i) || this.turrets.get(i);
  }

  rivalAt(i) {
    const rv=this.rival;
    if(!rv?.base) return undefined;
    return rv.base.index===i ? rv.base : rv.fields.get(i) || rv.turrets.get(i);
  }

  hostileAt(i) {
    const e=this.enemies.get(i);
    if(e && !e.buried) return e;
    return this.barriers.get(i) || this.rivalAt(i);
  }

  editShield(from,to=null) {
    const shield=this.fields.get(from);
    if(!shield) return false;
    if(to!==null) {
      if(!Number.isInteger(to) || to<0 || to>=CELL_COUNT || this.health[to] ||
          this.friendlyAt(to) || this.hostileAt(to) || this.specialType[to]===TILE_TYPE.PRISM) return false;
      const {x,y}=this.structure(to,shield.baseHp);
      Object.assign(shield,{index:to,x,y});
      this.fields.set(to,shield);
    }
    this.fields.delete(from);
    this.baseLinks=this.baseAuraLinks=null;
    this.onEvent('defense',{kind:to===null?'removed':'moved',index:to??from});
    return true;
  }

  fortifyCost(i) {
    const wall=this.fields.get(i);
    if(!wall) return this.friendlyAt(i)?10:this.fieldCost;
    if(wall.maxHp>=2*wall.baseHp) return 10;
    const step=Math.max(1, Math.round(WALL_STEP*(wall.appliedScale||1)));
    return 10*(1+clamp(Math.round((wall.maxHp-wall.baseHp)/step),0,4));
  }

  fortify(i) {
    if(!this.homeBase || !Number.isInteger(i) || i<0 || i>=CELL_COUNT || this.health[i]) return 'solid';
    const ally=this.friendlyAt(i);
    if(this.hostileAt(i) || (!ally && this.specialType[i]===TILE_TYPE.PRISM)) return 'occupied';
    const cost=this.fortifyCost(i);
    if(ally && ally.hp>=ally.maxHp && ally.maxHp>=2*ally.baseHp) return 'full';
    if(this.minedBlocks<cost) return 'funds';
    this.minedBlocks-=cost;
    const d=this.stats.defense;
    if(ally) {
      const isField=this.fields.has(i);
      const scale=isField ? WALL_SCALE*(ally.appliedScale||d.shieldHpScale) : 1;
      if(isField) ally.maxHp=Math.min(2*ally.baseHp,ally.maxHp+Math.round(5*scale));
      else ally.maxHp=Math.min(2*ally.baseHp,ally.maxHp+20);
      ally.hp=Math.min(ally.maxHp,ally.hp+Math.round(d.repair*(isField?WALL_SCALE/3:1)));
    } else {
      const base=Math.round(WALL_HP*d.shieldHpScale);
      this.fields.set(i,{...this.structure(i,base),appliedScale:d.shieldHpScale});
    }
    if(!ally) this.baseLinks=this.baseAuraLinks=null;
    this.onEvent('defense',{kind:ally?'repair':'shield',index:i});
    return ally?'repaired':'built';
  }

  damageEnemy(i,amount,source=null) {
    const target=this.hostileAt(i);
    if(!target || amount<=0) return false;
    const rv=this.rival;
    const rd=rv.stats.defense;
    const isRivalShield=rv.fields.has(i);
    const reduction=isRivalShield ? rd.shieldReduction : target===rv.base ? rd.baseReduction : 0;
    target.hp-=amount*(1-reduction);
    if(isRivalShield) rv.charge+=rv.stats.kinetic.wall_capacitor;
    let kind='strike';
    if(target.hp<=0) {
      if(target===rv.base) {
        const lostBlocks=Math.floor(rv.blocks*.5);
        const retainedCharge=Math.floor(rv.charge*rd.rebootRetention*2)/2;
        const lostCharge=Math.max(0, Math.floor(rv.charge - retainedCharge));
        const stolenBlocks=Math.max(120, lostBlocks);
        const stolenCharge=Math.max(100, lostCharge);
        const recoveredGold=rv.vaultedGold||0;
        rv.blocks-=lostBlocks;
        rv.charge=retainedCharge;
        rv.vaultedGold=0;
        rv.base.hp=Math.round(rv.base.maxHp*.5);
        rv.rebootUntil=this.time+15;
        rv.raidsDefeated++;
        for(const b of rv.balls) if(Math.hypot(b.x-rv.base.x,b.y-rv.base.y)<=WORLD.tile*10) b.life=0;
        this.collect(source,stolenBlocks,stolenCharge);
        const bonusPoints=3+recoveredGold;
        this.points+=bonusPoints;
        this.onEvent('defense',{kind:'rival-reboot',index:i,blocks:stolenBlocks,charge:stolenCharge,points:bonusPoints});
        return true;
      } else if(rv.turrets.delete(i)) {
        rv.links=rv.auraLinks=null;
        this.collect(source,25,30);
        const bonus=this.roll(.35+this.stats.goldYield);
        if(bonus) this.points++;
        kind=bonus?'rival-jackpot':'rival-destroyed';
      } else if(rv.fields.delete(i)) {
        rv.links=rv.auraLinks=null;
        this.collect(source,5,8);
        kind='rival-shield-down';
      } else if(this.enemies.delete(i)) {
        this.activeEnemies.delete(i);
        this.collect(source,20,25+this.stats.battery*2);
        const bonus=this.roll(.25+this.stats.goldYield);
        if(bonus) this.points++;
        kind=bonus?'jackpot':'destroyed';
      } else this.barriers.delete(i);
    }
    this.onEvent('defense',{kind,index:i});
    return true;
  }

  damageAlly(ally, rawDamage = 8) {
    const d=this.stats.defense;
    const shield=this.fields.has(ally.index);
    const reduction=shield ? d.shieldReduction : ally===this.homeBase ? d.baseReduction : 0;
    ally.hp-=rawDamage*(1-reduction);
    if(shield) this.charge+=this.stats.kinetic.wall_capacitor;
    let kind='damage';
    if(ally.hp<=0) {
      if(ally===this.homeBase) {
        this.charge=Math.floor(this.charge*d.rebootRetention*2)/2;
        this.minedBlocks=Math.floor(this.minedBlocks/2);
        ally.hp=Math.round(ally.maxHp/2);
        for(const b of this.hostiles) if(Math.hypot(b.x-ally.x,b.y-ally.y)<=WORLD.tile*10) b.life=0;
        for(const b of this.rival.balls) if(Math.hypot(b.x-ally.x,b.y-ally.y)<=WORLD.tile*10) b.life=0;
        kind='reboot';
      } else {
        this.fields.delete(ally.index);
        this.baseLinks=this.baseAuraLinks=null;
        this.turrets.delete(ally.index);
        kind='lost';
      }
    }
    this.onEvent('defense',{kind,index:ally.index});
  }

  guardingAllyWall(i) {
    const isProtected=this.homeBase?.index===i || this.turrets.has(i);
    if(!isProtected || !this.fields.size) return null;
    const col=i%WORLD.columns, row=Math.floor(i/WORLD.columns);
    for(const [dx,dy] of NEIGHBORS) {
      const x=col+dx, y=row+dy;
      if(x<0 || x>=WORLD.columns || y<0 || y>=WORLD.rows) continue;
      const wall=this.fields.get(y*WORLD.columns+x);
      if(wall) return wall;
    }
    return null;
  }

  guardingWall(i) {
    const rv=this.rival;
    const isOutpost=this.enemies.has(i);
    const isRivalProtected=rv.base?.index===i || rv.turrets.has(i);
    if(!isOutpost && !isRivalProtected) return null;
    if(isOutpost && !this.barriers.size) return null;
    if(isRivalProtected && !rv.fields.size) return null;
    const col=i%WORLD.columns,row=Math.floor(i/WORLD.columns);
    for(const [dx,dy] of NEIGHBORS) {
      const x=col+dx, y=row+dy;
      if(x<0 || x>=WORLD.columns || y<0 || y>=WORLD.rows) continue;
      const cell=y*WORLD.columns+x;
      const wall=isOutpost ? this.barriers.get(cell) : rv.fields.get(cell);
      if(wall) return wall;
    }
    return null;
  }

  fortifyEnemy(e) {
    if(this.barriers.size>=MAX_BARRIERS) return;
    const options=[];
    for(const [dx,dy] of NEIGHBORS) {
      const x=e.index%WORLD.columns+dx, y=Math.floor(e.index/WORLD.columns)+dy;
      const i=y*WORLD.columns+x;
      const dot=dx*(this.homeBase.x-e.x)+dy*(this.homeBase.y-e.y);
      if(this.insideSafeZone(i) || this.grid[y]?.[x]!==0 || this.friendlyAt(i) || this.hostileAt(i) || this.specialType[i]===TILE_TYPE.PRISM) continue;
      options.push({i,score:dot/Math.hypot(dx,dy)});
    }
    for(const {i} of options.sort((a,b)=>b.score-a.score).slice(0,Math.min(2,MAX_BARRIERS-this.barriers.size))) this.barriers.set(i,this.structure(i,BARRIER_HP));
    if(options.length) this.onEvent('defense',{kind:'barrier',index:e.index});
  }

  nearest(origin,targets) {
    let best=null, distance=Infinity;
    for(const t of targets) {
      if(t.buried || t.life<=0) continue;
      const d=(origin.x-t.x)**2+(origin.y-t.y)**2;
      if(d<distance) { distance=d; best=t; }
    }
    return best;
  }

  // At high enemy counts, bound each scan to the gun's local grid square.
  *localEnemies(ball) {
    const r=Math.ceil(BALL_GUN.range/WORLD.tile);
    const x=Math.floor(ball.x/WORLD.tile), y=Math.floor(ball.y/WORLD.tile);
    for(let row=Math.max(0,y-r);row<=Math.min(WORLD.rows-1,y+r);row++) {
      for(let col=Math.max(0,x-r);col<=Math.min(WORLD.columns-1,x+r);col++) {
        const target=this.activeEnemies.get(row*WORLD.columns+col);
        if(target) yield target;
      }
    }
  }

  *hostileTargetsForGun(ball) {
    if (this.activeEnemies.size > 441) yield* this.localEnemies(ball);
    else yield* this.activeEnemies.values();
    if (this.rival.base) {
      yield this.rival.base;
      yield* this.rival.turrets.values();
    }
  }

  fireBallGun(ball) {
    if ((!this.activeEnemies.size && !this.rival.base) || ball.life<=0 || this.time<ball.nextBullet) return;
    // Scan only revealed targets. Limit misses to ten scans per second per ball.
    ball.nextBullet=this.time+.1;
    let best=BALL_GUN.range**2, target=null;
    for (const enemy of this.hostileTargetsForGun(ball)) {
      const d=(enemy.x-ball.x)**2+(enemy.y-ball.y)**2;
      if (d>best) continue;
      const aim=this.guardingWall(enemy.index) || enemy;
      const hit=this.bulletPath(ball,aim);
      if (hit) { best=d; target=hit; }
    }
    if (!target) return;
    ball.nextBullet=this.time+BALL_GUN.cooldown;
    this.kineticFX('bullet',ball,target.index%WORLD.columns,Math.floor(target.index/WORLD.columns),ball.mode);
    this.damageEnemy(target.index,this.stats.ballGunDamage,ball);
  }

  // Trace each crossed cell once. Bullets stop at rock and hit the first hostile surface.
  bulletPath(ball,aim) {
    const dx=aim.x-ball.x, dy=aim.y-ball.y;
    const sx=Math.sign(dx), sy=Math.sign(dy), size=WORLD.tile;
    let x=Math.floor(ball.x/size), y=Math.floor(ball.y/size);
    let tx=dx ? ((x+Number(dx>0))*size-ball.x)/dx : Infinity;
    let ty=dy ? ((y+Number(dy>0))*size-ball.y)/dy : Infinity;
    const limit=Math.abs(x-aim.index%WORLD.columns)+Math.abs(y-Math.floor(aim.index/WORLD.columns));
    for(let n=0;n<=limit;n++) {
      const i=y*WORLD.columns+x;
      if(this.health[i]) return null;
      const hit=this.hostileAt(i);
      if(hit) return this.guardingWall(i) || hit;
      const crossX=tx<=ty, crossY=ty<=tx;
      if(crossX) { x+=sx; tx+=size/Math.abs(dx); }
      if(crossY) { y+=sy; ty+=size/Math.abs(dy); }
    }
    return null;
  }

  buildPlayerBallGrid() {
    for(let idx=0; idx<this.balls.length; idx++) {
      const b=this.balls[idx];
      if(b.life<=0) { b._gridCell=-1; continue; }
      const c=this.cargoCell(b);
      b._gridCell=c;
      b._nextInCell=this.ballCellHead[c];
      this.ballCellHead[c]=idx;
    }
  }

  clearPlayerBallGrid() {
    for(let idx=0; idx<this.balls.length; idx++) {
      const c=this.balls[idx]._gridCell;
      if(c>=0) this.ballCellHead[c]=-1;
    }
  }

  collidePlayerBall(proj) {
    if(!this.balls.length) return false;
    const col=Math.floor(proj.x/WORLD.tile), row=Math.floor(proj.y/WORLD.tile);
    for(let dy=-1;dy<=1;dy++) {
      const r=row+dy;
      if(r<0 || r>=WORLD.rows) continue;
      for(let dx=-1;dx<=1;dx++) {
        const c=col+dx;
        if(c<0 || c>=WORLD.columns) continue;
        let idx=this.ballCellHead[r*WORLD.columns+c];
        while(idx>=0) {
          const pBall=this.balls[idx];
          if(pBall.life>0 && (pBall.x-proj.x)**2+(pBall.y-proj.y)**2<=36) {
            this.intercept(proj);
            return true;
          }
          idx=pBall._nextInCell;
        }
      }
    }
    return false;
  }

  damageVoidFromHostile(col, row, damage = SHOTS[0].damage) {
    if(col<0 || col>=WORLD.columns || row<0 || row>=WORLD.rows) return false;
    const index=row*WORLD.columns+col;
    const prev=this.health[index];
    if(!prev) return false;
    const protectedTile=this.treasures.has(index) || this.relicFor[index]>0;
    const floor=protectedTile ? 2*HP_UNITS : 0;
    if(prev<=floor) return false;
    const armor=this.armored[index] ? 1 : 1;
    const dealt=Math.min(prev-floor, Math.max(1, Math.round(damage*armor*HP_UNITS)));
    const next=this.health[index]=prev-dealt;
    if(!next) {
      this.cleared++;
      if(this.specialType[index]===TILE_TYPE.VOLATILE_MINE) {
        this.pendingMines.push({index, depth:0, at:this.time});
      }
      if(this.enemies.get(index)?.buried) this.revealEnemy(this.enemies.get(index), 0, null);
      const threshold=this.cleanupStart;
      if(this.cleared===threshold) this.trackRemaining();
      else if(this.cleared>threshold) this.remaining.delete(index);
      if(MILESTONES.has(this.cleared)) {
        const reward=this.cleared===CELL_COUNT?10:2;
        this.points+=reward;
        this.onEvent('milestone',{reward,cleared:this.cleared});
      }
    }
    this.onEvent('hit',{col,row,health:next,maxHealth:this.maxHealth[index],treasure:false,goldValue:0,mode:0});
    if(this.cleared===CELL_COUNT) this.onEvent('complete');
    return true;
  }

  updateDefense(dt) {
    if(!this.homeBase || this.cleared===CELL_COUNT) return;
    const regen=this.stats.defense.autoRegen;
    if(regen>0) {
      for(const index of this.ensureBaseLinks()) {
        const ally=this.friendlyAt(index);
        if(ally && ally.hp>0 && ally.hp<ally.maxHp) {
          const mult=this.fields.has(index)?3:1;
          ally.hp=Math.min(ally.maxHp, ally.hp+regen*mult*dt);
        }
      }
    }
    const targets=[this.homeBase,...this.turrets.values(),...(this.rival.base?[this.rival.base,...this.rival.turrets.values()]:[])];
    // Rotate priority so a full shot pool cannot starve later discoveries.
    const active=[...this.activeEnemies.values()];
    const start=this.nextShooter;
    for(let n=0;n<active.length;n++) {
      const pos=(start+n)%active.length;
      const e=active[pos];
      const t=this.nearest(e,targets);
      if(!t) continue;
      const delta=Math.atan2(t.y-e.y,t.x-e.x)-e.angle;
      e.angle+=clamp(Math.atan2(Math.sin(delta),Math.cos(delta)),-5*dt,5*dt);
      if(this.time>=e.nextShot && this.hostiles.length<MAX_HOSTILES) {
        this.nextShooter=pos+1;
        const speed=450*.75;
        this.hostiles.push({x:e.x,y:e.y,vx:speed*Math.cos(e.angle),vy:speed*Math.sin(e.angle),life:10,contact:-1});
        e.nextShot=this.time+2.4-.04*(this.fieldNumber-1);
      }
      if(this.time>=e.fortifyAt+1.5) {
        this.fortifyEnemy(e);
        e.fortifyAt=this.time+ENEMY_SHIELD_INTERVAL-1.5;
      }
    }
    if(!this.hostiles.length) return;
    this.buildPlayerBallGrid();
    // Small steps prevent shots crossing shields at low frame rates.
    const steps=Math.ceil(dt*337.5/5);
    const rv=this.rival;
    for(const b of this.hostiles) {
      b.life-=dt;
      const pSlow=this.stats.defense.slow;
      const rSlow=rv.base ? rv.stats.defense.slow : 0;
      const scale=pSlow && Math.hypot(b.x-this.homeBase.x,b.y-this.homeBase.y)<=7*WORLD.tile ? 1-pSlow :
        rSlow && Math.hypot(b.x-rv.base.x,b.y-rv.base.y)<=7*WORLD.tile ? 1-rSlow : 1;
      for(let n=0;n<steps && b.life>0;n++) {
        for(const axis of ['x','y']) {
          const v=axis==='x'?'vx':'vy';
          const old=b[axis];
          b[axis]+=b[v]*scale*dt/steps;
          const hitCol=Math.floor(b.x/WORLD.tile), hitRow=Math.floor(b.y/WORLD.tile);
          if(this.grid[hitRow]?.[hitCol]!==0) {
            if(hitCol>=0 && hitCol<WORLD.columns && hitRow>=0 && hitRow<WORLD.rows) {
              const hitIdx=hitRow*WORLD.columns+hitCol;
              if(b.contact!==hitIdx) {
                b.contact=hitIdx;
                this.damageVoidFromHostile(hitCol, hitRow, SHOTS[0].damage);
              }
            }
            b[axis]=old;
            b[v]*=-1;
          }
        }
        const i=Math.floor(b.y/WORLD.tile)*WORLD.columns+Math.floor(b.x/WORLD.tile);
        if(this.health[i]===0) b.contact=-1;
        const ally=this.friendlyAt(i);
        const rivalHit=!ally && this.rivalAt(i);
        if(ally) {
          b.life=0;
          this.damageAlly(this.guardingAllyWall(i) || ally);
        } else if(rivalHit) {
          b.life=0;
          const guarded=this.guardingWall(i) || rivalHit;
          this.damageEnemy(guarded.index, 8);
        } else {
          this.collidePlayerBall(b);
        }
      }
    }
    this.clearPlayerBallGrid();
    this.hostiles=this.hostiles.filter(b=>b.life>0);
  }

  intercept(b) {
    b.life=0;
    this.onEvent('clash',{x:b.x,y:b.y});
  }

  // Only projectile earnings travel. Deployment and independent world rewards
  // have no carrier and go directly into storage.
  collect(ball,blocks,charge) {
    if(!this.homeBase || ball?.cargoBlocks===undefined) {
      this.minedBlocks+=blocks;
      this.charge+=charge;
      return;
    }
    ball.cargoBlocks+=blocks;
    ball.cargoCharge+=charge;
    this.pendingBlocks+=blocks;
    this.pendingCharge+=charge;
  }

  cargoCell(ball) {
    return Math.floor(ball.y/WORLD.tile)*WORLD.columns+Math.floor(ball.x/WORLD.tile);
  }

  mergeDrop(map,ball) {
    const i=this.cargoCell(ball);
    const old=map.get(i);
    map.set(i,[(old?.[0]||0)+ball.cargoBlocks,(old?.[1]||0)+ball.cargoCharge]);
    return i;
  }

  dropCargo(ball) {
    if(!ball.cargoBlocks && !ball.cargoCharge) return;
    const index=this.mergeDrop(this.drops,ball);
    ball.cargoBlocks=ball.cargoCharge=0;
    this.onEvent('cargo',{index});
  }

  transferCargo(ball,index) {
    if(!this.homeBase) return;
    const vacuum=this.stats.cargoVacuum;
    if(this.drops.size) {
      if(vacuum>0) {
        const cx=index%WORLD.columns, cy=Math.floor(index/WORLD.columns);
        for(let dy=-vacuum;dy<=vacuum;dy++) {
          const r=cy+dy;
          if(r<0 || r>=WORLD.rows) continue;
          for(let dx=-vacuum;dx<=vacuum;dx++) {
            const c=cx+dx;
            if(c<0 || c>=WORLD.columns) continue;
            const cell=r*WORLD.columns+c;
            const load=this.drops.get(cell);
            if(load) {
              this.drops.delete(cell);
              ball.cargoBlocks+=load[0];
              ball.cargoCharge+=load[1];
              this.onEvent('cargo',{index:cell});
            }
          }
        }
      } else {
        const load=this.drops.get(index);
        if(load) {
          this.drops.delete(index);
          ball.cargoBlocks+=load[0];
          ball.cargoCharge+=load[1];
          this.onEvent('cargo',{index});
        }
      }
    }
    if((ball.cargoBlocks || ball.cargoCharge) && this.isDropOff(index)) this.bankCargo(ball,index);
  }

  bankCargo(ball,index) {
    const bonusCharge=Math.round(ball.cargoCharge*this.stats.deliveryBonus*2)/2;
    this.minedBlocks+=ball.cargoBlocks;
    this.charge+=ball.cargoCharge+bonusCharge;
    this.pendingBlocks=Math.max(0,this.pendingBlocks-ball.cargoBlocks);
    this.pendingCharge=Math.max(0,this.pendingCharge-ball.cargoCharge);
    ball.cargoBlocks=ball.cargoCharge=0;
    this.onEvent('cargo',{index,banked:true});
  }

  defenseSave() {
    // Projectiles are transient. Save their loads as pickups without mutating play.
    const drops=new Map(this.drops);
    for(const b of this.balls) if(b.cargoBlocks || b.cargoCharge) this.mergeDrop(drops,b);
    for(const b of this.rival.balls) if(b.cargoBlocks || b.cargoCharge) this.mergeDrop(drops,b);
    const pack=t=>[t.index,Math.round(t.hp*100)/100,t.maxHp];
    const rv=this.rival;
    return {
      drops:Array.from(drops,([i,v])=>[i,...v]),blocks:this.minedBlocks,home:this.homeBase && pack(this.homeBase),
      fields:Array.from(this.fields.values(),pack), allies:Array.from(this.turrets.values(),t=>[...pack(t),t.cadence,t.power,!!t.repair,t.mode]),
      barriers:Array.from(this.barriers.values(),pack),deployed:this.deployedEnemies,
      enemies:Array.from(this.enemies.values(),e=>[...pack(e),e.buried,e.angle,
        e.buried?0:Math.max(0,e.nextShot-this.time),e.buried?0:e.fortifyAt-this.time]),
      shots:this.hostiles.filter(b=>b.life>0).map(b=>[b.x,b.y,b.vx,b.vy,b.life]),
      rival:rv.base ? {
        base:pack(rv.base), blocks:Math.floor(rv.blocks), charge:Math.floor(rv.charge*2)/2,
        cleared:rv.cleared, reboot:Math.max(0,rv.rebootUntil-this.time), raids:rv.raidsDefeated,
        points:rv.points, spent:rv.skillSpent, vaulted:rv.vaultedGold, ranks:{...rv.ranks},
        fields:Array.from(rv.fields.values(),pack),
        turrets:Array.from(rv.turrets.values(),t=>[...pack(t),t.cadence,t.power,!!t.repair,t.mode]),
      } : null,
    };
  }

  validDefense(d,turrets) {
    const used=new Set();
    const valid=(row,base,limit=base*2)=>{
      if(!Array.isArray(row)) return false;
      const [i,h,m]=row;
      if(!Number.isInteger(i)||i<0||i>=CELL_COUNT||used.has(i)||!Number.isFinite(h)||h<=0||h>m||
        !Number.isInteger(m)||m<base||m>limit) return false;
      used.add(i);
      return true;
    };
    if(d?.drops!==undefined && (!Array.isArray(d.drops) || d.drops.length>CELL_COUNT ||
      new Set(d.drops.map(r=>r?.[0])).size!==d.drops.length ||
      !d.drops.every(r=>Array.isArray(r)&&r.length===3&&r.every(v=>Number.isFinite(v)&&v>=0&&v<=1e9)&&Number.isInteger(r[0])&&r[0]<CELL_COUNT))) return false;
    if(d?.rival!==undefined && d.rival!==null) {
      const rv=d.rival;
      if(typeof rv!=='object' || !valid(rv.base,100,20000) ||
        !Number.isSafeInteger(rv.blocks) || rv.blocks<0 || !Number.isFinite(rv.charge) || rv.charge<0 ||
        !Number.isSafeInteger(rv.cleared) || rv.cleared<0 || !Number.isFinite(rv.reboot) || rv.reboot<0 ||
        (rv.points!==undefined && (!Number.isSafeInteger(rv.points) || rv.points<0)) ||
        (rv.spent!==undefined && (!Number.isSafeInteger(rv.spent) || rv.spent<0)) ||
        (rv.vaulted!==undefined && (!Number.isSafeInteger(rv.vaulted) || rv.vaulted<0)) ||
        (rv.ranks!==undefined && !validRanks(rv.ranks, true)) ||
        !Array.isArray(rv.fields) || !rv.fields.every(t=>valid(t,25,25000)) ||
        !Array.isArray(rv.turrets) || !rv.turrets.every(t=>valid(t,40,10000) && t.length===7 &&
          [0,1,2,3].includes(t[6]) && typeof t[5]==='boolean' &&
          t.slice(3,5).every((n,k)=>Number.isInteger(n)&&n>=0&&n<=(k?TURRET_LIMITS.power:TURRET_LIMITS.cadence)))) return false;
    }
    return d && Number.isSafeInteger(d.blocks) && d.blocks>=0 && (d.home===null || valid(d.home,100,20000)) &&
      Array.isArray(d.fields) && d.fields.length<=CELL_COUNT && d.fields.every(t=>valid(t,25,25000)) &&
      Array.isArray(d.allies) && d.allies.length===turrets.length && d.allies.every((t,j)=>valid(t,40,10000)&&t[0]===turrets[j] &&
        (t.length===3 || ((t.length===5 || (typeof t[5]==='boolean' && (t.length===6 || (t.length===7 && [0,1,2,3].includes(t[6]) && (!t[5] || t[6]===0))))) && t.slice(3,5).every((n,k)=>Number.isInteger(n)&&n>=0&&n<=(k ? TURRET_LIMITS.power : TURRET_LIMITS.cadence))))) &&
      Array.isArray(d.barriers) && d.barriers.length<=MAX_BARRIERS && d.barriers.every(t=>valid(t,15,BARRIER_HP)) &&
      Number.isInteger(d.deployed) && d.deployed>=2 && d.deployed<=MAX_ENEMIES &&
      Array.isArray(d.enemies) && d.enemies.length<=d.deployed && d.enemies.every(t=>valid(t,55,1200) &&
        typeof t[3]==='boolean' && Number.isFinite(t[4]) && Number.isFinite(t[5]) && Number.isFinite(t[6])) &&
      Array.isArray(d.shots) && d.shots.length<=MAX_HOSTILES && d.shots.every(s=>Array.isArray(s)&&s.length===5&&s.every(Number.isFinite)&&
        s[0]>=0&&s[0]<WORLD.width&&s[1]>=0&&s[1]<WORLD.height&&Math.hypot(s[2],s[3])<=350&&s[4]>0&&s[4]<=12);
  }

  loadDefense(d, version = SAVE_VERSION) {
    this.resetDefense(false);
    if(!d) {
      // Older runs get a base on existing floor without consuming any gold or ore.
      for(let i=0;i<CELL_COUNT;i++) if(!this.health[i]) {
        if(!this.specialType[i]) this.minedBlocks++;
        if(!this.homeBase && !this.turrets.has(i)) this.homeBase=this.structure(i,HOME_BASE_HP);
      }
      if(!this.homeBase && this.turrets.size) {
        const first=this.turrets.keys().next().value;
        this.turrets.delete(first);
        this.homeBase=this.structure(first,HOME_BASE_HP);
        this.minedBlocks+=TURRET_BASE_COST;
      }
      return;
    }
    const unpack=([i,hp,maxHp],base)=>({...this.structure(i,base),hp,maxHp});
    if(d.home) {
      const legacyScale=version<15 && d.home[2]<=200 ? HOME_BASE_HP/100 : 1;
      this.homeBase=unpack([d.home[0], Math.round(d.home[1]*legacyScale), Math.round(d.home[2]*legacyScale)], HOME_BASE_HP);
    }
    this.minedBlocks=d.blocks;
    for(const [i,b,c] of d.drops||[]) {
      this.drops.set(i,[b,c]);
      this.pendingBlocks+=b;
      this.pendingCharge+=c;
    }
    for(const [i,hp,maxHp] of d.fields) {
      const scale=maxHp<=50 ? WALL_SCALE : version<15 && maxHp>=2500 ? WALL_HP/2500 : 1;
      this.fields.set(i,{...unpack([i,Math.round(hp*scale),Math.round(maxHp*scale)],WALL_HP),appliedScale:1});
    }
    for(const row of d.allies) {
      const tScale=version<15 && row[2]<=80 ? TURRET_BASE_HP/40 : 1;
      Object.assign(this.turrets.get(row[0]),unpack([row[0],Math.round(row[1]*tScale),Math.round(row[2]*tScale)],TURRET_BASE_HP),
        {cadence:row[3]??0,power:row[4]??0,repair:row[5]??false,mode:row[6]??0,nextShot:row[5]?this.time+1:this.time});
    }
    for(const row of d.barriers) {
      const bScale=version<15 && row[2]===15 ? BARRIER_HP/15 : 1;
      this.barriers.set(row[0],unpack([row[0],Math.round(row[1]*bScale),Math.round(row[2]*bScale)],BARRIER_HP));
    }
    this.deployedEnemies=d.deployed;
    this.enemies.clear();
    for(const row of d.enemies) {
      const [i,,maxHp,buried,angle,nextShot,fortifyAt]=row;
      const targetMax=this.enemyMaxHpAt(i);
      this.enemies.set(i,{...this.structure(i,targetMax),hp:clamp(row[1]/maxHp*targetMax,1,targetMax),buried,angle,nextShot,
        fortifyAt:Math.min(fortifyAt,ENEMY_SHIELD_INTERVAL-1.5)});
    }
    this.hostiles=d.shots.map(([x,y,vx,vy,life])=>({x,y,vx,vy,life,contact:-1}));
    if(d.rival?.base) {
      const rv=this.rival;
      rv.base=unpack(d.rival.base,HOME_BASE_HP);
      rv.blocks=d.rival.blocks;
      rv.charge=d.rival.charge;
      rv.cleared=d.rival.cleared;
      rv.points=d.rival.points||0;
      rv.skillSpent=d.rival.spent||0;
      rv.vaultedGold=d.rival.vaulted||0;
      if(d.rival.ranks) {
        rv.ranks=Object.fromEntries(Object.keys(emptyRanks()).map(id=>[id, d.rival.ranks[id]??0]));
      }
      rv.stats=computeSkillModifiers(rv.ranks);
      rv.rebootUntil=this.time+(d.rival.reboot||0);
      rv.raidsDefeated=d.rival.raids||0;
      rv.cursor={x:rv.base.x, y:rv.base.y, index:rv.base.index};
      for(const f of d.rival.fields) rv.fields.set(f[0],{...unpack(f,WALL_HP),appliedScale:rv.stats.defense.shieldHpScale});
      for(const row of d.rival.turrets) {
        rv.turrets.set(row[0],{
          ...unpack(row,TURRET_BASE_HP), cadence:row[3]??0, power:row[4]??0, repair:row[5]??false, mode:row[6]??0,
          angle:row[0]*TURRET_SWEEP%(Math.PI*2), nextShot:row[5]?this.time+1:this.time, volleys:0,
        });
      }
      this.refreshRivalCavern(true);
    }
  }

  chooseRivalBaseIndex() {
    const {columns,rows}=WORLD;
    const hx=this.homeBase.index%columns, hy=Math.floor(this.homeBase.index/columns);
    let rx=clamp(columns-1-hx, 30, columns-31);
    let ry=clamp(rows-1-hy, 26, rows-27);
    if(Math.hypot(rx-hx, ry-hy) < 225) {
      const seedOffset=(this.seed % 19) - 9;
      rx=clamp((hx < columns/2 ? columns-48 : 48) + seedOffset, 28, columns-29);
      ry=clamp((hy < rows/2 ? rows-38 : 38) - seedOffset, 24, rows-25);
    }
    let chosenX=rx, chosenY=ry;
    outer: for(let r=0;r<=18;r++) {
      for(let dy=-r;dy<=r;dy++) for(let dx=-r;dx<=r;dx++) {
        if(Math.max(Math.abs(dx),Math.abs(dy))!==r) continue;
        const cx=clamp(rx+dx,24,columns-25), cy=clamp(ry+dy,20,rows-21);
        let clear=true;
        for(let py=cy-1;py<=cy+1;py++) for(let px=cx-1;px<=cx+1;px++) {
          const idx=py*columns+px;
          if(this.relicFor[idx] || this.treasures.has(idx)) clear=false;
        }
        if(clear) { chosenX=cx; chosenY=cy; break outer; }
      }
    }
    return chosenY*columns+chosenX;
  }

  openRivalPocket() {
    const rv=this.rival;
    if(!rv.base) return;
    const {columns,rows}=WORLD;
    const cx=rv.base.index%columns, cy=Math.floor(rv.base.index/columns);
    const left=clamp(cx-1,0,columns-3), top=clamp(cy-1,0,rows-3);
    for(let y=top;y<top+3;y++) for(let x=left;x<left+3;x++) {
      const i=y*columns+x;
      if(this.enemies.delete(i)) this.deployedEnemies--;
      if(this.health[i]) this.mineRivalTile(null, x, y, 0, this.health[i]/HP_UNITS);
      rv.cavern.add(i);
    }
    rv.cursor={x:rv.base.x, y:rv.base.y, index:rv.base.index};
    rv.holdSince=this.time;
    this.refreshRivalCavern(true);
  }

  deployRivalBase() {
    if(!this.homeBase || this.rival.base) return;
    const center=this.chooseRivalBaseIndex();
    const rv=this.rival;
    const maxHp=Math.round((HOME_BASE_HP+rv.stats.defense.baseHpBonus)*rv.stats.defense.structureScale);
    rv.base=this.structure(center, maxHp);
    rv.aim=Math.atan2(this.homeBase.y-rv.base.y, this.homeBase.x-rv.base.x);
    this.openRivalPocket();
    this.secureHomeBase();
    this.onEvent('defense',{kind:'rival-deploy',index:center});
  }

  syncRivalStructureStats() {
    const rv=this.rival;
    if(!rv?.base) return;
    const d=rv.stats.defense;
    const targetMax=Math.round((HOME_BASE_HP+d.baseHpBonus)*d.structureScale);
    if(targetMax!==rv.base.maxHp) {
      const ratio=rv.base.maxHp ? rv.base.hp/rv.base.maxHp : 1;
      rv.base.baseHp=HOME_BASE_HP+d.baseHpBonus;
      rv.base.maxHp=targetMax;
      rv.base.hp=clamp(Math.round(ratio*targetMax),1,targetMax);
    }
    for(const field of rv.fields.values()) {
      const tier=clamp(Math.round((field.maxHp/(field.appliedScale||1)-WALL_HP)/WALL_STEP),0,5);
      const nextBase=Math.round(WALL_HP*d.shieldHpScale);
      const nextMax=Math.round((WALL_HP+tier*WALL_STEP)*d.shieldHpScale);
      const ratio=field.maxHp ? field.hp/field.maxHp : 1;
      field.appliedScale=d.shieldHpScale;
      field.baseHp=nextBase;
      field.maxHp=nextMax;
      field.hp=clamp(Math.round(ratio*nextMax),1,nextMax);
    }
    for(const turret of rv.turrets.values()) {
      const nextMax=Math.round(TURRET_BASE_HP*d.structureScale);
      if(nextMax!==turret.maxHp) {
        const ratio=turret.maxHp ? turret.hp/turret.maxHp : 1;
        turret.baseHp=nextMax;
        turret.maxHp=nextMax;
        turret.hp=clamp(Math.round(ratio*nextMax),1,nextMax);
      }
    }
    rv.auraLinks=null;
  }

  spendRivalSkills() {
    const rv=this.rival;
    if(rv.points<=0) return;
    let bought=false;
    for(let guard=0; guard<32 && rv.points>0; guard++) {
      let picked=null;
      for(const id of RIVAL_BUILD_ORDER) {
        if(SKILLS_BY_ID[id] && skillCost(id, rv.ranks, rv.points).available) { picked=id; break; }
      }
      if(!picked) {
        for(const node of SKILL_NODES) {
          if(node.id!=='golden_jackpot' && skillCost(node.id, rv.ranks, rv.points).available) { picked=node.id; break; }
        }
      }
      if(!picked) break;
      const {count, spent}=affordableRanks(SKILLS_BY_ID[picked], rv.ranks[picked], rv.points, false);
      if(!count) break;
      rv.points-=spent;
      rv.skillSpent+=spent;
      rv.ranks[picked]+=count;
      bought=true;
    }
    if(!bought) return;
    const prev=rv.stats;
    rv.stats=computeSkillModifiers(rv.ranks);
    for(const ball of [...rv.balls, ...rv.pendingBalls]) {
      const ratio=this.speedFor(rv.stats, ball.mode, ball.mini)/this.speedFor(prev, ball.mode, ball.mini);
      ball.vx*=ratio;
      ball.vy*=ratio;
    }
    this.syncRivalStructureStats();
  }

  canRivalBuildAt(index) {
    return index>=0 && index<CELL_COUNT && !this.health[index] &&
      !this.friendlyAt(index) && !this.hostileAt(index) &&
      this.specialType[index]!==TILE_TYPE.PRISM;
  }

  rivalFortifyCost(i) {
    const rv=this.rival;
    const wall=rv.fields.get(i);
    if(!wall) return this.rivalAt(i) ? 10 : this.rivalFieldCost;
    if(wall.maxHp>=2*wall.baseHp) return 10;
    const step=Math.max(1, Math.round(WALL_STEP*(wall.appliedScale||1)));
    return 10*(1+clamp(Math.round((wall.maxHp-wall.baseHp)/step),0,4));
  }

  fortifyRival(i) {
    const rv=this.rival;
    if(!rv.base || !Number.isInteger(i) || i<0 || i>=CELL_COUNT || this.health[i]) return false;
    const ally=this.rivalAt(i);
    const otherHostile=this.enemies.get(i) && !this.enemies.get(i).buried || this.barriers.has(i);
    if(this.friendlyAt(i) || otherHostile || (!ally && this.specialType[i]===TILE_TYPE.PRISM)) return false;
    const cost=this.rivalFortifyCost(i);
    if(ally && ally.hp>=ally.maxHp && ally.maxHp>=2*ally.baseHp) return false;
    if(rv.blocks<cost) return false;
    rv.blocks-=cost;
    const d=rv.stats.defense;
    if(ally) {
      const isField=rv.fields.has(i);
      const scale=isField ? WALL_SCALE*(ally.appliedScale||d.shieldHpScale) : 1;
      if(isField) ally.maxHp=Math.min(2*ally.baseHp, ally.maxHp+Math.round(5*scale));
      else ally.maxHp=Math.min(2*ally.baseHp, ally.maxHp+20);
      ally.hp=Math.min(ally.maxHp, ally.hp+Math.round(d.repair*(isField?WALL_SCALE/3:1)));
    } else {
      const base=Math.round(WALL_HP*d.shieldHpScale);
      rv.fields.set(i,{...this.structure(i,base),appliedScale:d.shieldHpScale});
      rv.links=rv.auraLinks=null;
    }
    return true;
  }

  moveRivalShield(from, to) {
    const rv=this.rival;
    const shield=rv.fields.get(from);
    if(!shield || !this.canRivalBuildAt(to)) return false;
    const {x,y}=this.structure(to, shield.baseHp);
    Object.assign(shield,{index:to,x,y});
    rv.fields.delete(from);
    rv.fields.set(to,shield);
    rv.links=rv.auraLinks=null;
    return true;
  }

  placeRivalTurret(index, repair = false) {
    const rv=this.rival;
    if(!rv.base || !this.canRivalBuildAt(index)) return false;
    if(!repair && this.rivalCombatTurretCount >= this.rivalTurretLimit) return false;
    const cost=repair ? REPAIR_COST : this.rivalTurretBuildCost;
    if(rv.blocks < cost) return false;
    rv.blocks-=cost;
    const maxHp=Math.round(TURRET_BASE_HP*rv.stats.defense.structureScale);
    rv.turrets.set(index,{
      ...this.structure(index,maxHp), cadence:0, power:0, repair, mode:0,
      angle:index*TURRET_SWEEP%(Math.PI*2), nextShot:repair?this.time+1:this.time, volleys:0,
    });
    rv.links=rv.auraLinks=null;
    return true;
  }

  refreshRivalCavern(force = false) {
    const rv=this.rival;
    if(!rv.base) return;
    if(!force && this.time < rv.nextScan && rv.cavern.size) return;
    rv.nextScan=this.time+.45;
    const {columns,rows}=WORLD;
    const visited=new Set([rv.base.index]);
    const queue=[rv.base.index];
    const frontier=[];
    for(let head=0; head<queue.length && visited.size<14000; head++) {
      const idx=queue[head];
      const x=idx%columns, y=Math.floor(idx/columns);
      let nearRock=0, nearThreat=false;
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const nx=x+dx, ny=y+dy;
        if(nx<0 || nx>=columns || ny<0 || ny>=rows) continue;
        const ni=ny*columns+nx;
        if(this.health[ni]) {
          nearRock++;
        } else {
          if(this.friendlyAt(ni) || this.activeEnemies.has(ni) || this.barriers.has(ni)) nearThreat=true;
          if(!visited.has(ni) && !this.friendlyAt(ni)) {
            visited.add(ni);
            queue.push(ni);
          }
        }
      }
      if((nearRock>0 || nearThreat) && !this.friendlyAt(idx)) frontier.push(idx);
    }
    rv.cavern=visited;
    rv.frontier=frontier;
  }

  touchesRivalLink(index) {
    const {columns,rows}=WORLD;
    const x=index%columns, y=Math.floor(index/columns);
    const links=this.ensureRivalLinks();
    return (x>0 && links.has(index-1)) || (x<columns-1 && links.has(index+1)) ||
      (y>0 && links.has(index-columns)) || (y<rows-1 && links.has(index+columns));
  }

  scoreRivalTurretSpot(i, repair = false) {
    const rv=this.rival;
    const {columns,rows}=WORLD;
    const x=i%columns, y=Math.floor(i/columns);
    const bx=rv.base.index%columns, by=Math.floor(rv.base.index/columns);
    const dist=Math.hypot(x-bx, y-by);
    const linked=this.touchesRivalLink(i);
    if(repair) {
      let score=linked ? 16 : -8;
      for(const [dx,dy] of NEIGHBORS) {
        const nx=x+dx, ny=y+dy;
        if(nx<0 || nx>=columns || ny<0 || ny>=rows) continue;
        const cell=ny*columns+nx;
        if(cell===rv.base.index) score+=7;
        else if(rv.turrets.has(cell)) score+=rv.turrets.get(cell).repair ? 9 : 5;
        else if(rv.fields.has(cell)) score+=3;
      }
      return score - dist*.6;
    }
    const dirX=this.homeBase ? this.homeBase.x-rv.base.x : 1;
    const dirY=this.homeBase ? this.homeBase.y-rv.base.y : 0;
    const dirLen=Math.hypot(dirX,dirY)||1;
    const align=dist>0 ? ((x-bx)*dirX+(y-by)*dirY)/(dist*dirLen) : 0;
    let rockNear=0, crowding=0, shieldGuard=0;
    for(const [dx,dy] of NEIGHBORS) {
      const nx=x+dx, ny=y+dy;
      if(nx<0 || nx>=columns || ny<0 || ny>=rows) continue;
      const cell=ny*columns+nx;
      if(this.health[cell]) rockNear++;
      if(rv.turrets.has(cell)) crowding++;
      if(rv.fields.has(cell)) shieldGuard++;
    }
    for(const [dx,dy,d2] of WALL_OFFSETS) {
      if(d2>25) break;
      if(this.grid[y+dy]?.[x+dx]) rockNear+=.35;
    }
    return (linked ? 22 : -6) + align*5 + Math.min(8, rockNear) + shieldGuard*2 - crowding*5 - Math.abs(dist-Math.min(12, 2+this.rivalCombatTurretCount*1.2));
  }

  scoreRivalShieldSpot(i) {
    const rv=this.rival;
    const {columns,rows}=WORLD;
    const x=i%columns, y=Math.floor(i/columns);
    const bx=rv.base.index%columns, by=Math.floor(rv.base.index/columns);
    const dist=Math.hypot(x-bx, y-by);
    const linked=this.touchesRivalLink(i);
    if(!linked && rv.fields.size>0) return -Infinity;
    const dirX=this.homeBase ? this.homeBase.x-rv.base.x : 1;
    const dirY=this.homeBase ? this.homeBase.y-rv.base.y : 0;
    const dirLen=Math.hypot(dirX,dirY)||1;
    const align=dist>0 ? ((x-bx)*dirX+(y-by)*dirY)/(dist*dirLen) : 0;
    let guardsCoreOrTurret=0, adjShields=0, openNeighbors=0;
    for(const [dx,dy] of NEIGHBORS) {
      const nx=x+dx, ny=y+dy;
      if(nx<0 || nx>=columns || ny<0 || ny>=rows) continue;
      const cell=ny*columns+nx;
      if(!this.health[cell] && !this.rivalAt(cell)) openNeighbors++;
      if(cell===rv.base.index) guardsCoreOrTurret+=6;
      else if(rv.turrets.has(cell)) guardsCoreOrTurret+=rv.turrets.get(cell).repair ? 5 : 4.5;
      else if(rv.fields.has(cell)) adjShields++;
    }
    // Never choke the last open launch tile in tiny early pockets.
    if(openNeighbors===0 && rv.cavern.size<20) return -Infinity;
    let spokeBonus=0;
    if(rv.cursor && dist>3) {
      const cx=rv.cursor.index%columns, cy=Math.floor(rv.cursor.index/columns);
      const curDist=Math.hypot(cx-bx, cy-by);
      if(curDist>7 && !this.isRivalDropOff(rv.cursor.index)) {
        const toCursor=Math.hypot(cx-x, cy-y);
        spokeBonus=Math.max(0, 10 - toCursor*.7);
      }
    }
    const ringBonus=dist>=1.4 && dist<=3.2 ? 9 : dist>3.2 && dist<=6.5 ? 6 : 2;
    return 20 + guardsCoreOrTurret + align*7 + ringBonus + spokeBonus - Math.max(0, adjShields-3)*3.5;
  }

  bestRivalCandidate(maxRadius, scorer) {
    const rv=this.rival;
    const {columns,rows}=WORLD;
    const bx=rv.base.index%columns, by=Math.floor(rv.base.index/columns);
    let best=-1, bestScore=-Infinity;
    const scanPool=rv.cavern.size && rv.cavern.size <= (2*maxRadius+1)**2
      ? rv.cavern
      : null;
    if(scanPool) {
      for(const i of scanPool) {
        if(!this.canRivalBuildAt(i)) continue;
        const x=i%columns, y=Math.floor(i/columns);
        if(Math.hypot(x-bx, y-by) > maxRadius) continue;
        const s=scorer(i);
        if(s>bestScore) { bestScore=s; best=i; }
      }
      return best;
    }
    for(let dy=-maxRadius; dy<=maxRadius; dy++) {
      const y=by+dy;
      if(y<1 || y>=rows-1) continue;
      for(let dx=-maxRadius; dx<=maxRadius; dx++) {
        if(dx*dx+dy*dy > maxRadius*maxRadius) continue;
        const x=bx+dx;
        if(x<1 || x>=columns-1) continue;
        const i=y*columns+x;
        if(rv.cavern.size && !rv.cavern.has(i)) continue;
        if(!this.canRivalBuildAt(i)) continue;
        const s=scorer(i);
        if(s>bestScore) { bestScore=s; best=i; }
      }
    }
    return best;
  }

  buildRivalStructures() {
    const rv=this.rival;
    if(!rv.base || this.time<rv.rebootUntil) return;
    this.spendRivalSkills();
    this.refreshRivalCavern();

    for(let step=0; step<4; step++) {
      let acted=false;
      // 1. Emergency triage repairs on Core, Turrets, and breached front-line Force Fields.
      if(rv.base.hp < rv.base.maxHp*.82 && rv.blocks>=10) {
        if(this.fortifyRival(rv.base.index)) { acted=true; continue; }
      }
      let damagedTurret=null;
      for(const t of rv.turrets.values()) {
        if(t.hp < t.maxHp*.78 && (!damagedTurret || t.hp/t.maxHp < damagedTurret.hp/damagedTurret.maxHp)) damagedTurret=t;
      }
      if(damagedTurret && rv.blocks>=10 && this.fortifyRival(damagedTurret.index)) { acted=true; continue; }

      let damagedShield=null;
      for(const s of rv.fields.values()) {
        if(s.hp < s.maxHp*.68 && (!damagedShield || s.hp/s.maxHp < damagedShield.hp/damagedShield.maxHp)) damagedShield=s;
      }
      if(damagedShield && rv.blocks>=this.rivalFortifyCost(damagedShield.index)) {
        if(this.fortifyRival(damagedShield.index)) { acted=true; continue; }
      }

      const combatCount=this.rivalCombatTurretCount;
      const turretLimit=this.rivalTurretLimit;
      const tCost=this.rivalTurretBuildCost;

      // 2. Weapon specialization spends Charge independently of Block construction.
      if(combatCount>=2 && rv.charge>=TURRET_SWITCH_COST) {
        const pulseTurrets=[...rv.turrets.values()].filter(t=>!t.repair && t.mode===0);
        const keepPulse=Math.max(1, Math.floor(combatCount*.35));
        if(pulseTurrets.length > keepPulse) {
          const counts=[0,0,0,0];
          for(const t of rv.turrets.values()) if(!t.repair) counts[t.mode]++;
          // Maintain balanced Tachyon (3), Nova (1), and Phase (2) battery mix.
          const order=[3, 1, 2].sort((a,b)=>counts[a]-counts[b]);
          rv.charge-=TURRET_SWITCH_COST;
          pulseTurrets[0].mode=order[0];
        }
      }

      // 3. Aggressive Combat Turret slot expansion (1..10 slots, identical player limit).
      if(combatCount < turretLimit && rv.blocks >= tCost) {
        const spot=this.bestRivalCandidate(18, i=>this.scoreRivalTurretSpot(i, false));
        if(spot>=0 && this.placeRivalTurret(spot, false)) { acted=true; continue; }
      }
      // Save blocks when a combat turret slot is open and we're close to affording it.
      const savingForFirstTurret=combatCount===0 && turretLimit>=1 && rv.cavern.size>=4;
      const savingForNextTurret=combatCount < turretLimit && rv.blocks >= Math.ceil(tCost*.45) && rv.fields.size >= combatCount*2;
      if(savingForFirstTurret || savingForNextTurret) break;

      // 4. Minimum inner Force Field perimeter before expensive med-bays/upgrades.
      const minBastion=Math.min(6 + combatCount*2, Math.max(0, rv.cavern.size-3));
      if(rv.fields.size < minBastion && rv.blocks >= this.rivalFieldCost) {
        const spot=this.bestRivalCandidate(14, i=>this.scoreRivalShieldSpot(i));
        if(spot>=0 && this.fortifyRival(spot)) { acted=true; continue; }
      }

      // 5. Cross-healing Repair Turret med-bays (120 Blocks, no combat slot needed).
      let repairCount=0;
      for(const t of rv.turrets.values()) if(t.repair) repairCount++;
      const desiredRepairs=combatCount>=1 && (combatCount>=2 || rv.fields.size>=5)
        ? Math.min(4, Math.max(1, Math.floor((combatCount+1)/2))) : 0;
      if(repairCount < desiredRepairs) {
        if(rv.blocks >= REPAIR_COST) {
          const spot=this.bestRivalCandidate(8, i=>this.scoreRivalTurretSpot(i, true));
          if(spot>=0 && this.placeRivalTurret(spot, true)) { acted=true; continue; }
        } else if(rv.blocks >= REPAIR_COST*.55 && rv.fields.size >= 4) {
          break;
        }
      }

      // 6. Interleave Combat Turret Power/Cadence upgrades, LV 1-5 Shield Fortification,
      // and outer Fortress Bastion / Cargo Spoke expansion based on cost efficiency.
      let bestTurret=null, bestKey=null, bestTurretCost=Infinity;
      for(const t of rv.turrets.values()) {
        if(t.repair) continue;
        const key=t.power < Math.min(TURRET_LIMITS.power, Math.floor(t.cadence/2)+1) ? 'power' : 'cadence';
        if(t[key] < TURRET_LIMITS[key]) {
          const c=25*(1+t[key]);
          if(c < bestTurretCost) { bestTurretCost=c; bestTurret=t; bestKey=key; }
        }
      }

      let bestShield=null, bestShieldScore=-Infinity, bestShieldCost=Infinity;
      for(const s of rv.fields.values()) {
        if(s.maxHp >= 2*s.baseHp) continue;
        const c=this.rivalFortifyCost(s.index);
        if(rv.blocks < c) continue;
        const sx=s.index%WORLD.columns, sy=Math.floor(s.index/WORLD.columns);
        let guardWeight=0;
        for(const [dx,dy] of NEIGHBORS) {
          const cell=(sy+dy)*WORLD.columns+(sx+dx);
          if(cell===rv.base.index || rv.turrets.has(cell)) guardWeight+=4;
        }
        const score=guardWeight - c*.2;
        if(score > bestShieldScore) { bestShieldScore=score; bestShield=s; bestShieldCost=c; }
      }

      if(bestShield && bestShieldCost <= this.rivalFieldCost && this.fortifyRival(bestShield.index)) {
        acted=true;
        continue;
      }
      if(bestTurret && rv.blocks >= bestTurretCost && bestTurretCost <= this.rivalFieldCost + 10) {
        rv.blocks-=bestTurretCost;
        bestTurret[bestKey]++;
        acted=true;
        continue;
      }

      const desiredFields=Math.min(48, 8 + combatCount*4);
      if(rv.fields.size < desiredFields && rv.blocks >= this.rivalFieldCost) {
        const spot=this.bestRivalCandidate(20, i=>this.scoreRivalShieldSpot(i));
        if(spot>=0 && this.fortifyRival(spot)) { acted=true; continue; }
      }

      if(bestTurret && rv.blocks >= bestTurretCost) {
        rv.blocks-=bestTurretCost;
        bestTurret[bestKey]++;
        acted=true;
        continue;
      }
      if(bestShield && this.fortifyRival(bestShield.index)) {
        acted=true;
        continue;
      }

      // 8. Free shield recycling (identical to player's free Move Shield action).
      if(rv.fields.size >= 14) {
        let staleShield=-1;
        for(const s of rv.fields.values()) {
          const sx=s.index%WORLD.columns, sy=Math.floor(s.index/WORLD.columns);
          let useful=false;
          for(const [dx,dy] of NEIGHBORS) {
            const nx=sx+dx, ny=sy+dy;
            if(nx<0 || nx>=WORLD.columns || ny<0 || ny>=WORLD.rows) continue;
            const cell=ny*WORLD.columns+nx;
            if(cell===rv.base.index || rv.turrets.has(cell) || this.health[cell] || this.friendlyAt(cell)) { useful=true; break; }
          }
          if(!useful) { staleShield=s.index; break; }
        }
        if(staleShield>=0) {
          const spot=this.bestRivalCandidate(16, i=>this.scoreRivalShieldSpot(i));
          if(spot>=0 && this.scoreRivalShieldSpot(spot) > 26) {
            this.moveRivalShield(staleShield, spot);
          }
        }
      }
      if(!acted) break;
    }
  }

  rivalShotCost(mode, hold = 0) {
    const rv=this.rival;
    if(mode===4 && !rv.stats.arsenal.cluster_sub_munitions) return Infinity;
    if(mode===4) return Math.max(20, SHOTS[4].cost - rv.stats.clusterDiscount);
    if(mode===1 && rv.freeNova) return 0;
    if(mode===1 && this.canRivalOvercharge(hold)) return Math.max(25, 50 - rv.stats.clusterDiscount);
    if(mode===3) return rv.stats.tachyonCost;
    return mode===1 ? rv.stats.novaCost : mode===2 ? rv.stats.phaseCost : SHOTS[mode]?.cost ?? 0;
  }

  canRivalOvercharge(hold) {
    const rv=this.rival;
    const rank=rv.stats.arsenal.mega_nova_overcharge;
    const megaCost=Math.max(25, 50 - rv.stats.clusterDiscount);
    return rank>0 && hold+1e-8>=.8-.1*rank && (rv.freeNova || rv.charge>=megaCost);
  }

  rivalShotDamage(mode) {
    const stats=this.rival.stats;
    return mode===1 ? (14+2*stats.arsenal.thermobaric_payload)*stats.novaDamage :
      mode===4 ? (8+stats.arsenal.thermobaric_payload)*stats.novaDamage :
      mode===2 ? SHOTS[2].damage*stats.phaseDamage :
      mode===3 ? stats.tachyonHP*stats.tachyonDamage : SHOTS[0].damage*stats.pulseDamage;
  }

  rivalLifeFor(stats, mode, mini) {
    const explore=Math.floor(this.rival.cleared*20/CELL_COUNT);
    return mini ? stats.miniLife : stats.lifespan + explore + (mode===3 ? stats.tachyonLife : mode===2 ? stats.phaseLife : 0);
  }

  makeRivalBall(mode, origin, angle, mini = false) {
    const rv=this.rival;
    const speed=Math.min(MAX_KINETIC_SPEED, this.speedFor(rv.stats, mode, mini));
    return {
      x:clamp(origin.x,0,WORLD.width-.001), y:clamp(origin.y,0,WORLD.height-.001),
      vx:speed*Math.cos(angle), vy:speed*Math.sin(angle),
      mode, mini, cargoBlocks:0, cargoCharge:0, bonusDamage:0, playerSpecial:false,
      turretPower:1, turretCadence:origin.cadence??0, firstFlight:!mini,
      life:this.rivalLifeFor(rv.stats, mode, mini),
      skillAt:0, bounceCount:0, charged:false, kineticStacks:0, pinball:0,
      juggernaut:false, shard:false, contact:-1, damageRemainder:0,
      trail:new Float32Array(16), trailCount:0, trailHead:0,
    };
  }

  queueRivalAutoBall(source, createBall) {
    const rv=this.rival;
    if(this.cleared===CELL_COUNT) return false;
    if(rv.balls.length + rv.pendingBalls.length >= MAX_AUTO_BALLS) {
      const recipient=source?.life>0 ? source : rv.balls.find(b=>b.life>0) ?? rv.pendingBalls.find(b=>b.life>0);
      if(recipient) recipient.bonusDamage+=rv.stats.capBonus;
      return false;
    }
    rv.pendingBalls.push(createBall());
    return true;
  }

  makeRivalShotRoom() {
    const rv=this.rival;
    if(rv.balls.length + rv.pendingBalls.length < MAX_TOTAL_BALLS) return;
    let victim=0, priority=Infinity, life=Infinity;
    for(let idx=0; idx<rv.balls.length; idx++) {
      const b=rv.balls[idx];
      const tier=b.playerSpecial ? 2 : b.mode===0 ? 0 : 1;
      if(tier<priority || (tier===priority && b.life<life)) {
        victim=idx; priority=tier; life=b.life;
      }
    }
    this.dropRivalCargo(rv.balls[victim]);
    rv.balls.splice(victim, 1);
  }

  collectRival(ball, blocks, charge) {
    const rv=this.rival;
    if(!rv.base || !ball || ball.cargoBlocks===undefined) {
      rv.blocks+=blocks;
      rv.charge+=charge;
      return;
    }
    ball.cargoBlocks+=blocks;
    ball.cargoCharge+=charge;
    rv.pendingBlocks+=blocks;
    rv.pendingCharge+=charge;
  }

  dropRivalCargo(ball) {
    if(!ball || (!ball.cargoBlocks && !ball.cargoCharge)) return;
    const rv=this.rival;
    rv.pendingBlocks=Math.max(0, rv.pendingBlocks-ball.cargoBlocks);
    rv.pendingCharge=Math.max(0, rv.pendingCharge-ball.cargoCharge);
    const index=this.mergeDrop(this.drops, ball);
    ball.cargoBlocks=ball.cargoCharge=0;
    this.onEvent('cargo',{index});
  }

  bankRivalCargo(ball) {
    const rv=this.rival;
    const bonusCharge=Math.round(ball.cargoCharge*rv.stats.deliveryBonus*2)/2;
    rv.blocks+=ball.cargoBlocks;
    rv.charge+=ball.cargoCharge+bonusCharge;
    rv.pendingBlocks=Math.max(0, rv.pendingBlocks-ball.cargoBlocks);
    rv.pendingCharge=Math.max(0, rv.pendingCharge-ball.cargoCharge);
    ball.cargoBlocks=ball.cargoCharge=0;
  }

  transferRivalCargo(ball, index) {
    const rv=this.rival;
    if(!rv.base) return;
    const vacuum=rv.stats.cargoVacuum;
    if(this.drops.size) {
      if(vacuum>0) {
        const cx=index%WORLD.columns, cy=Math.floor(index/WORLD.columns);
        for(let dy=-vacuum;dy<=vacuum;dy++) {
          const r=cy+dy;
          if(r<0 || r>=WORLD.rows) continue;
          for(let dx=-vacuum;dx<=vacuum;dx++) {
            const c=cx+dx;
            if(c<0 || c>=WORLD.columns) continue;
            const cell=r*WORLD.columns+c;
            const load=this.drops.get(cell);
            if(load) {
              this.drops.delete(cell);
              ball.cargoBlocks+=load[0];
              ball.cargoCharge+=load[1];
              rv.pendingBlocks+=load[0];
              rv.pendingCharge+=load[1];
              this.onEvent('cargo',{index:cell});
            }
          }
        }
      } else {
        const load=this.drops.get(index);
        if(load) {
          this.drops.delete(index);
          ball.cargoBlocks+=load[0];
          ball.cargoCharge+=load[1];
          rv.pendingBlocks+=load[0];
          rv.pendingCharge+=load[1];
          this.onEvent('cargo',{index});
        }
      }
    }
    if((ball.cargoBlocks || ball.cargoCharge) && this.isRivalDropOff(index)) {
      this.bankRivalCargo(ball);
    }
  }

  damageWildOutpostFromRival(index, damage, ball) {
    const e=this.enemies.get(index);
    if(e && !e.buried) {
      const guard=this.guardingWall(index);
      if(guard && this.barriers.has(guard.index)) return this.damageWildOutpostFromRival(guard.index, damage, ball);
      e.hp-=damage;
      if(e.hp<=0) {
        this.enemies.delete(index);
        this.activeEnemies.delete(index);
        this.collectRival(ball, 20, 25+this.rival.stats.battery*2);
        if(this.roll(.25+this.rival.stats.goldYield)) this.rival.points++;
      }
      return true;
    }
    const bar=this.barriers.get(index);
    if(bar) {
      bar.hp-=damage;
      if(bar.hp<=0) this.barriers.delete(index);
      return true;
    }
    return false;
  }

  mineRivalTile(ball, col, row, mode, damage = SHOTS[mode].damage, depth = 0) {
    if(col<0 || col>=WORLD.columns || row<0 || row>=WORLD.rows) return false;
    let index=row*WORLD.columns+col;
    const allyGuard=this.guardingAllyWall(index);
    if(allyGuard) {
      index=allyGuard.index;
      col=index%WORLD.columns;
      row=Math.floor(index/WORLD.columns);
    }
    const rv=this.rival;
    const prev=this.health[index];
    const playerStruct=!prev && this.friendlyAt(index);
    const wildStruct=!prev && !playerStruct && ((this.enemies.get(index) && !this.enemies.get(index).buried) || this.barriers.get(index));
    if(!prev && !playerStruct && !wildStruct) return false;

    const a=rv.stats.arsenal;
    const nova=mode===1 && depth>=0;
    if(mode===1 && depth>=0) {
      damage*=rv.stats.explosion;
      if(this.specialType[index]===TILE_TYPE.VAULT_WALL) {
        const bypass=a.reactive_armor_strip ? .25+.1875*(a.reactive_armor_strip-1) : 0;
        damage*=(.75+.25*bypass)*(nova ? 1+.25*a.concussive_wave : 1);
      }
    }

    if(playerStruct) {
      let siege=damage;
      if(mode===1) siege*=rv.stats.defense.siegeDamage;
      if(nova && this.fields.has(index)) siege*=1+.25*a.concussive_wave;
      if(this.fields.has(index)) siege*=rv.stats.vaultDamage;
      this.damageAlly(playerStruct, siege);
      return true;
    }
    if(wildStruct) {
      let siege=damage*(mode===1 ? rv.stats.defense.siegeDamage : 1);
      return this.damageWildOutpostFromRival(index, siege, ball);
    }

    // Keep Codex Relic quadrants at 2 HP so the player can always unlock 5/5 Relics.
    const floor=this.relicFor[index]>0 ? 2*HP_UNITS : 0;
    if(prev <= floor) return true;
    const dealt=Math.min(prev-floor, Math.round(damage*HP_UNITS));
    if(!Number.isFinite(dealt) || dealt<=0) return false;
    const next=this.health[index]=prev-dealt;

    const treasure=!next && this.treasures.has(index);
    const jackpot=treasure && this.goldValue[index]===2 && (this.seed+index)%7===0;
    const goldValue=jackpot ? 4 : treasure ? this.goldValue[index]||1 : 0;
    const type=this.specialType[index];

    if(!next) {
      this.cleared++;
      rv.cleared++;
      if(rv.cavern.size) {
        if((col>0 && rv.cavern.has(index-1)) || (col<WORLD.columns-1 && rv.cavern.has(index+1)) ||
           (row>0 && rv.cavern.has(index-WORLD.columns)) || (row<WORLD.rows-1 && rv.cavern.has(index+WORLD.columns))) {
          rv.cavern.add(index);
        }
      }
      const freeShot=mode===0;
      const yieldBonus=rv.stats.chargeYield;
      this.collectRival(ball, 0, Number(freeShot) + (this.armored[index] ? rv.stats.battery : 0) +
        Math.floor(yieldBonus) + Number(this.roll(yieldBonus%1)));
      const buriedEnemy=this.enemies.get(index);
      if(!buriedEnemy && type===TILE_TYPE.NONE) {
        const extraBlocks=Math.floor(rv.stats.blockYield)+Number(this.roll(rv.stats.blockYield%1));
        this.collectRival(ball, 1+extraBlocks, 0);
      }
      if(MILESTONES.has(rv.cleared)) {
        rv.points+=rv.cleared===CELL_COUNT ? 10 : 2;
      }
      if(MILESTONES.has(this.cleared)) {
        const reward=this.cleared===CELL_COUNT ? 10 : 2;
        this.points+=reward;
        this.onEvent('milestone',{reward,cleared:this.cleared});
      }
      if(type===TILE_TYPE.CAPACITOR) {
        this.collectRival(ball, 0, 20+rv.stats.capacitorBonus);
      } else if(type===TILE_TYPE.VOLATILE_MINE) {
        this.pendingMines.push({index, depth:0, at:this.time});
      }
      if(treasure) {
        this.found++;
        const earned=goldValue + Number(this.roll(rv.stats.goldYield));
        rv.points+=earned;
        rv.vaultedGold+=goldValue;
      }
      if(ball && this.roll(rv.stats.siphon)) {
        const center={x:(col+.5)*WORLD.tile, y:(row+.5)*WORLD.tile};
        this.queueRivalAutoBall(ball, ()=>this.makeRivalBall(0, center, this.randomSeed()*Math.PI*2, false));
      }
      const threshold=this.cleanupStart;
      if(this.cleared===threshold) this.trackRemaining();
      else if(this.cleared>threshold) this.remaining.delete(index);
      if(buriedEnemy?.buried) this.revealEnemy(buriedEnemy, mode, null);
    }
    this.onEvent('hit',{col,row,health:next,maxHealth:this.maxHealth[index],treasure:false,goldValue:0,mode});
    if(this.cleared===CELL_COUNT) this.onEvent('complete');
    return true;
  }

  explodeRival(col, row, ball = null, depth = 0) {
    const rv=this.rival;
    const a=rv.stats.arsenal;
    const primary=!!ball;
    const scale=ball?.mega ? 2 : 1;
    const shape=primary ? rv.stats.volatileRank : 0;
    const base=shape>=6 ? 3 : shape>=2 ? 2 : 1;
    const doomsday=Number(!!a.doomsday_yield);
    const innerRadius=base*scale;
    const radius=innerRadius+doomsday;
    const cross=shape>=2 && shape<4 ? scale+doomsday : 0;
    const splash=(7+1.25*a.thermobaric_payload)*rv.stats.novaSplash*(ball?.turretPower||1);
    for(let y=-radius;y<=radius;y++) for(let x=-radius;x<=radius;x++) {
      if(primary && !x && !y) continue;
      const c=col+x, r=row+y;
      if(this.grid[r]?.[c]===undefined) continue;
      const i=r*WORLD.columns+c;
      const hasTarget=this.health[i] || this.friendlyAt(i) || (this.enemies.get(i) && !this.enemies.get(i).buried) || this.barriers.has(i);
      if(!hasTarget) continue;
      if(blastGap(x,y,radius,cross)>0) continue;
      const edge=Math.max(Math.abs(x),Math.abs(y));
      let damage=splash;
      if(doomsday && edge===radius) damage*=.3*a.doomsday_yield;
      else if(edge===innerRadius && (shape%2)) damage+=1.5;
      this.mineRivalTile(ball, c, r, 1, damage, depth);
    }
    const needles=a.shrapnel_burst ? 2+2*a.shrapnel_burst : 0;
    const needleDamage=2+a.shrapnel_burst;
    for(let j=0;j<needles;j++) {
      const angle=j*2*Math.PI/needles;
      for(let d=radius+1; d<=radius+4; d++) {
        if(this.mineRivalTile(ball, col+Math.round(Math.cos(angle)*d), row+Math.round(Math.sin(angle)*d), 1, needleDamage, depth)) break;
      }
    }
    this.onEvent('nova',{col,row,radius,cross,needles,depth,fragment:ball?.fragment});
    if(primary && ball.cluster) {
      ball.cluster=false;
      const count=a.cluster_sub_munitions ? 4+2*a.cluster_sub_munitions : 8;
      for(let j=0;j<count;j++) {
        this.queueRivalAutoBall(ball, ()=>Object.assign(
          this.makeRivalBall(1, ball, j*Math.PI*2/count, true),
          {fragment:true}
        ));
      }
      ball.life=0;
    }
  }

  impactRival(ball, col, row, verticalFace = Math.abs(ball.vx) >= Math.abs(ball.vy)) {
    const index=row*WORLD.columns+col;
    if(ball.contact===index) return false;
    ball.contact=index;
    const rv=this.rival;
    const stats=rv.stats;
    const playerStruct=!this.health[index] && this.friendlyAt(index);
    const wildStruct=!this.health[index] && !playerStruct && ((this.enemies.get(index) && !this.enemies.get(index).buried) || this.barriers.get(index));
    if(!this.health[index] && !playerStruct && !wildStruct) return false;

    ball.firstFlight=false;
    const blocked=this.fields.has(index) || this.barriers.has(index) || !!this.guardingAllyWall(index);
    const base=this.rivalShotDamage(ball.mode);
    const armor=this.armored[index] ? stats.armorDamage : 1;
    const vault=(this.specialType[index]===TILE_TYPE.VAULT_WALL || this.fields.has(index)) ? stats.vaultDamage : 1;
    const k=stats.kinetic;
    const priorHealth=this.health[index] ? this.health[index]/HP_UNITS : (playerStruct || wildStruct).hp;
    const crush=ball.juggernaut;
    const ram=priorHealth>20 ? 1+.18*k.kinetic_battering_ram : 1;
    const crit=(ball.mode===0 || ball.mode===3) && this.roll(.06*stats.ballistics.critical_ballistics);
    let damage=(crit?3:1)*(ball.tracer?3:1)*(ball.turretPower||1)*base*stats.damage*armor*vault*ram*
      (ball.charged?2.5:1)*(crush?4:1)*(1+.2*ball.kineticStacks) + ball.bonusDamage + stats.siphonOverflow;

    if(ball.mode===3 && this.health[index]) {
      const units=damage*HP_UNITS+(ball.damageRemainder||0);
      ball.damageRemainder=units-Math.floor(units);
      damage=Math.floor(units)/HP_UNITS;
    }
    ball.charged=false;
    ball.bonusDamage=0;
    this.mineRivalTile(ball, col, row, ball.mode, damage);

    const brokeSurface=!this.health[index] && !this.friendlyAt(index) && !this.barriers.has(index) && !(this.enemies.get(index) && !this.enemies.get(index).buried);
    const canPierce=crush && (brokeSurface || priorHealth<15);
    if(crush && !canPierce) ball.juggernaut=false;

    if(ball.mode===2 && !blocked) {
      ball.life=Math.max(0, ball.life - stats.phaseDrain*(ball.playerSpecial?.7:1));
      if(stats.phaseSide>=.25) {
        const dx=verticalFace ? 0 : 1, dy=verticalFace ? 1 : 0;
        this.mineRivalTile(ball, col-dx, row-dy, 2, stats.phaseSide);
        this.mineRivalTile(ball, col+dx, row+dy, 2, stats.phaseSide);
      }
    }
    if(ball.mode===1) this.explodeRival(col, row, ball);
    if(ball.mode===3 && this.roll(stats.heatChance)) {
      for(const [x,y] of NEIGHBORS.slice(0,4)) this.mineRivalTile(ball, col+x, row+y, 3, stats.heatDamage);
    }
    if(blocked && !brokeSurface) return 'blocked';
    return canPierce ? 'pierce' : true;
  }

  bounceRival(ball) {
    ball.bounceCount++;
    const rv=this.rival;
    const k=rv.stats.kinetic;
    const interval=rv.stats.ricochetInterval;
    if(!ball.charged && interval && ball.bounceCount%interval===0) ball.charged=true;
    if(k.wall_capacitor) {
      const cur=Math.hypot(ball.vx,ball.vy);
      if(cur>0) {
        const ceiling=Math.min(MAX_KINETIC_SPEED, this.speedFor(rv.stats,ball.mode,ball.mini)*(1+.16*k.wall_capacitor));
        const mult=Math.min(1.06, Math.max(1, ceiling/cur));
        ball.vx*=mult; ball.vy*=mult;
        const lifeCap=this.rivalLifeFor(rv.stats,ball.mode,ball.mini)+12;
        if(ball.life<lifeCap) ball.life=Math.min(lifeCap, ball.life+.12);
      }
    }
    if(k.hyper_elasticity && ball.bounceCount%10===0 && ball.kineticStacks<3*k.hyper_elasticity) ball.kineticStacks++;
    if(k.juggernaut_overdrive && ball.bounceCount%8===0) ball.juggernaut=true;
  }

  moveRivalBall(ball, dt) {
    const {width,height,tile}=WORLD;
    const startX=clamp(ball.x,0,width-.001);
    const startY=clamp(ball.y,0,height-.001);
    const dx=ball.vx*dt, dy=ball.vy*dt;
    const endX=clamp(startX+dx,0,width-.001);
    const endY=clamp(startY+dy,0,height-.001);
    const wallX=endX!==startX+dx, wallY=endY!==startY+dy;
    let col=Math.floor(startX/tile), row=Math.floor(startY/tile);
    const endCol=Math.floor(endX/tile), endRow=Math.floor(endY/tile);

    for(let faces=0; faces<2 && ball.life>0 && (col!==endCol || row!==endRow); faces++) {
      const stepX=Math.sign(endCol-col), stepY=Math.sign(endRow-row);
      const crossX=stepX ? clamp(((col+Number(stepX>0))*tile-startX)/dx, 0, 1) : Infinity;
      const crossY=stepY ? clamp(((row+Number(stepY>0))*tile-startY)/dy, 0, 1) : Infinity;
      const verticalFace=!!stepX && crossX<=crossY;
      const horizontalFace=!!stepY && crossY<=crossX;
      if(verticalFace) col+=stepX;
      if(horizontalFace) row+=stepY;
      const cell=row*WORLD.columns+col;
      if(this.drops.has(cell) || ((ball.cargoBlocks || ball.cargoCharge) && this.isRivalDropOff(cell))) {
        this.transferRivalCargo(ball, cell);
      }
      const hit=this.impactRival(ball, col, row, verticalFace);
      if(!hit || hit==='pierce' || (ball.mode===2 && hit!=='blocked')) continue;
      const before=Math.max(0, Math.min(crossX,crossY)-.0001);
      ball.x=clamp(startX+dx*before,0,width-.001);
      ball.y=clamp(startY+dy*before,0,height-.001);
      ball.contact=Math.floor(ball.y/tile)*WORLD.columns+Math.floor(ball.x/tile);
      if(verticalFace) ball.vx*=-1;
      if(horizontalFace) ball.vy*=-1;
      this.bounceRival(ball);
      return;
    }
    ball.x=endX;
    ball.y=endY;
    if(wallX) ball.vx*=-1;
    if(wallY) ball.vy*=-1;
    if(wallX || wallY) this.bounceRival(ball);
  }

  stepRivalBall(ball, dt) {
    const x=ball.x, y=ball.y;
    this.moveRivalBall(ball, dt);
    const rv=this.rival;
    if(!rv.fields.size || (!ball.cargoBlocks && !ball.cargoCharge)) return;
    const radius=(ball.mode===1 ? 2.6 : 2)*(ball.mini ? .6 : 1)*(ball.juggernaut ? 2.5 : 1);
    const {tile,columns,rows}=WORLD;
    const left=Math.max(0, Math.ceil((Math.min(x,ball.x)-radius)/tile)-1);
    const right=Math.min(columns-1, Math.floor((Math.max(x,ball.x)+radius)/tile));
    const top=Math.max(0, Math.ceil((Math.min(y,ball.y)-radius)/tile)-1);
    const bottom=Math.min(rows-1, Math.floor((Math.max(y,ball.y)+radius)/tile));
    for(let row=top; row<=bottom; row++) for(let col=left; col<=right; col++) {
      const index=row*columns+col;
      if(!rv.fields.has(index) || !this.isRivalDropOff(index)) continue;
      const l=col*tile, r=l+tile, t=row*tile, b=t+tile;
      const dx=ball.x-x, dy=ball.y-y, len2=dx*dx+dy*dy;
      const near=(px,py)=>(px-clamp(px,l,r))**2+(py-clamp(py,t,b))**2<=radius*radius;
      const corner=(cx,cy)=>{
        const f=len2 ? clamp(((cx-x)*dx+(cy-y)*dy)/len2, 0, 1) : 0;
        return (x+dx*f-cx)**2+(y+dy*f-cy)**2<=radius*radius;
      };
      if(near(x,y)||near(ball.x,ball.y)||corner(l,t)||corner(l,b)||corner(r,t)||corner(r,b)) {
        this.bankRivalCargo(ball);
        return;
      }
    }
  }

  pickRivalLaunchAndAim() {
    const rv=this.rival;
    const {columns,tile}=WORLD;
    if(!rv.frontier.length) this.refreshRivalCavern(true);
    const bx=rv.base.index%columns, by=Math.floor(rv.base.index/columns);
    const dirX=this.homeBase ? this.homeBase.x-rv.base.x : 1;
    const dirY=this.homeBase ? this.homeBase.y-rv.base.y : 0;
    const dirLen=Math.hypot(dirX,dirY)||1;

    // Sample up to 24 frontier tiles to pick an aggressive mining pocket or siege lane.
    let bestIdx=rv.base.index, bestScore=-Infinity, bestAim=rv.aim, preferSpecial=0;
    const pool=rv.frontier;
    const samples=Math.min(24, pool.length);
    for(let s=0; s<samples; s++) {
      const idx=pool[(Math.floor(this.randomSeed()*pool.length)) % pool.length];
      if(this.health[idx] || this.friendlyAt(idx)) continue;
      const x=idx%columns, y=Math.floor(idx/columns);
      const px=(x+.5)*tile, py=(y+.5)*tile;
      const dist=Math.hypot(x-bx, y-by);
      const align=dist>0 ? ((x-bx)*dirX+(y-by)*dirY)/(dist*dirLen) : 0;
      const dropNear=this.isRivalDropOff(idx) ? 5 : Math.max(0, 6 - dist*.35);

      // Check immediate player structures or active wild outposts near this frontier tile.
      let siegeTarget=null;
      if(this.homeBase && Math.hypot(this.homeBase.x-px, this.homeBase.y-py) <= 22*tile) {
        siegeTarget=this.nearest({x:px,y:py}, [this.homeBase,...this.turrets.values(),...this.fields.values()]);
      }
      if(!siegeTarget && this.activeEnemies.size) {
        const nearWild=this.nearest({x:px,y:py}, this.activeEnemies.values());
        if(nearWild && Math.hypot(nearWild.x-px, nearWild.y-py) <= 16*tile) siegeTarget=nearWild;
      }
      if(siegeTarget) {
        const score=40 + dropNear - Math.hypot(siegeTarget.x-px, siegeTarget.y-py)/tile;
        if(score>bestScore) {
          bestScore=score;
          bestIdx=idx;
          bestAim=Math.atan2(siegeTarget.y-py, siegeTarget.x-px);
          preferSpecial=1;
        }
        continue;
      }

      // Check surrounding rock density & nearby Gold / Capacitors.
      let rockNeighbors=0, rockAimX=0, rockAimY=0, goldTarget=null;
      for(const [dx,dy] of NEIGHBORS) {
        const nx=x+dx, ny=y+dy;
        if(this.grid[ny]?.[nx]) {
          rockNeighbors++;
          rockAimX+=dx; rockAimY+=dy;
          const ni=ny*columns+nx;
          if(this.treasures.has(ni) || this.specialType[ni]===TILE_TYPE.CAPACITOR) goldTarget={col:nx,row:ny};
        }
      }
      if(!goldTarget) {
        for(const [dx,dy,d2] of WALL_OFFSETS) {
          if(d2>144) break;
          const nx=x+dx, ny=y+dy;
          if(this.grid[ny]?.[nx]) {
            const ni=ny*columns+nx;
            if(this.treasures.has(ni) || this.specialType[ni]===TILE_TYPE.CAPACITOR) {
              goldTarget={col:nx,row:ny};
              break;
            }
          }
        }
      }
      if(!rockNeighbors && !goldTarget) continue;
      const pocketScore=(rockNeighbors>=2 && rockNeighbors<=5 ? 8 : rockNeighbors*1.5) +
        (goldTarget ? 14 : 0) + align*4.5 + dropNear;
      if(pocketScore>bestScore) {
        bestScore=pocketScore;
        bestIdx=idx;
        if(goldTarget) {
          bestAim=Math.atan2(goldTarget.row-y, goldTarget.col-x);
          preferSpecial=Math.hypot(goldTarget.col-x, goldTarget.row-y)>2.5 ? 2 : 1;
        } else if(rockAimX || rockAimY) {
          bestAim=Math.atan2(rockAimY, rockAimX) + (this.randomSeed()-.5)*.35;
          preferSpecial=rockNeighbors>=4 ? 1 : 3;
        } else {
          bestAim=(rv.aim+TURRET_SWEEP)%(Math.PI*2);
        }
      }
    }
    const cx=bestIdx%columns, cy=Math.floor(bestIdx/columns);
    rv.cursor={x:(cx+.5)*tile, y:(cy+.5)*tile, index:bestIdx};
    rv.aim=bestAim;
    return {origin:rv.cursor, angle:bestAim, preferSpecial};
  }

  fireRivalVolley(shot, offset = 0) {
    const rv=this.rival;
    const {mode,origin,angle,tracer,cluster,mega,vented,scatter}=shot;
    const spread=PULSE_SPREAD[mode===0 ? rv.stats.twinRank : 0];
    for(const deg of spread) {
      this.makeRivalShotRoom();
      const ball=this.makeRivalBall(mode, origin, angle + offset + deg*Math.PI/180);
      ball.playerSpecial=mode!==0;
      ball.cluster=cluster;
      ball.mega=mega;
      ball.tracer=tracer;
      if(vented) {
        const s=1+.08*rv.stats.arsenal.thermal_venting;
        ball.vx*=s; ball.vy*=s;
      }
      if(tracer) {
        const boost=1+.06*rv.stats.ballistics.suppressive_fire;
        ball.vx*=boost; ball.vy*=boost;
      }
      rv.balls.push(ball);
    }
    if(scatter) this.queueRivalAutoBall(null, ()=>this.makeRivalBall(mode, origin, angle+offset+scatter));
  }

  fireRivalLauncher() {
    const rv=this.rival;
    if(this.time < rv.nextShot || this.cleared===CELL_COUNT) return;
    const {origin, angle, preferSpecial}=this.pickRivalLaunchAndAim();
    const holdSeconds=Math.max(0, this.time - rv.holdSince);
    const combatCount=this.rivalCombatTurretCount;
    const pulseTurrets=[...rv.turrets.values()].filter(t=>!t.repair && t.mode===0).length;
    const reserve=combatCount>=2 && pulseTurrets>Math.max(1,Math.floor(combatCount*.35)) ? TURRET_SWITCH_COST : 0;
    const availableCharge=Math.max(0, rv.charge - reserve);

    let chosenMode=0;
    if(rv.freeNova) {
      chosenMode=1;
    } else if(rv.stats.arsenal.cluster_sub_munitions && availableCharge >= this.rivalShotCost(4) && this.roll(.35)) {
      chosenMode=4;
    } else if(preferSpecial===2 && availableCharge >= this.rivalShotCost(2) && this.roll(.5)) {
      chosenMode=2;
    } else if(preferSpecial===1 && availableCharge >= this.rivalShotCost(1) && this.roll(.55)) {
      chosenMode=1;
    } else if(availableCharge >= this.rivalShotCost(3) + 8 && this.roll(.42)) {
      chosenMode=3;
    }

    const cost=this.rivalShotCost(chosenMode, holdSeconds);
    if(rv.charge < cost) chosenMode=0;
    const finalCost=this.rivalShotCost(chosenMode, holdSeconds);
    if(rv.charge < finalCost) return;

    const b=rv.stats.ballistics;
    rv.triggerCount++;
    if(!chosenMode) rv.pulseShots++;
    const bonusHeavy=!chosenMode && rv.stats.bulletHell && rv.pulseShots%18===0;
    const tracer=b.suppressive_fire && rv.triggerCount%8===0;
    const scatter=this.roll(.12*b.scatter_volley) ? (this.randomSeed()<.5?-1:1)*22*Math.PI/180 : 0;
    const shot={
      mode:chosenMode===4 ? 1 : chosenMode,
      mega:chosenMode===1 && this.canRivalOvercharge(holdSeconds),
      vented:chosenMode===1 && rv.freeNova,
      origin:{x:origin.x, y:origin.y},
      angle,
      cluster:chosenMode===4,
      tracer,
      scatter,
    };
    if(chosenMode===1 && rv.stats.arsenal.thermal_venting) rv.freeNova=++rv.novaShots%5===0;
    rv.charge-=finalCost;
    const ramp=1+.24*b.spool_up_capacitor*clamp(holdSeconds/2.5, 0, 1);
    const frenzy=1+Math.min(.22*b.ballistic_frenzy, .006*rv.balls.length);
    rv.nextShot=this.time + 1/(rv.stats.fireRate*ramp*frenzy);
    this.fireRivalVolley(shot);
    if(bonusHeavy) {
      this.fireRivalVolley({
        mode:1, mega:false, vented:false, origin:{x:origin.x,y:origin.y}, angle,
        cluster:rv.pulseShots%90===0, tracer:false, scatter:0,
      });
    }
  }

  fireRivalTurrets(dt) {
    const rv=this.rival;
    if(!rv.turrets.size || this.cleared===CELL_COUNT) return;
    const d=rv.stats.defense;
    const baseRate=d.turretRate*(rv.stats.fireRate/2);
    const playerTargets=this.homeBase ? [this.homeBase,...this.turrets.values(),...this.fields.values()] : [];
    for(const t of rv.turrets.values()) {
      if(t.repair) {
        if(this.time >= t.nextShot) {
          t.nextShot+=1;
          const col=t.index%WORLD.columns, row=Math.floor(t.index/WORLD.columns);
          for(const [dx,dy] of NEIGHBORS) {
            const x=col+dx, y=row+dy;
            if(x<0 || x>=WORLD.columns || y<0 || y>=WORLD.rows) continue;
            const cell=y*WORLD.columns+x;
            const ally=this.rivalAt(cell);
            if(!ally || ally===t || ally.hp<=0 || ally.hp>=ally.maxHp) continue;
            const baseHeal=rv.fields.has(cell) ? REPAIR_FIELD_HP : REPAIR_HP;
            ally.hp=Math.min(ally.maxHp, ally.hp+Math.round(baseHeal*d.repairPulseBonus));
            t.pulseAt=this.time;
          }
        }
        continue;
      }
      const sweepRate=baseRate*(1+.2*Math.min(5,t.cadence));
      const rate=baseRate*(1+.2*t.cadence)*(TURRET_COOLDOWNS[0]/TURRET_COOLDOWNS[t.mode]);
      const power=1+.25*t.power;
      let target=this.nearest(t, this.activeEnemies.values());
      if(target && Math.hypot(target.x-t.x, target.y-t.y) > 26*WORLD.tile) target=null;
      if(!target && playerTargets.length) {
        const nearPlayer=this.nearest(t, playerTargets);
        if(nearPlayer && Math.hypot(nearPlayer.x-t.x, nearPlayer.y-t.y) <= 34*WORLD.tile) target=nearPlayer;
      }
      if(target) {
        const delta=Math.atan2(target.y-t.y, target.x-t.x)-t.angle;
        const turn=Math.atan2(Math.sin(delta), Math.cos(delta));
        const step=8*dt;
        t.angle+=clamp(turn, -step, step);
        if(Math.abs(turn)>step) continue;
      } else {
        const wall=this.nearbyWall(t);
        if(wall && rv.stats.ballistics.auto_turret_beacon && this.roll(.25)) {
          const desired=Math.atan2((wall.row+.5)*WORLD.tile-t.y, (wall.col+.5)*WORLD.tile-t.x);
          const turn=Math.atan2(Math.sin(desired-t.angle), Math.cos(desired-t.angle));
          t.angle+=clamp(turn, -6*dt, 6*dt);
        } else {
          t.angle=(t.angle+TURRET_SWEEP*sweepRate*dt)%(Math.PI*2);
        }
      }
      if(t.nextShot > this.time) continue;
      t.nextShot=this.time + 1/rate;
      if(rv.balls.length + rv.pendingBalls.length < MAX_AUTO_BALLS) {
        if(t.mode===0) t.volleys=(t.volleys||0)+1;
        if(t.mode===0 && rv.stats.bulletHell && t.volleys%18===0) {
          this.queueRivalAutoBall(null, ()=>Object.assign(this.makeRivalBall(1, t, t.angle), {turretPower:power}));
        }
        const fan=t.mode===0 ? d.fan : 0;
        const offsets=fan===2 ? [0,-.12,.12] : fan ? [0, t.volleys%2 ? .12 : -.12] : [0];
        for(const off of offsets) {
          if(rv.balls.length + rv.pendingBalls.length >= MAX_AUTO_BALLS) break;
          this.queueRivalAutoBall(null, ()=>Object.assign(this.makeRivalBall(t.mode, t, t.angle+off), {turretPower:power}));
        }
      }
    }
  }

  updateRivalBase(dt) {
    const rv=this.rival;
    if(!rv.base || this.cleared===CELL_COUNT) return;
    const regen=rv.stats.defense.autoRegen;
    if(regen>0 && this.time>=rv.rebootUntil) {
      for(const index of this.ensureRivalLinks()) {
        const ally=this.rivalAt(index);
        if(ally && ally.hp>0 && ally.hp<ally.maxHp) {
          const mult=rv.fields.has(index) ? 3 : 1;
          ally.hp=Math.min(ally.maxHp, ally.hp+regen*mult*dt);
        }
      }
    }
    const active=this.time >= rv.rebootUntil;
    if(active) {
      if(this.time >= rv.nextBuild) {
        rv.nextBuild=this.time+.25;
        this.buildRivalStructures();
      }
      this.fireRivalLauncher();
      this.fireRivalTurrets(dt);
    }
    if(rv.pendingBalls.length) {
      rv.balls.push(...rv.pendingBalls);
      rv.pendingBalls.length=0;
    }
    if(!rv.balls.length) return;

    this.buildPlayerBallGrid();
    const pSlow=this.homeBase ? this.stats.defense.slow : 0;
    let survivors=0;
    for(let idx=0; idx<rv.balls.length; idx++) {
      const ball=rv.balls[idx];
      this.transferRivalCargo(ball, this.cargoCell(ball));
      let speed=Math.hypot(ball.vx,ball.vy);
      if(!Number.isFinite(speed) || !Number.isFinite(ball.x) || !Number.isFinite(ball.y)) {
        this.dropRivalCargo(ball);
        continue;
      }
      if(speed>MAX_KINETIC_SPEED) {
        ball.vx*=MAX_KINETIC_SPEED/speed;
        ball.vy*=MAX_KINETIC_SPEED/speed;
        speed=MAX_KINETIC_SPEED;
      }
      const tOff=ball.trailHead*2;
      ball.trail[tOff]=ball.x;
      ball.trail[tOff+1]=ball.y;
      ball.trailHead=(ball.trailHead+1)%8;
      ball.trailCount=Math.min(8, ball.trailCount+1);

      const slowScale=pSlow && Math.hypot(ball.x-this.homeBase.x, ball.y-this.homeBase.y)<=7*WORLD.tile ? 1-pSlow : 1;
      const travelRate=ball.firstFlight ? 1-.5*rv.cleared/CELL_COUNT : 1;
      const duration=Math.min(dt, ball.life/travelRate);
      const steps=Math.max(1, Math.ceil(speed*slowScale*duration/(WORLD.tile*.4)));
      const slice=duration/steps;
      for(let s=0; s<steps && ball.life>0; s++) {
        const rate=ball.firstFlight ? travelRate : 1;
        const elapsed=Math.min(slice, ball.life/rate);
        this.stepRivalBall(ball, elapsed*slowScale);
        if(ball.cargoBlocks || ball.cargoCharge) {
          const cell=this.cargoCell(ball);
          if(this.isRivalDropOff(cell)) this.transferRivalCargo(ball, cell);
        }
        if(this.collidePlayerBall(ball)) break;
        ball.life-=elapsed*rate;
      }
      if(ball.life>0) {
        rv.balls[survivors++]=ball;
      } else {
        this.dropRivalCargo(ball);
      }
    }
    this.clearPlayerBallGrid();
    rv.balls.length=survivors;
    if(rv.pendingBalls.length) {
      rv.balls.push(...rv.pendingBalls);
      rv.pendingBalls.length=0;
    }
  }

  openStart(origin) {
    if(this.homeBase) return;
    const col=Math.floor(origin.x/WORLD.tile), row=Math.floor(origin.y/WORLD.tile);
    const maxHp=Math.round((HOME_BASE_HP+this.stats.defense.baseHpBonus)*this.stats.defense.structureScale);
    this.homeBase=this.structure(row*WORLD.columns+col, maxHp);
    const rivalCenter=this.chooseRivalBaseIndex();
    const rv=this.rival;
    const rivalMaxHp=Math.round((HOME_BASE_HP+rv.stats.defense.baseHpBonus)*rv.stats.defense.structureScale);
    rv.base=this.structure(rivalCenter, rivalMaxHp);
    rv.aim=Math.atan2(this.homeBase.y-rv.base.y, this.homeBase.x-rv.base.x);
    this.scaleTerrain(this.homeBase.index, rivalCenter);

    const left=clamp(col-1,0,WORLD.columns-3), top=clamp(row-1,0,WORLD.rows-3);
    for(let y=top;y<top+3;y++) for(let x=left;x<left+3;x++) {
      const i=y*WORLD.columns+x;
      if(this.enemies.delete(i)) this.deployedEnemies--;
      this.mine(x,y,0,this.health[i]/HP_UNITS);
    }
    this.openRivalPocket();
    this.secureHomeBase();
    if(this.relicsAtStart.has('zero_point_shard')) this.launchShard();
    this.onEvent('defense',{kind:'rival-deploy',index:rivalCenter});
    this.onEvent('defense',{kind:'deploy',index:this.homeBase.index});
  }

  toggleTurret(index,repair=false) {
    if (!Number.isInteger(index) || index < 0 || index >= CELL_COUNT) return 'invalid';
    if (this.turrets.delete(index)) {
      this.baseLinks=this.baseAuraLinks=null;
      this.onEvent('turret');
      return 'removed';
    }
    if (this.cleared === CELL_COUNT) return 'complete';
    if (!repair && this.combatTurretCount >= this.turretLimit) return 'limit';
    const turret = this.createTurret(index);
    if (!this.canLaunch(turret)) return 'solid';
    if(!this.homeBase || this.health[index]) return 'solid';
    if(this.friendlyAt(index) || this.specialType[index]===TILE_TYPE.PRISM) return 'occupied';
    const cost=repair?REPAIR_COST:this.turretBuildCost;
    if(this.minedBlocks<cost) return 'funds';
    this.minedBlocks-=cost;
    turret.repair=repair;
    if(repair) turret.nextShot=this.time+1;
    this.turrets.set(index, turret);
    this.baseLinks=this.baseAuraLinks=null;
    this.onEvent('turret');
    return 'placed';
  }

  assignTurret(index,mode) {
    const t=this.turrets.get(index);
    if(!t || t.repair || ![0,1,2,3].includes(mode)) return false;
    if(t.mode===mode || this.charge<TURRET_SWITCH_COST) return false;
    this.charge-=TURRET_SWITCH_COST;
    t.mode=mode;
    this.onEvent('turret');
    return true;
  }

  shotDamage(mode) {
    const stats=this.stats;
    return mode === 1 ? (14+2*stats.arsenal.thermobaric_payload) * stats.novaDamage :
      mode === 4 ? (8+stats.arsenal.thermobaric_payload) * stats.novaDamage :
      mode === 2 ? SHOTS[2].damage * stats.phaseDamage :
      mode === 3 ? stats.tachyonHP * stats.tachyonDamage : SHOTS[0].damage * stats.pulseDamage;
  }

  turretStats(t) {
    const baseRate=this.stats.defense.turretRate*(this.stats.fireRate/2);
    const sweepRate=baseRate*(1+.2*Math.min(5,t.cadence));
    const rate=baseRate*(1+.2*t.cadence)*(TURRET_COOLDOWNS[0]/TURRET_COOLDOWNS[t.mode]);
    return {rate,sweepRate,power:1+.25*t.power};
  }

  upgradeTurret(index,key) {
    const t=this.turrets.get(index);
    if(!t || t.repair || !['cadence','power'].includes(key) || t[key]>=TURRET_LIMITS[key]) return false;
    const cost=25*(1+t[key]);
    if(this.minedBlocks<cost) return false;
    this.minedBlocks-=cost;
    t[key]++;
    this.onEvent('turret');
    return true;
  }

  repairNeighbors(t) {
    if(this.time<t.nextShot) return;
    t.nextShot+=1;
    const col=t.index%WORLD.columns, row=Math.floor(t.index/WORLD.columns);
    const mult=this.stats.defense.repairPulseBonus;
    for(const [dx,dy] of NEIGHBORS) {
      const x=col+dx,y=row+dy;
      if(x<0 || x>=WORLD.columns || y<0 || y>=WORLD.rows) continue;
      const idx=y*WORLD.columns+x;
      const ally=this.friendlyAt(idx);
      if(!ally || ally===t || ally.hp<=0 || ally.hp>=ally.maxHp) continue;
      const baseHeal=this.fields.has(idx)?REPAIR_FIELD_HP:REPAIR_HP;
      ally.hp=Math.min(ally.maxHp,ally.hp+Math.round(baseHeal*mult));
      t.pulseAt=this.time;
      this.onEvent('defense',{kind:'heal',index:ally.index});
    }
  }

  fireTurrets(dt = 0) {
    if (this.cleared === CELL_COUNT) return;

    const tracking = this.stats.ballistics.auto_turret_beacon;
    if(!this.turrets.size) return;
    const rivalTargets=this.rival.base ? [this.rival.base,...this.rival.turrets.values(),...this.rival.fields.values()] : [];
    for (const turret of this.turrets.values()) {
      if(turret.repair) {
        this.repairNeighbors(turret);
        continue;
      }
      const {rate,power,sweepRate}=this.turretStats(turret);
      let target=this.nearest(turret,this.activeEnemies.values());
      if(!target && rivalTargets.length) {
        const nearRival=this.nearest(turret,rivalTargets);
        if(nearRival && Math.hypot(nearRival.x-turret.x,nearRival.y-turret.y)<=34*WORLD.tile) target=nearRival;
      }
      if(target) {
        const delta=Math.atan2(target.y-turret.y,target.x-turret.x)-turret.angle;
        const turn=Math.atan2(Math.sin(delta),Math.cos(delta));
        const step=8*dt;
        turret.angle+=clamp(turn,-step,step);
        if(Math.abs(turn)>step) continue;
      } else {
        turret.angle+=TURRET_SWEEP*sweepRate*dt;
      }
      turret.angle %= Math.PI * 2;
      if (turret.nextShot > this.time) continue;
      turret.nextShot = this.time + 1 / rate;
      if (this.balls.length + this.pendingBalls.length < MAX_AUTO_BALLS) {
        if(turret.mode===0) turret.volleys=(turret.volleys||0)+1;
        if(turret.mode===0 && this.stats.bulletHell && turret.volleys%18===0) {
          this.queueAutoBall(null,()=>Object.assign(this.makeBall(1,turret,turret.angle),{turretPower:power}));
        }
        const fan=turret.mode===0?this.stats.defense.fan:0;
        const offsets=fan===2 ? [0,-.12,.12] : fan ? [0,turret.volleys%2?.12:-.12] : [0];
        if(!target && tracking && fan) {
          const wall=this.nearbyWall(turret);
          if(wall) offsets[1]=Math.atan2((wall.row+.5)*WORLD.tile-turret.y,
            (wall.col+.5)*WORLD.tile-turret.x)-turret.angle;
        }
        for(const offset of offsets) {
          if(this.balls.length+this.pendingBalls.length>=MAX_AUTO_BALLS) break;
          this.queueAutoBall(null,()=>Object.assign(this.makeBall(turret.mode,turret,turret.angle+offset),{turretPower:power}));
        }
      }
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
    this.dropCargo(this.balls[victim]);
    this.balls.splice(victim, 1);
  }

  // Count accepted triggers only. Bonus volleys never recurse or spend Charge.
  volley(shot, offset = 0) {
    const {mode,origin,angle,tracer,cluster,scatter} = shot;
    const spread = PULSE_SPREAD[mode === 0 ? this.stats.twinRank : 0];
    for (const degrees of spread) {
      this.makeShotRoom();
      const ball = this.makeBall(mode,origin,angle + offset + degrees * Math.PI / 180);
      ball.playerSpecial = mode !== 0;
      ball.cluster = cluster;
      ball.mega = shot.mega;
      if(shot.vented) {
        const speed=1+.08*this.stats.arsenal.thermal_venting;
        ball.vx*=speed;
        ball.vy*=speed;
      }
      ball.tracer = tracer;
      if (tracer) {
        const boost = 1 + .06 * this.stats.ballistics.suppressive_fire;
        ball.vx *= boost;
        ball.vy *= boost;
      }
      this.balls.push(ball);
    }
    if (scatter) this.queueAutoBall(null, () => this.makeBall(mode,origin,angle+offset+scatter));
    this.onEvent('shot',{mode,cluster,scatter});
  }

  fire(mode, origin, angle, holdSeconds = 0) {
    const cost = this.shotCost(mode,holdSeconds);
    if (!SHOTS[mode] || this.cleared === CELL_COUNT || this.time < this.nextShot ||
        this.hitStop || this.charge < cost || !this.canLaunch(origin)) return false;
    this.openStart(origin);
    const b = this.stats.ballistics;
    this.triggerCount++;
    if (!mode) this.pulseShots++;
    const bonusHeavy = !mode && this.stats.bulletHell && this.pulseShots % 18 === 0;
    const tracer = b.suppressive_fire && this.triggerCount % 8 === 0;
    const scatter = this.roll(.12*b.scatter_volley) ? (this.randomSeed()<.5?-1:1)*22*Math.PI/180 : 0;
    const shot = {
      mode: mode===4 ? 1 : mode,
      mega: mode===1 && this.canOvercharge(holdSeconds),
      vented: mode===1 && this.freeNova,
      origin: {...origin},
      angle,
      cluster: mode===4,
      tracer,
      scatter,
    };
    if(mode===1 && this.stats.arsenal.thermal_venting) this.freeNova=++this.novaShots%5===0;
    this.charge -= cost;
    const ramp = 1 + .24*b.spool_up_capacitor*clamp(holdSeconds/2.5,0,1);
    const frenzy = 1 + Math.min(.22*b.ballistic_frenzy,.006*this.balls.length);
    this.nextShot = this.time + 1/(this.fireRate*ramp*frenzy);
    this.volley(shot);
    if (bonusHeavy) {
      this.volley({
        mode: 1, mega: false, vented: false, origin: {...origin}, angle,
        cluster: this.pulseShots % 90 === 0, tracer: false, scatter: 0,
      });
    }
    // Compression and burst extras repeat the weapon, never the capstone payload.
    shot.cluster=false;
    if (b.magazine_compression && this.time-this.lastTrigger >= 1.5) {
      for (const i of [-2,-1,1,2]) this.volley(shot,i*(35-3*b.magazine_compression)*Math.PI/720);
      this.kineticFX('compressed',origin);
    }
    this.lastTrigger = this.time;
    if (b.burst_chamber && this.triggerCount%6===0) {
      for (const i of [1,2]) this.bursts.push({...shot,at:this.time+i*(.065-.01*b.burst_chamber),offset:i*.025});
    }
    if (b.micro_missile_pod && this.triggerCount%12===0) {
      const target = this.seekerTarget(origin);
      if (target) this.queueAutoBall(null,()=>Object.assign(this.makeBall(0,origin,angle,true),{target,bonusDamage:4+3*b.micro_missile_pod}));
    }
    this.launchOrigin = { x: origin.x, y: origin.y, angle };
    return true;
  }

  // Process chain reactions in a bounded queue, never through recursive impacts.
  explode(col,row,ball=null,depth=0,secondary=0) {
    const a=this.stats.arsenal;
    const primary=!!ball && !secondary;
    const scale=ball?.mega ? 2 : 1;
    const shape=primary ? this.stats.volatileRank : 0;
    const base=shape>=6?3:shape>=2?2:1;
    const cipher=Number(this.unlockedRelics.has('architects_cipher'));
    const doomsday=Number(!!a.doomsday_yield);
    const innerRadius=base*scale+cipher;
    const radius=innerRadius+doomsday;
    const cross=shape>=2 && shape<4 ? scale+cipher+doomsday : 0;
    const reach=radius+Number(!!a.seismic_breacher);
    const splash=secondary || (7+1.25*a.thermobaric_payload)*this.stats.novaSplash*(ball?.turretPower||1);
    for(let y=-reach;y<=reach;y++) for(let x=-reach;x<=reach;x++) {
      if (primary && !x && !y && !ball.timedPop) continue;
      const c=col+x,r=row+y;
      if(this.grid[r]?.[c]===undefined) continue;
      const i=r*WORLD.columns+c;
      if(!this.health[i] && !this.hostileAt(i)) continue;
      const edge=Math.max(Math.abs(x),Math.abs(y));
      const gap=blastGap(x,y,radius,cross);
      let damage=splash;
      if(gap>0) {
        const breachTarget=this.treasures.has(i)||this.specialType[i]===TILE_TYPE.CAPACITOR||this.barriers.has(i)||this.rival.fields.has(i);
        if(gap>1 || !a.seismic_breacher || !breachTarget) continue;
        damage*=.25*a.seismic_breacher;
        this.kineticFX('breach',{x:(col+.5)*WORLD.tile,y:(row+.5)*WORLD.tile},c,r);
      } else if(doomsday && edge===radius) {
        damage*=.3*a.doomsday_yield;
      } else if(edge===innerRadius && (shape%2)) {
        damage+=1.5;
      }
      this.mine(c,r,1,damage,-1,ball,depth);
    }
    if(primary && a.aftershock_tremor) {
      if(this.plasma.length>=8*a.aftershock_tremor) this.plasma.shift();
      this.plasma.push({col,row,radius,cross,next:this.time+.5,ticks:3,damage:2+a.aftershock_tremor});
    }
    if(primary && this.stats.reaction) this.novaZones.set(row*WORLD.columns+col,{until:this.time+2.0,radius,cross});
    const needles=a.shrapnel_burst?2+2*a.shrapnel_burst:0;
    const needleDamage=2+a.shrapnel_burst;
    for(let j=0;j<needles;j++) {
      const angle=j*2*Math.PI/needles;
      for(let d=radius+1;d<=radius+4;d++) {
        if(this.mine(col+Math.round(Math.cos(angle)*d),row+Math.round(Math.sin(angle)*d),1,needleDamage,-1,ball,depth)) break;
      }
    }
    this.onEvent('nova',{col,row,radius,cross,needles,depth,fragment:ball?.fragment});
    if(!primary) return;
    if(a.volatile_mine_seeder && this.grid[row][col] && this.seeded.size<1024) {
      const i=row*WORLD.columns+col;
      if(!this.specialType[i] && !this.footprints[i] && this.roll(.05*a.volatile_mine_seeder)) {
        this.specialType[i]=TILE_TYPE.VOLATILE_MINE;
        this.seeded.add(i);
      }
    }
    if(ball.cluster) {
      ball.cluster=false;
      const count=a.cluster_sub_munitions?4+2*a.cluster_sub_munitions:8;
      for(let j=0;j<count;j++) this.queueAutoBall(ball,()=>Object.assign(
        this.makeBall(1,ball,j*Math.PI*2/count,true),
        {fragment:true,rounds:a.cluster_recursion?1+a.cluster_recursion:0,nextPop:this.time+.35}));
      this.kineticFX('gold',ball,col,row);
      ball.life=0;
    }
    if(a.apocalypse_cascade && !ball.mini) {
      for(let j=0;j<3;j++) this.queueAutoBall(ball,()=>Object.assign(
        this.makeBall(1,ball,j*Math.PI*2/3,true),{seeker:true,seekAt:0}));
    }
    if(ball.rounds && --ball.rounds===0) ball.life=0;
  }

  tickArsenal() {
    for(let n=0;n<24 && this.chains.length;n++) {
      const {col,row,depth}=this.chains.shift();
      this.explode(col,row,null,depth);
    }
    for(let j=this.plasma.length-1;j>=0;j--) {
      const z=this.plasma[j];
      if(z.next>this.time) continue;
      z.next+=.5;
      for(let y=-z.radius;y<=z.radius;y++) for(let x=-z.radius;x<=z.radius;x++) {
        if(blastGap(x,y,z.radius,z.cross)<=0) this.mine(z.col+x,z.row+y,1,z.damage||2,-1,null,-1);
      }
      if(!--z.ticks) this.plasma.splice(j,1);
    }
    for(const [i,until] of this.heated) {
      if(until>this.time) break;
      this.heated.delete(i);
    }
  }

  mine(col, row, mode, damage = SHOTS[mode].damage, chain = -1, source = null, depth=0) {
    if (col < 0 || col >= WORLD.columns || row < 0 || row >= WORLD.rows) return false;
    let index = row * WORLD.columns + col;
    // Resolve the shield before applying heat, splash modifiers and rewards.
    const guard=this.guardingWall(index);
    if(guard) {
      index=guard.index;
      col=index%WORLD.columns;
      row=Math.floor(index/WORLD.columns);
    }
    const previous = this.health[index];
    const structure=!previous && this.hostileAt(index);
    if(!previous && !structure) return false;
    const a=this.stats.arsenal;
    const nova=mode===1 && chain<0 && depth>=0;
    if(source && this.heated.get(index)>this.time) damage*=1+.12*Math.max(1,a.napalm_gel);
    if(mode===1 && depth>=0) {
      damage*=this.stats.explosion;
      if(this.specialType[index]===TILE_TYPE.VAULT_WALL) {
        const bypass=a.reactive_armor_strip ? .25+.1875*(a.reactive_armor_strip-1) : 0;
        damage*=(.75+.25*bypass)*(nova?1+.25*a.concussive_wave:1);
        if(bypass || a.concussive_wave) this.kineticFX('armor',source || {x:col*15,y:row*15},col,row);
      }
    }
    // Share heat and detonation rules while keeping structures out of tile rewards.
    let health;
    if(structure) {
      if(mode===1) damage*=this.stats.defense.siegeDamage;
      if(nova && (this.barriers.has(index) || this.rival.fields.has(index))) damage*=1+.25*a.concussive_wave;
      if(this.rival.fields.has(index)) damage*=this.stats.vaultDamage;
      if(!this.damageEnemy(index,damage,source)) return false;
      health=Math.max(0,structure.hp);
    } else {
      const dealt = Math.min(previous, Math.round(damage * HP_UNITS));
      if (!Number.isFinite(dealt) || dealt <= 0) return false;
      health = this.health[index] = previous - dealt;
    }
    if(!health) this.heated.delete(index);
    if(nova && health && a.napalm_gel) {
      this.heated.delete(index);
      if(this.heated.size>=256*a.napalm_gel) this.heated.delete(this.heated.keys().next().value);
      this.heated.set(index,this.time+4);
    }
    if(nova && !health && depth<(a.apocalypse_cascade?4:3) && this.chains.length<256 && this.roll(this.stats.chainChance)) {
      this.chains.push({col,row,depth:depth+1});
    }
    if(structure) {
      if(!health && source && this.stats.kinetic.momentum_conservation)
        this.restoreKineticLife(source,.18*this.stats.kinetic.momentum_conservation);
      return true;
    }
    // Only a Pulse finishing blow produces ordinary mining Charge.
    const freeShot = mode === 0;
    const treasure = !health && this.treasures.has(index);
    const jackpot = treasure && this.goldValue[index] === 2 && (this.seed + index) % 7 === 0;
    const goldValue = jackpot ? 4 : treasure ? this.goldValue[index] || 1 : 0;
    const type = this.specialType[index];
    if (!health) {
      if (source && this.stats.kinetic.momentum_conservation) {
        this.restoreKineticLife(source, .18 * this.stats.kinetic.momentum_conservation);
        this.kineticFX('siphon', source, col, row);
      }
      const yieldBonus = this.stats.chargeYield;
      this.collect(source,0,Number(freeShot) + (this.armored[index] ? this.stats.battery : 0) +
        Math.floor(yieldBonus) + Number(this.roll(yieldBonus % 1)));
      this.cleared++;
      // New balls derive the bonus from cleared terrain, including after loading.
      if (this.cleared % (CELL_COUNT / 20) === 0) {
        for (const group of [this.balls, this.pendingBalls]) {
          for (const ball of group) if (!ball.mini && ball.life > 0) ball.life++;
        }
      }
      const enemy=this.enemies.get(index);
      if(!enemy && type===TILE_TYPE.NONE) {
        const extraBlocks=Math.floor(this.stats.blockYield)+Number(this.roll(this.stats.blockYield%1));
        this.collect(source,1+extraBlocks,0);
      }
      if (MILESTONES.has(this.cleared)) {
        const reward = this.cleared === CELL_COUNT ? 10 : 2;
        this.points += reward;
        this.onEvent('milestone', { reward, cleared: this.cleared });
      }
      if (this.cleared % 10 === 0 && this.unlockedRelics.has('first_resonance')) this.collect(source,0,1);
      if (type === TILE_TYPE.CAPACITOR) {
        this.collect(source,0,20+this.stats.capacitorBonus);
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
        if(this.stats.jackpot && this.homeBase) {
          this.homeBase.hp=Math.min(this.homeBase.maxHp,this.homeBase.hp+25);
        }
        this.points += goldValue + Number(this.roll(this.stats.goldYield));
        this.found++;
        this.hitStop = .035;
        if (this.stats.jackpot) this.pendingShockwaves.push({ col, row });
      }
      if (this.roll(this.stats.siphon)) {
        const center={x:(col+.5)*WORLD.tile,y:(row+.5)*WORLD.tile};
        if (this.queuePulse(center,this.randomSeed()*Math.PI*2,false,source)) this.kineticFX('spark',center);
      }
    }
    this.onEvent('hit', { col, row, health, maxHealth: this.maxHealth[index], treasure, goldValue, mode });
    if (this.cleared === CELL_COUNT) this.onEvent('complete');
    if(!health && this.enemies.get(index)?.buried) this.revealEnemy(this.enemies.get(index),mode,source);
    return true;
  }

  blast(col, row, mode, event) {
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const c = col + dx, r = row + dy;
        if (c < 0 || c >= WORLD.columns || r < 0 || r >= WORLD.rows) continue;
        const idx = r * WORLD.columns + c;
        const tileMax = this.maxHealth[idx] / HP_UNITS;
        const dmg = this.health[idx] ? 25 + .35 * tileMax : 85;
        this.mine(c, r, mode, dmg);
      }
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
      const a=this.stats.arsenal;
      const doomsday=Number(!!a.doomsday_yield);
      const innerRadius = 2+Number(this.unlockedRelics.has('architects_cipher'))+Number(!!a.demolitionist);
      const radius = innerRadius + doomsday;
      const localMax = this.maxHealth[mine.index] / HP_UNITS;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const edge = Math.max(Math.abs(dx), Math.abs(dy));
          const baseDmg = edge < innerRadius ? (26 + .30 * localMax) : (15 + .18 * localMax);
          const ringScale = doomsday && edge === radius ? .30 * a.doomsday_yield : 1;
          this.mine(col + dx, row + dy, 1, baseDmg * this.stats.mineDamage * (1 + .25 * a.demolitionist) * ringScale, mine.depth);
        }
      }
      this.onEvent('mine-blast', { col, row, radius, depth: mine.depth });
    }
  }

  refract(ball, col, row) {
    const eligible = ball.mode === 0 || (!ball.hasPrismSplit &&
      (ball.mode === 1 && this.unlockedRelics.has('harmonic_core') || (ball.mode === 2 || ball.mode === 3) && this.stats.phasePrism));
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
      twin.firstFlight = ball.firstFlight;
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
    const reach = 8;
    for (let dy = -reach; dy <= reach; dy++) {
      const y = row + dy;
      if (y < 0 || y >= WORLD.rows) continue;
      for (let dx = -reach; dx <= reach; dx++) {
        const x = col + dx;
        if (x < 0 || x >= WORLD.columns) continue;
        const zone = this.novaZones.get(y * WORLD.columns + x);
        if (zone && zone.until > this.time && blastGap(dx,dy,zone.radius,zone.cross)<=0) {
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
    if (!this.health[index] && !this.hostileAt(index)) {
      if (ball.mode === 2) this.react(ball, col, row);
      return false;
    }
    const stats = this.stats;
    ball.firstFlight=false;
    // Remember the surface even when this hit breaks the last wall.
    const blocked=this.barriers.has(index) || this.rival.fields.has(index) || !!this.guardingWall(index);
    const base = this.shotDamage(ball.mode);
    const armor = this.armored[index] ? stats.armorDamage : 1;
    const vault = (this.specialType[index] === TILE_TYPE.VAULT_WALL || this.rival.fields.has(index)) ? stats.vaultDamage : 1;
    const k = stats.kinetic;
    const priorHealth = this.health[index] ? this.health[index]/HP_UNITS : this.hostileAt(index).hp;
    const crush = ball.juggernaut;
    const fastCrit = k.terminal_velocity && Math.hypot(ball.vx, ball.vy) > 1100 && this.roll(.08 * k.terminal_velocity);
    const ram = priorHealth > 20 ? 1 + .18 * k.kinetic_battering_ram : 1;
    const crit = (ball.mode === 0 || ball.mode === 3) && !ball.shard && this.roll(.06*stats.ballistics.critical_ballistics);
    if (crit) this.kineticFX('ballistic-crit',ball,col,row);
    const shardBase = 1 + .5 * k.shard_fission;
    let damage = (crit?3:1) * (ball.tracer?3:1) * (ball.turretPower||1) * (ball.shard ? shardBase : base) * stats.damage * armor * vault * ram *
      (charged ? 2.5 : 1) * (fastCrit ? 2.5 : 1) * (crush ? 4 : 1) *
      (1 + .2 * ball.kineticStacks) * (1 + Math.min(.25 * k.pinball_bumper, ball.pinball * .05 * k.pinball_bumper)) + ball.bonusDamage + stats.siphonOverflow;

    // Carry sub-half-HP damage between Tachyon impacts on the same flight.
    if(ball.mode===3 && this.health[index]) {
      const units=damage*HP_UNITS+(ball.damageRemainder||0);
      ball.damageRemainder=units-Math.floor(units);
      damage=Math.floor(units)/HP_UNITS;
    }
    if (charged || fastCrit || ram > 1) this.kineticFX(fastCrit ? 'crit' : charged ? 'charged' : 'ram', ball, col, row);
    ball.charged = false;
    ball.bonusDamage = 0;
    this.mine(col, row, ball.mode, damage, -1, ball);
    if (ball.mode === 2) this.react(ball, col, row);
    const goldExposed = treasure && (!this.health[index] || this.health[index] <= this.maxHealth[index] * .35);
    if (goldExposed && (stats.perpetual || k.perpetual_engine)) {
      this.restoreKineticLife(ball, (stats.perpetual ? 2 : 0) + k.perpetual_engine);
      ball.goldUntil = this.time + .35;
      this.kineticFX('gold', ball, col, row);
    }
    const brokeSurface = !this.health[index] && !this.hostileAt(index);
    if (k.shatter_impact && damage > priorHealth && brokeSurface) {
      const nearby = this.nearbySolid(col, row);
      if (nearby) {
        this.mine(nearby.col, nearby.row, ball.mode, (damage - priorHealth) * (.25 + .1875 * (k.shatter_impact - 1)), -1, ball);
        this.kineticFX('fracture', ball, col, row, nearby);
      }
    }
    const canPierce = crush && (brokeSurface || priorHealth < 15);
    if (crush && !canPierce) ball.juggernaut = false;
    if (ball.mode === 2 && !blocked) {
      ball.life = Math.max(0, ball.life - this.stats.phaseDrain * (ball.playerSpecial ? .7 : 1));
      if (stats.phaseSide >= .25) {
        const dx = verticalFace ? 0 : 1;
        const dy = verticalFace ? 1 : 0;
        this.mine(col - dx, row - dy, 2, stats.phaseSide, -1, ball);
        this.mine(col + dx, row + dy, 2, stats.phaseSide, -1, ball);
      }
    }
    if (ball.mode===1) this.explode(col,row,ball);
    let arcs=(ball.mode===0 || ball.mode===3) ? stats.ballistics.ricochet_chain_lightning : 0;
    if (arcs) {
      const arcDmg = 2 + .5 * stats.ballistics.ricochet_chain_lightning;
      const start={x:(col+.5)*WORLD.tile,y:(row+.5)*WORLD.tile};
      for (const [x,y,d] of WALL_OFFSETS) {
        if (d>16 || !arcs) break;
        if (d && this.mine(col+x,row+y,0,arcDmg,-1,ball)) {
          this.kineticFX('arc',start,col+x,row+y);
          arcs--;
        }
      }
    }
    this.runImpactSkills(ball, col, row);
    if(blocked && !brokeSurface) return 'blocked';
    return canPierce ? 'pierce' : true;
  }

  roll(chance) {
    return chance > 0 && this.randomSeed() < chance;
  }

  runImpactSkills(ball, col, row) {
    if (ball.skillAt > this.time) return;
    const stats = this.stats;
    let triggered = false;
    if (ball.mode === 2 || ball.mode === 3) {
      const horizontal = Math.abs(ball.vx) >= Math.abs(ball.vy);
      const dx = horizontal ? Math.sign(ball.vx) : 0;
      const dy = horizontal ? 0 : Math.sign(ball.vy);
      if (ball.mode === 2 && stats.rail) {
        for (let offset = 1; offset <= stats.rail; offset++) {
          this.mine(col + dx * offset, row + dy * offset, 2, stats.railDamage, -1, ball);
        }
        triggered = true;
      }
      if (this.roll(stats.riftChance)) {
        if (this.mine(col + dx * 3, row + dy * 3, ball.mode, stats.riftDamage, -1, ball)) {
          this.kineticFX('breach', ball, col + dx * 3, row + dy * 3);
        }
        triggered = true;
      }
      if (ball.mode === 3 && this.roll(stats.heatChance)) {
        for (const [x, y] of NEIGHBORS.slice(0, 4)) this.mine(col + x, row + y, 3, stats.heatDamage, -1, ball);
        triggered = true;
      }
    }
    if (triggered) ball.skillAt = this.time + .22;
  }

  seekerTarget(origin) {
    let best = Infinity, target = null;
    for (const enemy of this.activeEnemies.values()) {
      const d = (enemy.x - origin.x) ** 2 + (enemy.y - origin.y) ** 2;
      if (d < best) { best = d; target = { x: enemy.x, y: enemy.y, index: enemy.index, hostile: true }; }
    }
    if (this.rival.base) {
      for (const struct of [this.rival.base, ...this.rival.turrets.values()]) {
        const d = (struct.x - origin.x) ** 2 + (struct.y - origin.y) ** 2;
        if (d < best) { best = d; target = { x: struct.x, y: struct.y, index: struct.index, hostile: true }; }
      }
    }
    const gold = this.goldTarget(origin);
    if (gold) {
      const gd = (gold.x - origin.x) ** 2 + (gold.y - origin.y) ** 2;
      if (gd < best) target = gold;
    }
    return target;
  }

  goldTarget(origin) {
    let best = Infinity, target = null;
    for (const index of this.treasures) {
      if (!this.health[index]) continue;
      const x = (index%WORLD.columns+.5)*WORLD.tile, y = (Math.floor(index/WORLD.columns)+.5)*WORLD.tile;
      const d = (x-origin.x)**2+(y-origin.y)**2;
      if (d<best) { best=d; target={x,y,index}; }
    }
    return target;
  }

  nearbyWall(p) {
    const x = Math.floor(p.x/WORLD.tile), y = Math.floor(p.y/WORLD.tile);
    for (const [dx,dy] of WALL_OFFSETS) {
      if (this.grid[y+dy]?.[x+dx]) return {col:x+dx,row:y+dy};
    }
  }

  moveStatic(p, distance, elapsed) {
    const rank = this.stats.ballistics.static_discharge;
    if (!rank || !this.cleared || !this.canLaunch(p) || elapsed>120 || distance<elapsed*.35) {
      this.staticDistance=0;
      return;
    }
    this.staticDistance+=distance;
    if (this.staticDistance<260) return;
    const wall=this.nearbyWall(p);
    while (this.staticDistance>=260) {
      this.staticDistance-=260;
      if (!wall) break;
      this.mine(wall.col,wall.row,0,4*rank);
      this.kineticFX('arc',p,wall.col,wall.row);
    }
  }

  updateDrones() {
    const b=this.stats.ballistics, p=this.kineticCursor || this.launchOrigin;
    this.drones.length = Math.min(this.drones.length,b.void_drone_alpha);
    if (!b.void_drone_alpha || !p || !this.cleared || !this.canLaunch(p)) {
      this.drones.length=0;
      return;
    }
    const rivalThreats = this.rival.base ? [...this.rival.balls, this.rival.base, ...this.rival.turrets.values()] : [];
    for (let i=0;i<b.void_drone_alpha;i++) {
      const d=this.drones[i] ??= {next:this.time+i*.09};
      const a=this.time*1.8+i*Math.PI*2/b.void_drone_alpha;
      d.x=clamp(p.x+Math.cos(a)*45,0,WORLD.width-.01);
      d.y=clamp(p.y+Math.sin(a)*45,0,WORLD.height-.01);
      if (this.time<d.next) continue;
      d.next=this.time+1/(1+.18*b.drone_overclock);
      if(this.balls.length+this.pendingBalls.length>=MAX_AUTO_BALLS) continue;
      const start=this.canLaunch(d)?d:p;
      const threat=this.nearest(start,[...this.hostiles,...this.activeEnemies.values(),...rivalThreats]);
      const close=threat && Math.hypot(threat.x-start.x,threat.y-start.y)<=18*WORLD.tile;
      const wall=close ? null : this.nearbyWall(d);
      if(!wall && !close) continue;
      const aim=close ? Math.atan2(threat.y-start.y,threat.x-start.x)
        : Math.atan2((wall.row+.5)*WORLD.tile-start.y,(wall.col+.5)*WORLD.tile-start.x);
      for (const deg of PULSE_SPREAD[b.drone_overclock?this.stats.twinRank:0]) {
        if (!this.queuePulse(start,aim+deg*Math.PI/180)) break;
      }
      d.flash=this.time+.1;
    }
    if (!b.crossfire_link || this.drones.length<2 || this.time<this.linkAt) return;
    this.linkAt=this.time+.25;
    const touched=new Set();
    for (let i=0;i<this.drones.length;i++) {
      const a=this.drones[i], z=this.drones[(i+1)%this.drones.length];
      for (let j=0;j<=16;j++) {
        const col=Math.floor((a.x+(z.x-a.x)*j/16)/WORLD.tile);
        const row=Math.floor((a.y+(z.y-a.y)*j/16)/WORLD.tile);
        const key=row*WORLD.columns+col;
        if (!touched.has(key)) this.mine(col,row,0,1.0*b.crossfire_link);
        touched.add(key);
      }
    }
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
      if (this.grid[y]?.[x] || (x>=0 && x<WORLD.columns && y>=0 && y<WORLD.rows && this.hostileAt(y*WORLD.columns+x))) return { col: x, row: y };
    }
    return null;
  }

  bounce(ball, wall = false, vertical = false, horizontal = false) {
    ball.bounceCount++;
    const echo=this.stats.arsenal.pyroclastic_echo;
    if(echo && ball.mode===1 && (ball.bounceCount===2 || ball.bounceCount===3))
      this.explode(Math.floor(ball.x/WORLD.tile),Math.floor(ball.y/WORLD.tile),null,0,5+2.5*echo);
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
    if (k.wall_capacitor && speed) {
      const currentSpeed = Math.hypot(ball.vx, ball.vy);
      const ceiling = Math.min(MAX_KINETIC_SPEED, this.speedFor(this.stats, ball.mode, ball.mini) * (1 + .16 * k.wall_capacitor));
      const multiplier = Math.min(1.06, Math.max(1, ceiling / currentSpeed));
      ball.vx *= multiplier;
      ball.vy *= multiplier;
      this.restoreKineticLife(ball, .12);
      if (wall) this.kineticFX('wall', ball);
    }
    if (!ball.shard && (!ball.splitAt || ball.splitAt <= this.time) && this.roll(.015 * k.twin_split_trajectory)) {
      const angle = Math.atan2(ball.vy, ball.vx) + (vertical && !horizontal ? Math.sign(ball.vy || 1) : -Math.sign(ball.vx || 1)) * .2;
      if (this.queueAutoBall(ball, () => {
        const clone = this.makeBall(ball.mode, ball, angle, ball.mini);
        const cloneSpeed = Math.hypot(ball.vx, ball.vy);
        clone.vx = Math.cos(angle) * cloneSpeed;
        clone.vy = Math.sin(angle) * cloneSpeed;
        if (wall && vertical && clone.vx * ball.vx < 0) clone.vx *= -1;
        if (wall && horizontal && clone.vy * ball.vy < 0) clone.vy *= -1;
        clone.firstFlight = ball.firstFlight;
        clone.life = ball.life * .5;
        clone.splitAt = this.time + .35;
        return clone;
      })) {
        ball.splitAt = this.time + .35;
        this.kineticFX('split', ball);
      }
    }
    if (wall) {
      ball.pinball = 0;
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
    if (k.hyper_elasticity && ball.bounceCount % 10 === 0 && ball.kineticStacks < 3 * k.hyper_elasticity) ball.kineticStacks++;
    if (k.juggernaut_overdrive && ball.bounceCount % 8 === 0 && !ball.shard) {
      ball.juggernaut = true;
      this.kineticFX('juggernaut', ball);
    }
    if (k.kinetic_echo && this.kineticEchoes.length < MAX_KINETIC_ECHOES && (!ball.echoAt || ball.echoAt <= this.time)) {
      ball.echoAt = this.time + .3 + .1 * (5 - k.kinetic_echo);
      const target = this.grid[row]?.[col] ? { col, row } : this.nearbySolid(col, row);
      if (target) {
        this.kineticEchoes.push({ ...target, at: this.time + .3, mode: ball.mode, damage: 2 + 1.5 * k.kinetic_echo });
        this.kineticFX('echo', ball, target.col, target.row);
      }
    }
    if (k.kinetic_resonance && ++this.kineticBounces % 35 === 0) {
      const radius = 1 + Math.ceil(k.kinetic_resonance / 2);
      const shockDmg = 6 + 3 * k.kinetic_resonance;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy <= radius * radius) this.mine(col + dx, row + dy, 0, shockDmg, -1, ball);
        }
      }
      this.kineticFX('resonance', ball, col, row);
    }
  }

  kineticWake(ball, dt) {
    const rank = this.stats.kinetic.slipstream_wake;
    if (!rank || ball.vx * ball.vx + ball.vy * ball.vy <= 422500) return;
    ball.wakeTime += dt;
    if (ball.wakeTime < .5) return;
    ball.wakeTime -= .5;
    const x = Math.floor(ball.x / WORLD.tile), y = Math.floor(ball.y / WORLD.tile);
    const dx = Number(Math.abs(ball.vy) > Math.abs(ball.vx)), dy = 1 - dx;
    const wakeDmg = .5 + .25 * rank;
    let grazed = false;
    for (let offset = 1; offset <= Math.ceil(rank / 2); offset++) {
      const first = this.mine(x + dx * offset, y + dy * offset, ball.mode, wakeDmg, -1, ball);
      const second = this.mine(x - dx * offset, y - dy * offset, ball.mode, wakeDmg, -1, ball);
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
    const x=ball.x, y=ball.y;
    this.moveBall(ball,dt);
    if(!this.fields.size || (!ball.cargoBlocks && !ball.cargoCharge)) return;
    // A fixed world-space core keeps delivery independent of camera zoom.
    const radius=(ball.mode===1?2.6:2)*(ball.mini ? .6 : 1)*(ball.juggernaut?2.5:1)*
      (ball.mega || ball.cluster?2:1)*Math.min(1.5,1+.05*ball.kineticStacks);
    const {tile,columns,rows}=WORLD;
    const left=Math.max(0,Math.ceil((Math.min(x,ball.x)-radius)/tile)-1);
    const right=Math.min(columns-1,Math.floor((Math.max(x,ball.x)+radius)/tile));
    const top=Math.max(0,Math.ceil((Math.min(y,ball.y)-radius)/tile)-1);
    const bottom=Math.min(rows-1,Math.floor((Math.max(y,ball.y)+radius)/tile));
    for(let row=top;row<=bottom;row++) for(let col=left;col<=right;col++) {
      const index=row*columns+col;
      if(!this.fields.has(index) || !this.isDropOff(index)) continue;
      const l=col*tile, r=l+tile, t=row*tile, b=t+tile;
      // Center crossings are handled by moveBall. For grazing contacts the
      // closest pair involves a segment endpoint or a corner of the square.
      const dx=ball.x-x, dy=ball.y-y, length2=dx*dx+dy*dy;
      const near=(px,py)=> (px-clamp(px,l,r))**2+(py-clamp(py,t,b))**2<=radius*radius;
      const corner=(cx,cy)=>{
        const f=length2?clamp(((cx-x)*dx+(cy-y)*dy)/length2,0,1):0;
        return (x+dx*f-cx)**2+(y+dy*f-cy)**2<=radius*radius;
      };
      if(near(x,y)||near(ball.x,ball.y)||corner(l,t)||corner(l,b)||corner(r,t)||corner(r,b)) {
        this.bankCargo(ball,index);
        return;
      }
    }
  }

  moveBall(ball, dt) {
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
      const cell=row*WORLD.columns+col;
      if(this.drops.has(cell) || ((ball.cargoBlocks || ball.cargoCharge) && this.isDropOff(cell))) this.transferCargo(ball,cell);
      const impact = this.impact(ball, col, row, verticalFace);
      if (impact === 'prism') {
        const crossed = Math.min(crossX, crossY);
        ball.x = clamp(startX + dx * crossed + (verticalFace ? Math.sign(dx) * .001 : 0), 0, width - .001);
        ball.y = clamp(startY + dy * crossed + (horizontalFace ? Math.sign(dy) * .001 : 0), 0, height - .001);
        return;
      }
      if (!impact) ball.pinball = 0;
      if (!impact || impact === 'pierce' || (ball.mode === 2 && impact !== 'blocked')) continue;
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
    while (this.bursts.length && this.bursts[0].at<=this.time && this.cleared<CELL_COUNT) {
      const round=this.bursts.shift();
      this.volley(round,round.offset);
    }
    this.tickArsenal();
    this.updateDefense(dt);
    this.updateRivalBase(dt);
    this.updateDrones();
    this.runAutoSkills(dt);
    this.fireTurrets(dt);
    while (this.kineticEchoes.length && this.kineticEchoes[0].at <= this.time) {
      const { col, row, mode, damage } = this.kineticEchoes.shift();
      this.mine(col, row, mode, damage || 3.5);
      this.kineticFX('echo-pop', {x: (col + .5) * WORLD.tile, y: (row + .5) * WORLD.tile}, col, row);
    }
    for (const [index, zone] of this.novaZones) {
      if (zone.until <= this.time) this.novaZones.delete(index);
    }
    let survivors = 0;
    this.spawnOccupancy = this.balls.length;
    for (let index = 0; index < this.balls.length; index++) {
      const ball = this.balls[index];
      this.fireBallGun(ball);
      this.transferCargo(ball,this.cargoCell(ball));
      if(ball.rounds && ball.nextPop<=this.time) {
        ball.timedPop=true;
        this.explode(Math.floor(ball.x/WORLD.tile),Math.floor(ball.y/WORLD.tile),ball);
        ball.timedPop=false;
        ball.nextPop=this.time+.35;
      }
      if(ball.seeker && ball.seekAt<=this.time) {
        const wall=this.nearbyWall(ball);
        ball.seekAt=this.time+.12;
        if(wall) {
          const aim=Math.atan2((wall.row+.5)*WORLD.tile-ball.y,(wall.col+.5)*WORLD.tile-ball.x);
          const speed=Math.hypot(ball.vx,ball.vy);
          ball.vx=speed*Math.cos(aim);
          ball.vy=speed*Math.sin(aim);
        }
      }
      if (ball.target) {
        if (ball.target.hostile ? !this.hostileAt(ball.target.index) : !this.health[ball.target.index]) {
          ball.target = this.seekerTarget(ball);
        }
        if (ball.target) {
          const aim=Math.atan2(ball.target.y-ball.y,ball.target.x-ball.x);
          const heading=Math.atan2(ball.vy,ball.vx);
          const delta=Math.atan2(Math.sin(aim-heading),Math.cos(aim-heading));
          const angle=heading+clamp(delta,-12*dt,12*dt);
          const velocity=Math.hypot(ball.vx,ball.vy);
          ball.vx=velocity*Math.cos(angle);
          ball.vy=velocity*Math.sin(angle);
        }
      }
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
      // Discount travel to the first target only. Rebounds still age normally.
      const travelRate = ball.firstFlight ? 1 - .5 * this.cleared / CELL_COUNT : 1;
      const duration = Math.min(dt, ball.life / travelRate);
      const steps = Math.max(1, Math.ceil(speed * duration / (WORLD.tile * .4)));
      const slice = duration / steps;
      for (let i = 0; i < steps && ball.life > 0; i++) {
        const rate = ball.firstFlight ? travelRate : 1;
        const elapsed = Math.min(slice, ball.life / rate);
        this.stepBall(ball, elapsed);
        if(ball.cargoBlocks || ball.cargoCharge) {
          const cell=this.cargoCell(ball);
          if(this.isDropOff(cell)) this.transferCargo(ball,cell);
        }
        if(this.hostiles.length) for(const b of this.hostiles) {
          if(b.life>0 && (ball.x-b.x)**2+(ball.y-b.y)**2<=36) this.intercept(b);
        }
        ball.life -= elapsed * rate;
        if (this.hitStop > 0) break;
      }
      if (ball.life > 0) {
        this.kineticWake(ball, dt);
        this.balls[survivors++] = ball;
      }
      else {
        this.spawnOccupancy--;
        this.dropCargo(ball);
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
