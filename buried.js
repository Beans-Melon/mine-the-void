'use strict';

const TILE_TYPE = Object.freeze({
  NONE: 0, GOLD: 1, CAPACITOR: 2, VOLATILE_MINE: 3, PRISM: 4, VAULT_WALL: 5, RELIC_QUAD: 6,
});

const VOID_RELICS = [
  { id: 'first_resonance', name: 'The First Resonance', icon: '◈', depth: .20,
    hint: 'Inner reach · about one fifth of the way from the center to an edge.',
    effect: 'Every tenth tile cleared gives one extra charge.',
    lore: 'The first miners recorded a tone beneath the rock. It had been waiting to be heard.' },
  { id: 'obsidian_lens', name: 'Obsidian Lens', icon: '◉', depth: .39,
    hint: 'Near reach · about two fifths of the way from the center to an edge.',
    effect: 'Reveals buried gold, relic, and anomaly fissures at 55% remaining durability instead of 35%.',
    lore: 'The lens bends light through stone. A seam of gold leaves a fine line in its glass.' },
  { id: 'harmonic_core', name: 'Harmonic Core', icon: '⟐', depth: .58,
    hint: 'Middle reach · a little past halfway from the center to an edge.',
    effect: 'Active prisms also split Nova balls once per ball.',
    lore: 'Two frequencies meet inside the core. Their echoes leave through separate faces.' },
  { id: 'zero_point_shard', name: 'Zero-Point Shard', icon: '✦', depth: .76,
    hint: 'Deep reach · about three quarters of the way from the center to an edge.',
    effect: 'Launches three free Pulse balls at discovery and at the start of future worlds.',
    lore: 'The shard holds a charge without a source. It discharges as soon as it sees open space.' },
  { id: 'architects_cipher', name: "Architect's Cipher", icon: '⬡', depth: .91,
    hint: 'Outer reach · close to an edge of the world.',
    effect: 'Nova and Volatile Mine blasts extend one tile farther on every side.',
    lore: 'The cipher describes a blueprint larger than the stone that holds it. Its last line extends beyond the edge.' },
];

const RELIC_IDS = new Set(VOID_RELICS.map(relic => relic.id));
const BURIED_COUNTS = Object.freeze({ capacitors: 500, mines: 300, prisms: 150, vaults: 33 });

function generateBuried(world) {
  const { columns, rows } = WORLD;
  const { specialType, relicFor, vaultFor, goldValue, treasures } = world;
  specialType.fill(TILE_TYPE.NONE);
  relicFor.fill(0);
  vaultFor.fill(0);
  goldValue.fill(0);
  world.relicRemaining.fill(0);
  for (const index of treasures) {
    specialType[index] = TILE_TYPE.GOLD;
    goldValue[index] = 1;
  }
  const reserved = new Set(world.legacyGold);
  let entropy = (world.seed ^ 0xa4be3291) >>> 0;
  function random() {
    entropy = (Math.imul(entropy, 1664525) + 1013904223) >>> 0;
    return entropy / 0x100000000;
  }
  function cellsAt(col, row, size) {
    const cells = [];
    for (let y = row; y < row + size; y++) {
      for (let x = col; x < col + size; x++) cells.push(y * columns + x);
    }
    return cells;
  }
  function place(size, minDepth, maxDepth) {
    const stride = 7919;
    let candidate = Math.floor(random() * CELL_COUNT);
    for (let attempts = 0; attempts < CELL_COUNT; attempts++) {
      const col = candidate % columns;
      const row = Math.floor(candidate / columns);
      candidate = (candidate + stride) % CELL_COUNT;
      if (col > columns - size || row > rows - size) continue;
      const depth = Math.max(Math.abs((col + size / 2) / columns * 2 - 1),
        Math.abs((row + size / 2) / rows * 2 - 1));
      if (depth < minDepth || depth > maxDepth) continue;
      const cells = cellsAt(col, row, size);
      if (cells.every(index => !specialType[index] && !reserved.has(index))) return { cells, depth };
    }
    throw new Error('No space for a buried element in its depth band');
  }
  function assign(index, type, health) {
    specialType[index] = type;
    world.maxHealth[index] = world.health[index] = Math.max(health, world.maxHealth[index]);
  }

  for (const [id, relic] of VOID_RELICS.entries()) {
    if (world.relicsAtStart.has(relic.id)) continue;
    const { cells } = place(2, relic.depth - .055, relic.depth + .055);
    world.relicRemaining[id] = cells.length;
    for (const index of cells) {
      assign(index, TILE_TYPE.RELIC_QUAD, random() < .5 ? 4 : 5);
      relicFor[index] = id + 1;
    }
  }
  for (let vault = 1; vault <= BURIED_COUNTS.vaults; vault++) {
    const { cells, depth } = place(3, .28, .99);
    for (const [position, index] of cells.entries()) {
      vaultFor[index] = vault;
      if (position === 4) {
        assign(index, TILE_TYPE.GOLD, 4);
        goldValue[index] = 2;
        treasures.add(index);
      } else {
        assign(index, TILE_TYPE.VAULT_WALL, depth >= .68 ? 8 : 6);
      }
    }
  }
  for (const [type, count, depth] of [
    [TILE_TYPE.CAPACITOR, BURIED_COUNTS.capacitors, 0],
    [TILE_TYPE.VOLATILE_MINE, BURIED_COUNTS.mines, .16],
    [TILE_TYPE.PRISM, BURIED_COUNTS.prisms, .28],
  ]) {
    for (let i = 0; i < count; i++) {
      const { cells: [index] } = place(1, depth, 1);
      assign(index, type, random() < .5 ? 3 : 4);
    }
  }
}
