'use strict';

const RANK_COSTS = Object.freeze([1, 1, 2, 2, 3, 4, 5, 6, 8, 10]);
const LEGACY_SKILLS = Object.freeze({
  velocity_coil: [5, 1], superball_alloy: [3, 1], ricochet_amplifier: [3, 2], perpetual_motion: [1, 3],
  overclocked_trigger: [5, 1], twin_barrel_cursor: [2, 2], kinetic_siphon: [3, 2], bullet_hell_void: [1, 3],
  capacitor_efficiency: [4, 1], volatile_core: [3, 2], quantum_tunneling: [3, 2], singularity_reaction: [1, 3],
  deep_void_battery: [4, 1], seismic_sonar: [3, 1], gravity_well: [2, 2], golden_jackpot: [1, 3],
});

const RETIRED_CAPSTONES = new Set([
  'juggernaut_overdrive', 'light_speed_annihilator', 'supermassive_collapse',
  'apocalypse_cascade', 'singularity_laser', 'god_of_the_void',
]);
const RETIRED_PRESTIGE = new Set([
  'infinite_momentum', 'infinite_velocity', 'infinite_swarm', 'infinite_gravity',
  'infinite_ordnance', 'infinite_wavelength', 'infinite_fortune', 'infinite_architect',
]);

const SKILL_BRANCHES = [
  { id: 'KINETIC', color: '#38F6FF', name: 'Kinetic' },
  { id: 'BALLISTICS', color: '#E0FFFF', name: 'Ballistics' },
  { id: 'ARSENAL', color: '#FF47A3', name: 'Arsenal' },
  { id: 'EXCAVATION', color: '#FFD166', name: 'Excavation' },
];

function buildConstellation(branch, defs) {
  return defs.map(([id, name, maxRank, parents, description, stat], slot) => ({
    id,
    effect: id,
    increment: 1,
    name,
    maxRank,
    description,
    stat,
    slot,
    tier: slot < 6 ? 1 : slot < 12 ? 2 : slot < 18 ? 3 : slot === 18 ? 'CAPSTONE' : 'PRESTIGE',
    prerequisites: parents.map(index => defs[index][0]),
    branch,
  }));
}

const KINETIC_NODES = buildConstellation('KINETIC', [
  ['velocity_coil', 'Velocity Propulsion', 10, [],
    'Accelerate launch speed for all weapons and combat turrets.',
    r => '+' + 8 * r + '% base speed (' + Math.round(450 * (1 + .08 * r)) + ' px/s)'],
  ['superball_alloy', 'Superball Alloy', 10, [0],
    'Temper projectile shells to extend lifespan across all balls and reinforce structure repairs.',
    r => (12 + 3 * r) + ' s base life · +' + (.4 * r).toFixed(1) + ' s mini life'],
  ['aero_core', 'Aero-Core Stabilizer', 5, [0],
    'Reduce glancing-angle speed loss on shallow rebounds and boost Tachyon velocity.',
    r => (15 * r) + '% less damping · +' + (10 * r) + '% Tachyon speed'],
  ['wall_capacitor', 'Rebound Dynamo', 5, [0],
    'Solid bounces off rock, shields, or world borders add +6% speed and +0.12 s of flight up to the Dynamo ceiling.',
    r => '+' + (16 * r) + '% speed ceiling · +0.12 s/bounce'],
  ['slipstream_wake', 'Slipstream Wake', 5, [0],
    'Orbs flying above 650 px/s shear adjacent rock and hostiles with kinetic wake.',
    r => (1 + .5 * r).toFixed(1) + ' wake HP/s · ' + Math.ceil(r / 2) + '-tile reach'],
  ['kinetic_battering_ram', 'Kinetic Battering Ram', 5, [0],
    'Deal bonus impact damage against tough rock tiles and hostile structures above 20 HP.',
    r => '+' + (18 * r) + '% heavy-target damage'],
  ['momentum_conservation', 'Momentum Conservation', 5, [1],
    'Breaking a rock tile or hostile structure refunds flight time to the projectile.',
    r => '+' + (.18 * r).toFixed(2) + ' s per break'],
  ['terminal_velocity', 'Terminal Velocity', 5, [2],
    'Impacts above 1,100 px/s can critically strike for 2.5× damage.',
    r => (8 * r) + '% crit chance above 1,100 px/s'],
  ['ricochet_amplifier', 'Ricochet Amplifier', 8, [1],
    'Every few bounces primes the orb to unleash a 2.5× amplified impact.',
    r => '2.5× damage every ' + (11 - r) + ' bounces'],
  ['hyper_elasticity', 'Hyper-Elasticity', 5, [3],
    'Gain +20% impact damage every 10 bounces during flight, up to the stack limit.',
    r => 'Up to ' + (3 * r) + ' stacks (+' + (60 * r) + '% damage)'],
  ['twin_split_trajectory', 'Prism-Split Ricochet', 5, [3],
    'Any solid ricochet can clone the projectile at half of its remaining lifespan.',
    r => (1.5 * r).toFixed(1) + '% clone chance on bounce'],
  ['kinetic_echo', 'Kinetic Aftershock', 5, [5],
    'Bounces plant a delayed resonance echo on nearby rock that detonates 0.3 s later.',
    r => (2 + 1.5 * r).toFixed(1) + ' damage · ' + (.8 - .1 * r).toFixed(1) + ' s cooldown'],
  ['shard_fission', 'Shard Fission', 5, [6],
    'Expiring full-size balls shatter into high-velocity micro-shards.',
    r => (r + 1) + ' shards · ' + (1 + .5 * r).toFixed(1) + ' base HP'],
  ['gyroscopic_spin', 'Gyroscopic Homing', 5, [7],
    'Ricochets curve toward nearby solid targets and compress Tachyon cores for extra base damage.',
    r => 'Up to ' + (4 * r) + '° curve · +' + (.35 * r).toFixed(2) + ' Tachyon HP'],
  ['pinball_bumper', 'Pinball Combo', 5, [8],
    'Consecutive solid tile bounces build a combo damage bonus up to +125%.',
    r => '+' + (5 * r) + '%/bounce (up to +' + (25 * r) + '%)'],
  ['shatter_impact', 'Overkill Shatter', 5, [9],
    'Excess lethal damage splashes into an adjacent solid tile or hostile barrier.',
    r => Math.round(25 + 18.75 * (r - 1)) + '% overkill splash'],
  ['perpetual_engine', 'Perpetual Engine', 5, [10],
    'Striking exposed or breaking gold treasure restores flight lifespan.',
    r => '+' + r + ' s on exposed gold hits'],
  ['kinetic_resonance', 'Resonance Shockwave', 5, [11],
    'Every 35 global bounces unleashes a radial kinetic shockwave at the impact site.',
    r => (6 + 3 * r) + ' damage · ' + (1 + Math.ceil(r / 2)) + '-tile radius'],
  ['juggernaut_overdrive', 'Juggernaut Overdrive', 1, [13, 14, 16],
    'Every 8th bounce primes a 4× Juggernaut orb that plows straight through any tile or barrier it destroys.',
    () => '4× impact + overkill pierce'],
  ['infinite_momentum', 'Infinite Momentum', Infinity, [18],
    'Endlessly scale projectile velocity and flight lifespan.',
    r => '+' + (2 * r) + '% speed · +' + (.25 * r).toFixed(2) + ' s lifespan'],
]);

const BALLISTICS_NODES = buildConstellation('BALLISTICS', [
  ['overclocked_trigger', 'Overclocked Trigger', 10, [],
    'Accelerate firing cadence for all player shots and automated turrets.',
    r => '+' + (12 * r) + '% fire rate'],
  ['twin_barrel_cursor', 'Multi-Barrel Array', 4, [0],
    'Fan Pulse volleys across multiple barrels. Combat turrets gain extra barrels at ranks 1 and 3.',
    r => (1 + r) + ' barrels'],
  ['burst_chamber', 'Burst Chamber', 5, [0],
    'Every sixth trigger fires a rapid three-volley burst for a single shot cost.',
    r => '3 volleys · ' + (65 - 10 * r) + ' ms spacing'],
  ['kinetic_siphon', 'Spall Fragmentation', 8, [0],
    'Shattered tiles can eject a free ricocheting Pulse fragment in a random direction.',
    r => (2.5 * r).toFixed(1) + '% fragment chance'],
  ['void_drone_alpha', 'Void Drone Squadron', 5, [0],
    'Deploy autonomous drones around your launch point to attack nearby rock and incoming threats.',
    r => r + (r === 1 ? ' drone' : ' drones')],
  ['ricochet_chain_lightning', 'Arcing Munitions', 6, [0],
    'Pulse and Tachyon impacts arc lightning to solid tiles or hostiles within four cells.',
    r => r + ' arcs × ' + (2 + .5 * r).toFixed(1) + ' HP'],
  ['scatter_volley', 'Flank Scatter', 5, [1],
    'Volleys can launch an extra flanking projectile at ±22°.',
    r => (12 * r) + '% flank chance'],
  ['suppressive_fire', 'Suppressive Tracers', 5, [2],
    'Every eighth trigger fires high-velocity armor-piercing tracers for triple damage.',
    r => '3× impact · +' + (6 * r) + '% tracer speed'],
  ['spool_up_capacitor', 'Rotary Spool-Up', 5, [2],
    'Hold fire for 2.5 seconds to ramp up weapon cycling speed.',
    r => '+' + (24 * r) + '% peak fire rate'],
  ['micro_missile_pod', 'Seeker Pod', 5, [3],
    'Every twelfth trigger launches a homing dart seeking the nearest buried gold or revealed enemy.',
    r => '+' + (4 + 3 * r) + ' seeker damage'],
  ['drone_overclock', 'Drone Overclock', 5, [4],
    'Drones inherit Multi-Barrel spread and cycle shots faster.',
    r => '+' + (18 * r) + '% drone fire rate'],
  ['static_discharge', 'Kinetic Static Field', 5, [5],
    'Sweeping your launch point across cleared ground zaps nearby rock or enemies every 260 pixels.',
    r => (4 * r) + ' arc damage'],
  ['magazine_compression', 'Salvo Compression', 5, [6],
    'Pausing fire for 1.5 seconds loads five simultaneous volleys into your next trigger pull for one cost.',
    r => '5 volleys · ' + (35 - 3 * r) + '° spread'],
  ['critical_ballistics', 'Critical Ballistics', 5, [7],
    'Pulse and Tachyon impacts can critically strike for triple damage.',
    r => (6 * r) + '% crit chance'],
  ['ballistic_frenzy', 'Ballistic Frenzy', 5, [8],
    'Each active friendly projectile adds +0.6% fire rate up to the rank ceiling.',
    r => 'Up to +' + (22 * r) + '% fire rate'],
  ['heavy_caliber', 'Heavy-Caliber Cores', 5, [9],
    'Increase base Pulse impact damage and onboard Ball-Gun turret damage.',
    r => (2 + .75 * r).toFixed(2) + ' Pulse HP · ' + (6 + 2 * r) + ' gun dmg'],
  ['crossfire_link', 'Plasma Crossfire', 5, [10],
    'Tether two or more active drones with cutting plasma beams.',
    r => (4 * r) + ' beam HP/s'],
  ['auto_turret_beacon', 'Turret Command Uplink', 4, [10],
    'Unlock extra automated turret slots (up to 10 total) and smart wall-targeting barrels.',
    r => '+' + r + ' turret slots'],
  ['bullet_hell_void', 'Bullet Hell Void', 1, [13, 14, 15],
    'Keep full Pulse spread while also launching a free Nova every 18th Pulse trigger and a Cluster Bomb every 90th.',
    () => '+Free Nova ×18 · +Cluster ×90'],
  ['infinite_swarm', 'Infinite Swarm', Infinity, [18],
    'Endlessly scale firing cadence and Spall Fragmentation chance.',
    r => '+' + (3 * r) + '% rate · +' + (.5 * r).toFixed(1) + '% Spall'],
]);

const ARSENAL_NODES = buildConstellation('ARSENAL', [
  ['capacitor_efficiency', 'Ordnance Economizer', 8, [],
    'Reduce Charge cost of Nova, Cluster Bomb, and Mega-Nova.',
    r => (25 - .75 * r).toFixed(2).replace(/\.00$/, '') + ' Nova · -' + r + ' Cluster/Mega'],
  ['volatile_core', 'Blast Radius Core', 6, [0],
    'Expand the Nova blast footprint and strengthen outermost edge damage.',
    r => ['3×3', '3×3 + edge', '5×5 cross', '5×5 cross + edge', '5×5', '5×5 + edge', '7×7'][r]],
  ['thermobaric_payload', 'Thermobaric Payload', 8, [0],
    'Amplify direct center and splash damage of Nova and Cluster blasts.',
    r => (14 + 2 * r) + ' center / ' + (7 + 1.25 * r).toFixed(2).replace(/\.00$/, '') + ' splash'],
  ['chain_detonation', 'Chain Detonation', 6, [0],
    'Tiles or structures destroyed by explosions can trigger free 3×3 chain blasts up to three layers deep.',
    r => (6 * r) + '% chain chance'],
  ['aftershock_tremor', 'Plasma Afterburn', 5, [0],
    'Nova blasts leave burning plasma pools for 1.5 seconds dealing continuous thermal damage.',
    r => (4 + 2 * r) + ' HP/s · ' + (8 * r) + ' max pools'],
  ['cluster_sub_munitions', 'Cluster Sub-Munitions', 5, [0],
    'Unlock Cluster Bomb on key 5 (60 base Charge), splitting into radial mini-Novas on first impact.',
    r => (4 + 2 * r) + ' mini-Novas'],
  ['shrapnel_burst', 'Flechette Shrapnel', 5, [1],
    'Fire piercing flechette needles outward from every Nova detonation.',
    r => (2 + 2 * r) + ' needles × ' + (2 + r) + ' HP'],
  ['concussive_wave', 'Siege Concussion', 5, [2],
    'Amplify explosive damage against Encrypted Vault walls and enemy or rival structures.',
    r => '+' + (25 * r) + '% siege damage'],
  ['napalm_gel', 'Slag Vulnerability', 5, [3],
    'Explosions superheat surviving rock and structures for 4 seconds, increasing all damage they take.',
    r => '+' + (12 * r) + '% vulnerability · ' + (256 * r) + ' tiles'],
  ['pyroclastic_echo', 'Pyroclastic Rebound', 5, [4],
    'Nova orbs trigger extra 3×3 blasts on their second and third rebounds.',
    r => (5 + 2.5 * r).toFixed(1) + ' rebound damage'],
  ['mega_nova_overcharge', 'Mega-Nova Overcharge', 5, [5],
    'Hold fire with Nova selected to launch a double-radius Mega-Nova.',
    r => (.8 - .1 * r).toFixed(1) + ' s hold time'],
  ['volatile_mine_seeder', 'Seismic Mine Seeder', 5, [3],
    'Nova impacts can arm surviving ordinary rock tiles into Volatile Mines.',
    r => (5 * r) + '% arming chance'],
  ['seismic_breacher', 'Bunker Breacher', 5, [6],
    'Shockwaves punch one tile past the blast edge to damage buried gold, capacitors, and enemy barriers.',
    r => (25 * r) + '% breach splash'],
  ['reactive_armor_strip', 'Armor-Piercing Yield', 5, [7],
    'Bypass the blast resistance of armored vault walls and fortified barriers.',
    r => Math.round(25 + 18.75 * (r - 1)) + '% resistance bypass'],
  ['demolitionist', 'Demolition Expert', 5, [11],
    'Add one outer ring to Volatile Mine detonations and amplify mine blast damage.',
    r => '+' + (25 * r) + '% mine damage · +1 ring'],
  ['thermal_venting', 'Thermal Venting', 5, [8],
    'Every fifth Nova vents heat to make your next Nova free and faster.',
    r => 'Free 5th Nova · +' + (8 * r) + '% orb speed'],
  ['doomsday_yield', 'Doomsday Shockring', 5, [9],
    'Add an extra outer shockring to Nova, Cluster, and Volatile Mine explosions.',
    r => (30 * r) + '% outer ring damage'],
  ['cluster_recursion', 'Cluster Recursion', 4, [10],
    'Each Cluster sub-munition pulses repeated mini-blasts every 0.35 s before expiring.',
    r => (1 + r) + ' blasts per fragment'],
  ['apocalypse_cascade', 'Apocalypse Cascade', 1, [13, 14, 16],
    'Full Nova impacts launch three homing mini-Novas and extend Chain Detonation depth to 4.',
    () => '3 seekers · chain depth 4'],
  ['infinite_ordnance', 'Infinite Ordnance', Infinity, [18],
    'Endlessly scale all explosion damage and Chain Detonation probability.',
    r => '+' + (4 * r) + '% blast dmg · +' + (1.5 * r).toFixed(1) + '% chain'],
]);

const EXCAVATION_NODES = buildConstellation('EXCAVATION', [
  ['deep_void_battery', 'Deep Void Battery', 6, [],
    'Extract extra Charge from armored veins, vault walls, and hostile structures; retain more Charge on HomeBase reboot.',
    r => '+' + r + ' armored Charge · +' + (5 * r) + '% reboot keep'],
  ['phase_conduit', 'Phase Conduit', 5, [0],
    'Reduce Phase and Tachyon Charge costs while extending Phase flight lifespan.',
    r => '-' + (3 * r) + ' Phase / -' + r + ' Tachyon Charge · +' + (2 * r) + ' s'],
  ['ore_refinery', 'Block Masons', 5, [0],
    'Cleared standard rock tiles have a chance to yield double Blocks for fortifications and turrets.',
    r => '+' + (20 * r) + '% bonus Block yield'],
  ['cargo_magnet', 'Cargo Magnetics', 5, [0],
    'Passing balls vacuum dropped cargo crates from nearby floor tiles and earn bonus Charge when banking.',
    r => r + '-tile vacuum · +' + (10 * r) + '% banked Charge'],
  ['tachyon_lensing', 'Tachyon Lensing', 5, [0],
    'Focus Tachyon particle density for stronger impact damage and extended beam duration.',
    r => '+' + (25 * r) + '% Tachyon dmg · +' + (2 * r) + ' s life'],
  ['citadel_plating', 'Citadel Plating', 5, [0],
    'Reinforce HomeBase maximum integrity and boost Repair Turret healing output.',
    r => '+' + (80 * r) + ' Base HP · +' + (25 * r) + '% repair output'],
  ['quantum_tunneling', 'Quantum Tunneling', 5, [1],
    'Cut Phase lifespan drain per pierced tile and shear both side lanes along the Phase beam.',
    r => '-' + (14 * r) + '% Phase drain · ' + (1.5 * r).toFixed(1) + ' side-lane HP'],
  ['lance_borer', 'Phase Rail Lance', 5, [1],
    'Phase impacts project a forward piercing lance into solid tiles ahead of the orb.',
    r => r + ' tiles ahead × ' + (3 + r) + ' HP'],
  ['seismic_sonar', 'Seismic Sonar', 5, [2],
    'Sweep from your launch point to reveal buried gold, Void Relics, and hidden outposts.',
    r => (4 + 4 * r) + '-tile radar radius'],
  ['capacitor_overcharge', 'Leyline Extraction', 5, [3],
    'Cleared tiles can yield bonus Charge, and buried Charge Capacitors award extra Charge.',
    r => '+' + (15 * r) + '% bonus Charge · +' + (4 * r) + ' Capacitor yield'],
  ['tachyon_thermal_shear', 'Tachyon Thermal Shear', 5, [4],
    'Tachyon impacts can sear four-way adjacent tiles with thermal shock.',
    r => (16 * r) + '% chance · ' + (2 + r) + ' thermal HP'],
  ['aegis_network', 'Aegis Grid', 5, [5],
    'Increase Force Field max HP and expand cargo drop-off range around linked structures.',
    r => '+' + (15 * r) + '% Shield HP · ' + Math.ceil(r / 2) + '-tile drop aura'],
  ['prism_harmonizer', 'Prism Harmonizer', 5, [6],
    'Active Prisms also split Phase and Tachyon shots once and grant bonus flight lifespan.',
    r => '+' + (1.5 * r).toFixed(1) + ' s on split · Phase & Tachyon split'],
  ['subspace_rift', 'Subspace Rift', 5, [7],
    'Phase and Tachyon hits can tear a subspace rift 3 tiles behind the struck target.',
    r => (12 * r) + '% chance · ' + (6 + 3 * r) + ' rift HP'],
  ['gravity_well', 'Gravity Vortex', 4, [8],
    'Curve active balls in flight toward nearby rock and enemies, slow hostile shots near HomeBase, and start cleanup homing earlier.',
    r => (9 * r) + '% active pull · ' + (15 * r) + '% Base slow'],
  ['vein_prospector', 'Motherlode Prospector', 5, [9],
    'Uncovered gold treasures and destroyed enemy or rival structures can yield an extra Upgrade Point.',
    r => (15 * r) + '% bonus point chance'],
  ['vault_cracker', 'Vault Cracker', 5, [10],
    'Deal bonus damage with all weapons against armored veins, Encrypted Vaults, and rival shields.',
    r => '+' + (25 * r) + '% armor & vault damage'],
  ['harmonic_auto_repair', 'Nanite Auto-Grid', 5, [11],
    'Structures linked to HomeBase regenerate health over time and combat turrets cost fewer Blocks.',
    r => '+' + (1.5 * r).toFixed(1) + ' linked HP/s · -' + (4 * r) + ' Turret cost'],
  ['golden_jackpot', 'Golden Singularity', 1, [6, 14, 15],
    'Plant up to 100 extra gold treasures once per world. Gold breaks and Phase crossing Nova zones unleash scaled 7×7 Singularity shockwaves and heal HomeBase.',
    () => '+100 gold · 7×7 Gold & Phase×Nova Singularity'],
  ['infinite_architect', 'Infinite Architect', Infinity, [18],
    'Endlessly scale global mining damage, block & charge yield, and allied structure integrity.',
    r => '+' + (3 * r) + '% all damage · +' + (3 * r) + '% structure HP'],
]);

const SKILL_NODES = [
  ...KINETIC_NODES,
  ...BALLISTICS_NODES,
  ...ARSENAL_NODES,
  ...EXCAVATION_NODES,
];
const SKILLS_BY_ID = Object.fromEntries(SKILL_NODES.map(node => [node.id, node]));
const emptyRanks = () => Object.fromEntries([
  ...SKILL_NODES.map(node => [node.id, 0]),
  ['perpetual_motion', 0],
  ['singularity_reaction', 0],
]);

const LOWER_TIER_SPEND = Object.freeze({ 1: 0, 2: 2, 3: 5, CAPSTONE: 9, PRESTIGE: 0 });

function rankPrice(node, rank) {
  if (node.costPerRank) return node.costPerRank;
  if (node.tier === 'PRESTIGE') return 10 + rank * 3;
  return node.tier === 'CAPSTONE' ? 15 : RANK_COSTS[Math.min(rank, RANK_COSTS.length - 1)];
}

function lowerTierSpend(node, ranks) {
  const targetTier = node.tier === 'CAPSTONE' ? 4 : node.tier;
  let spent = 0;
  for (const lower of SKILL_NODES) {
    if (lower.branch === node.branch && typeof lower.tier === 'number' && lower.tier < targetTier) {
      for (let rank = 0; rank < (ranks[lower.id] || 0); rank++) spent += rankPrice(lower, rank);
    }
  }
  return spent;
}

function skillCost(id, ranks, points) {
  const node = Object.hasOwn(SKILLS_BY_ID, id) && SKILLS_BY_ID[id];
  if (!node) return { available: false, reason: 'Unknown skill' };
  if (ranks[id] >= node.maxRank) return { available: false, reason: 'Max rank' };
  const missing = node.prerequisites.filter(key => !ranks[key]);
  const minimum = LOWER_TIER_SPEND[node.tier];
  const spent = lowerTierSpend(node, ranks);
  const requirements = [];
  if (minimum) requirements.push(spent + ' / ' + minimum + ' points in lower tiers');
  if (missing.length) requirements.push('Requires ' + missing.map(key => SKILLS_BY_ID[key].name).join(' and '));
  if (spent < minimum || missing.length) {
    const shortfall = Math.max(0, minimum - spent);
    const reason = shortfall
      ? 'Spend ' + shortfall + ' more ' + (shortfall === 1 ? 'point' : 'points') + ' in lower tiers'
      : requirements[requirements.length - 1];
    return { available: false, reason, progress: requirements.join(' · '), cost: rankPrice(node, ranks[id] || 0) };
  }
  const available = points >= rankPrice(node, ranks[id] || 0);
  return { available, reason: available ? 'Available' : 'Not enough upgrade points', cost: rankPrice(node, ranks[id] || 0) };
}

function affordableRanks(node, rank, points, bulk) {
  if (!bulk) return { count: 1, spent: rankPrice(node, rank) };
  if (node.tier === 'PRESTIGE') {
    let low = 0, high = Math.min(Number.MAX_SAFE_INTEGER - rank, Math.floor(points / rankPrice(node, rank)));
    const price = count => count * (rankPrice(node, rank) + 1.5 * (count - 1));
    while (low < high) {
      const mid = low + Math.ceil((high - low) / 2);
      if (price(mid) <= points) low = mid;
      else high = mid - 1;
    }
    return { count: low, spent: price(low) };
  }
  let count = 0, spent = 0;
  while (rank + count < node.maxRank && spent + rankPrice(node, rank + count) <= points) {
    spent += rankPrice(node, rank + count++);
  }
  return { count, spent };
}

function validRanks(ranks, previous = false) {
  if (!ranks || typeof ranks !== 'object' || Array.isArray(ranks)) return false;
  return SKILL_NODES.every(node => {
    const rank = ranks[node.id] ?? (previous ? 0 : undefined);
    return Number.isSafeInteger(rank) && rank >= 0 && rank <= node.maxRank;
  }) && [undefined, 0, 1].includes(ranks.singularity_reaction) && [undefined, 0, 1].includes(ranks.perpetual_motion);
}

function refundRetiredSkills(ranks, spent) {
  let refund = 0;
  for (const [id, rank] of Object.entries(ranks)) {
    if (!Number.isSafeInteger(rank) || rank <= 0 || Object.hasOwn(LEGACY_SKILLS, id)) continue;
    if (RETIRED_PRESTIGE.has(id)) refund += rank * (10 + 1.5 * (rank - 1));
    else if (RETIRED_CAPSTONES.has(id)) refund += 15;
    else refund += RANK_COSTS.slice(0, rank).reduce((sum, cost) => sum + cost, 0);
  }
  return Math.min(refund, spent);
}

const DEFENSE_LINKS = {
  KINETIC: ['Shield damage reduction', .45, 30],
  BALLISTICS: ['Turret fire rate', .65, 28],
  ARSENAL: ['Siege damage to hostile structures', .80, 28],
  EXCAVATION: ['HomeBase damage reduction', .55, 26],
};

function defenseBonus(branch, ranks) {
  const [, limit, half] = DEFENSE_LINKS[branch];
  return limit * ranks / (ranks + half);
}

function defenseModifiers(ranks) {
  const levels = { KINETIC: 0, BALLISTICS: 0, ARSENAL: 0, EXCAVATION: 0 };
  for (const node of SKILL_NODES) levels[node.branch] += ranks[node.id] || 0;
  const architect = ranks.infinite_architect || 0;
  const structureScale = 1 + .03 * architect;
  return Object.freeze({
    levels: Object.freeze(levels),
    shieldReduction: defenseBonus('KINETIC', levels.KINETIC),
    turretRate: (1 + defenseBonus('BALLISTICS', levels.BALLISTICS)) / 1.05,
    siegeDamage: 1 + defenseBonus('ARSENAL', levels.ARSENAL),
    baseReduction: defenseBonus('EXCAVATION', levels.EXCAVATION),
    rebootRetention: Math.min(.9, .5 + .05 * (ranks.deep_void_battery || 0)),
    slow: Math.min(.7, .15 * (ranks.gravity_well || 0)),
    repair: Math.round((25 + 4 * (ranks.superball_alloy || 0)) * (1 + .25 * (ranks.citadel_plating || 0))),
    repairPulseBonus: 1 + .25 * (ranks.citadel_plating || 0),
    baseHpBonus: 80 * (ranks.citadel_plating || 0),
    shieldHpScale: (1 + .15 * (ranks.aegis_network || 0)) * structureScale,
    structureScale,
    dropAura: Math.ceil((ranks.aegis_network || 0) / 2),
    autoRegen: 1.5 * (ranks.harmonic_auto_repair || 0),
    turretDiscount: 4 * (ranks.harmonic_auto_repair || 0),
    fan: Math.ceil((ranks.twin_barrel_cursor || 0) / 2),
  });
}

const DEFENSE_DETAILS = {
  velocity_coil: 'All combat turret types inherit the speed bonus.',
  superball_alloy: 'Each rank also boosts manual structure repair HP.',
  wall_capacitor: 'Friendly shield hits recover +1 Charge per rank.',
  kinetic_battering_ram: 'Bonus damage applies to enemy and rival structures above 20 HP.',
  ricochet_amplifier: 'Turret shots can prime and discharge on enemy structures.',
  momentum_conservation: 'Destroying a hostile or rival structure refunds flight time.',
  juggernaut_overdrive: 'Juggernauts plow straight through any barrier they destroy.',
  twin_barrel_cursor: 'Combat turrets add +1 barrel at rank 1 and another at rank 3.',
  void_drone_alpha: 'Drones prioritize incoming hostile shots and nearby enemy or rival turrets.',
  drone_overclock: 'Drones use full Multi-Barrel spread against nearby threats.',
  auto_turret_beacon: 'Up to 10 combat turrets total. Respeccing refunds Blocks for surplus turrets.',
  critical_ballistics: 'Allied Pulse and Tachyon turrets can critically strike structures.',
  heavy_caliber: 'Pulse turrets and Ball-Guns inherit the damage bonus.',
  bullet_hell_void: 'Every 18th Pulse turret volley launches a free Nova.',
  napalm_gel: 'Superheated vulnerability also applies to enemy and rival structures.',
  concussive_wave: 'Enemy and rival barriers take +25% more explosive damage per rank.',
  chain_detonation: 'Hostile structures destroyed by explosions can trigger chain blasts.',
  deep_void_battery: 'Retain +5% more Charge per rank when HomeBase reboots.',
  seismic_sonar: 'Reveals buried Void Relics and hidden enemy outposts inside scan range.',
  gravity_well: 'Slows hostile shots within 7 tiles of HomeBase by 15% per rank.',
  golden_jackpot: 'Mining gold restores 25 HomeBase HP and enables Phase×Nova Singularity.',
  citadel_plating: 'Directly increases HomeBase max HP and Repair Turret healing.',
  aegis_network: 'Expands cargo drop-off aura around linked walls and turrets.',
  harmonic_auto_repair: 'Passively regenerates all structures linked to HomeBase.',
};

function computeSkillModifiers(ranks) {
  const r = id => ranks[id] || 0;
  const gravity = r('gravity_well');
  const ricochet = r('ricochet_amplifier');
  const tunneling = r('quantum_tunneling');
  const economizer = r('capacitor_efficiency');
  const architect = r('infinite_architect');
  const momentum = r('infinite_momentum');
  const swarm = r('infinite_swarm');
  const ordnance = r('infinite_ordnance');
  return Object.freeze({
    defense: defenseModifiers(ranks),
    arsenal: Object.freeze(Object.fromEntries(ARSENAL_NODES.map(node => [node.id, r(node.id)]))),
    ballistics: Object.freeze(Object.fromEntries(BALLISTICS_NODES.map(node => [node.id, r(node.id)]))),
    kinetic: Object.freeze(Object.fromEntries(KINETIC_NODES.map(node => [node.id, r(node.id)]))),
    excavation: Object.freeze(Object.fromEntries(EXCAVATION_NODES.map(node => [node.id, r(node.id)]))),
    explosion: 1 + .04 * ordnance + .03 * architect,
    chainChance: Math.min(.85, .06 * r('chain_detonation') + .015 * ordnance),
    speed: 450 * (1 + .08 * r('velocity_coil') + .02 * momentum),
    fireRate: 2 * (1 + .12 * r('overclocked_trigger') + .03 * swarm),
    lifespan: 12 + 3 * r('superball_alloy') + .25 * momentum,
    damage: 1 + .03 * architect,
    pulseDamage: (2 + .75 * r('heavy_caliber')) / 2,
    ballGunDamage: 6 + 2 * r('heavy_caliber'),
    tachyonSpeed: 3.2 * (1 + .10 * r('aero_core')),
    tachyonHP: .8 + .35 * r('gyroscopic_spin'),
    tachyonDamage: 1 + .25 * r('tachyon_lensing'),
    tachyonLife: 2 * r('tachyon_lensing'),
    tachyonCost: Math.max(3, 10 - r('phase_conduit')),
    phaseLife: 2 * r('phase_conduit'),
    phaseDamage: 1 + .12 * tunneling,
    phaseSide: 1.5 * tunneling,
    phaseDrain: .35 * Math.max(.2, 1 - .14 * tunneling),
    novaDamage: 1,
    novaSplash: 1,
    novaCost: Math.max(6, 25 - .75 * economizer),
    clusterDiscount: economizer,
    phaseCost: Math.max(15, 50 - 3 * r('phase_conduit')),
    homingThreshold: [.98, .93, .88, .82, .75][Math.min(4, gravity)],
    homingBlend: [.2, .28, .36, .44, .52][Math.min(4, gravity)],
    sonarRadius: r('seismic_sonar') ? 4 + 4 * r('seismic_sonar') : 0,
    ricochetInterval: ricochet ? 11 - ricochet : 0,
    battery: r('deep_void_battery'),
    volatileRank: r('volatile_core'),
    twinRank: r('twin_barrel_cursor'),
    perpetual: !!r('perpetual_motion'),
    jackpot: !!r('golden_jackpot'),
    bulletHell: !!r('bullet_hell_void'),
    reaction: !!(r('singularity_reaction') || r('golden_jackpot')),
    phasePrism: !!r('prism_harmonizer'),
    prismBonus: 1.5 * r('prism_harmonizer'),
    siphon: Math.min(.35, .025 * r('kinetic_siphon') + .005 * swarm),
    siphonOverflow: Math.max(0, (.025 * r('kinetic_siphon') + .005 * swarm) - .35) * 8,
    capBonus: 1.5 + .15 * architect,
    armorDamage: 1 + .25 * r('vault_cracker'),
    vaultDamage: 1 + .25 * r('vault_cracker'),
    blockYield: .20 * r('ore_refinery') + .02 * architect,
    cargoVacuum: r('cargo_magnet'),
    deliveryBonus: .10 * r('cargo_magnet') + .02 * architect,
    chargeYield: .15 * r('capacitor_overcharge'),
    capacitorBonus: 4 * r('capacitor_overcharge'),
    goldYield: Math.min(.85, .15 * r('vein_prospector')),
    mineDamage: 1,
    miniLife: 4 + .4 * r('superball_alloy'),
    miniSpeed: 1.25 + .04 * r('aero_core'),
    heatChance: .16 * r('tachyon_thermal_shear'),
    heatDamage: 2 + r('tachyon_thermal_shear'),
    pull: Math.min(.42, .09 * gravity),
    rail: r('lance_borer'),
    railDamage: 3 + r('lance_borer'),
    riftChance: .12 * r('subspace_rift'),
    riftDamage: 6 + 3 * r('subspace_rift'),
  });
}

const getComputedStats = computeSkillModifiers;

function skillStat(node, rank) {
  if (!rank) return 'Inactive';
  if (node.stat) return node.stat(rank);
  return 'Rank ' + rank + ' · ' + node.description;
}

function skillDescription(node) {
  return node.description;
}
