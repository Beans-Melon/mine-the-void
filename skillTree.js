'use strict';

const RANK_COSTS = Object.freeze([1, 1, 2, 2, 3, 4, 5, 6, 8, 10]);
const LEGACY_SKILLS = Object.freeze({
  velocity_coil: [5, 1], superball_alloy: [3, 1], ricochet_amplifier: [3, 2], perpetual_motion: [1, 3],
  overclocked_trigger: [5, 1], twin_barrel_cursor: [2, 2], kinetic_siphon: [3, 2], bullet_hell_void: [1, 3],
  capacitor_efficiency: [4, 1], volatile_core: [3, 2], quantum_tunneling: [3, 2], singularity_reaction: [1, 3],
  deep_void_battery: [4, 1], seismic_sonar: [3, 1], gravity_well: [2, 2], golden_jackpot: [1, 3],
});

const RETIRED_CAPSTONES = new Set(["juggernaut_overdrive","light_speed_annihilator","supermassive_collapse","apocalypse_cascade","singularity_laser","god_of_the_void"]);
const RETIRED_PRESTIGE = new Set(["infinite_momentum","infinite_velocity","infinite_swarm","infinite_gravity","infinite_ordnance","infinite_wavelength","infinite_fortune","infinite_architect"]);
const SKILL_BRANCHES = [{"id":"KINETIC","color":"#38F6FF","name":"Kinetic"},{"id":"BALLISTICS","color":"#E0FFFF","name":"Ballistics"},{"id":"ARSENAL","color":"#FF47A3","name":"Arsenal"},{"id":"EXCAVATION","color":"#FFD166","name":"Excavation"}];
const KINETIC_NODES = `velocity_coil|Velocity Coil|10|8% speed per rank
superball_alloy|Superball Alloy|10|3 seconds of lifespan per rank
aero_core|Aero-Core|5|15% less sharp-angle damping per rank
wall_capacitor|Wall Capacitor|5|Wall bounces grant 10% speed and 0.3 seconds of life
slipstream_wake|Slipstream Wake|5|Above 800 px/s grazed tiles take 1 HP/s
kinetic_battering_ram|Kinetic Battering Ram|5|15% extra damage per rank against tiles above 15 HP
ricochet_amplifier|Ricochet Amplifier|8|Every 11 minus rank bounces primes a 2.5× hit
momentum_conservation|Momentum Conservation|5|Refunds 0.15 seconds per rank on tile breaks
gyroscopic_spin|Gyroscopic Spin|5|Steers up to 4° per rank toward nearby solid tiles
hyper_elasticity|Hyper-Elasticity|5|Adds 20% ball damage every fifteen bounces
twin_split_trajectory|Twin-Split Trajectory|5|2% per rank to clone at half life on a wall bounce
kinetic_echo|Kinetic Echo|5|Bounce echoes detonate for 1.5 HP after 0.3 seconds
terminal_velocity|Terminal Velocity|5|Above 1,500 px/s, 35% chance to deal 2.5× damage
shard_fission|Shard Fission|5|Expiring balls split into 2–6 three-second micro-shards with 1 base HP
pinball_bumper|Pinball Bumper|5|Consecutive tile bounces build up to double damage
shatter_impact|Shatter Impact|5|Splashes 25%–100% of excess damage to a solid neighbor
perpetual_engine|Perpetual Engine|5|Gold hits restore one second per rank
kinetic_resonance|Kinetic Resonance|5|Every 50 bounces strikes around the cursor
juggernaut_overdrive|Juggernaut Overdrive|1|Every tenth bounce primes a 4× orb that pierces tiles below 5 HP
infinite_momentum|Infinite Momentum|0|2% speed and 0.25 seconds of lifespan per rank`.split('\n').map((entry, slot, rows) => {
  const [id, name, max, description] = entry.split('|');
  const tier = [1, 2, 1, 1, 1, 1, 3, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 'CAPSTONE', 'PRESTIGE'][slot];
  const parent = slot === 0 ? [] : slot < 6 || slot === 7 ? ['velocity_coil'] : slot === 6 ? ['superball_alloy']
    : slot === 12 ? ['aero_core']
    : slot < 18 ? [rows[slot - 6].split('|')[0]] : slot === 18 ? ['terminal_velocity', 'perpetual_engine'] : ['juggernaut_overdrive'];
  return { id, name, maxRank: Number(max) || Infinity, description, slot, tier, branch: 'KINETIC', prerequisites: parent, effect: id, increment: 1 };
});
const SKILL_NODES = [...KINETIC_NODES, ...[
  {
    "id": "overclocked_trigger",
    "branch": "BALLISTICS",
    "tier": 1,
    "name": "Overclocked Trigger",
    "maxRank": 5,
    "costPerRank": 1,
    "prerequisites": [],
    "description": "Cycle the launcher faster. Each rank adds 20% of the base fire rate.",
    "slot": 0,
    "group": 1,
    "effect": "overclocked_trigger",
    "increment": 1
  },
  {
    "id": "twin_barrel_cursor",
    "branch": "BALLISTICS",
    "tier": 2,
    "name": "Twin-Barrel Cursor",
    "maxRank": 2,
    "costPerRank": 2,
    "prerequisites": [
      "overclocked_trigger"
    ],
    "description": "Fan Pulse shots outward. Other shot types retain a single projectile.",
    "slot": 1,
    "group": 1,
    "effect": "twin_barrel_cursor",
    "increment": 1
  },
  {
    "id": "kinetic_siphon",
    "branch": "BALLISTICS",
    "tier": 3,
    "name": "Kinetic Siphon",
    "maxRank": 3,
    "costPerRank": 2,
    "prerequisites": [
      "twin_barrel_cursor"
    ],
    "description": "A cleared tile can release a free Pulse orb in a random direction.",
    "slot": 2,
    "group": 1,
    "effect": "kinetic_siphon",
    "increment": 1
  },
  {
    "id": "bullet_hell_void",
    "branch": "BALLISTICS",
    "tier": "CAPSTONE",
    "name": "Bullet Hell Void",
    "maxRank": 1,
    "costPerRank": 3,
    "prerequisites": [
      "kinetic_siphon"
    ],
    "description": "Hold fire for three seconds to reach double fire rate. Every 25th Pulse trigger fires a free Nova instead.",
    "slot": 3,
    "group": 1,
    "effect": "bullet_hell_void",
    "increment": 1
  },
  {
    "id": "capacitor_efficiency",
    "branch": "ARSENAL",
    "tier": 1,
    "name": "Capacitor Efficiency",
    "maxRank": 4,
    "costPerRank": 1,
    "prerequisites": [],
    "description": "Conserve charge. Each rank cuts Nova cost by one and Phase cost by two.",
    "slot": 0,
    "group": 2,
    "effect": "capacitor_efficiency",
    "increment": 1
  },
  {
    "id": "volatile_core",
    "branch": "ARSENAL",
    "tier": 2,
    "name": "Volatile Core",
    "maxRank": 3,
    "costPerRank": 2,
    "prerequisites": [
      "capacitor_efficiency"
    ],
    "description": "Widen and strengthen the Nova blast.",
    "slot": 1,
    "group": 2,
    "effect": "volatile_core",
    "increment": 1
  },
  {
    "id": "quantum_tunneling",
    "branch": "ARSENAL",
    "tier": 2,
    "name": "Quantum Tunneling",
    "maxRank": 3,
    "costPerRank": 2,
    "prerequisites": [
      "capacitor_efficiency"
    ],
    "description": "Spend less Phase lifespan per tile. At rank three, Phase strips both sides of its travel lane.",
    "slot": 2,
    "group": 2,
    "effect": "quantum_tunneling",
    "increment": 1
  },
  {
    "id": "singularity_reaction",
    "branch": "ARSENAL",
    "tier": "CAPSTONE",
    "name": "Singularity Reaction",
    "maxRank": 1,
    "costPerRank": 3,
    "prerequisites": [
      "volatile_core",
      "quantum_tunneling"
    ],
    "description": "Phase crossing a fresh Nova blast strips two layers in a 7×7 square. Each Phase ball has a half-second cooldown.",
    "slot": 3,
    "group": 2,
    "effect": "singularity_reaction",
    "increment": 1
  },
  {
    "id": "deep_void_battery",
    "branch": "EXCAVATION",
    "tier": 1,
    "name": "Deep Void Battery",
    "maxRank": 4,
    "costPerRank": 1,
    "prerequisites": [],
    "description": "Recover extra charge from armored tiles that began with more than 20 HP.",
    "slot": 0,
    "group": 3,
    "effect": "deep_void_battery",
    "increment": 1
  },
  {
    "id": "seismic_sonar",
    "branch": "EXCAVATION",
    "tier": 2,
    "name": "Seismic Sonar",
    "maxRank": 3,
    "costPerRank": 1,
    "prerequisites": [
      "deep_void_battery"
    ],
    "description": "Sweep for hidden treasure. Gold tiles near your launch point pulse every 1.2 seconds.",
    "slot": 1,
    "group": 3,
    "effect": "seismic_sonar",
    "increment": 1
  },
  {
    "id": "gravity_well",
    "branch": "EXCAVATION",
    "tier": 3,
    "name": "Gravity Well",
    "maxRank": 2,
    "costPerRank": 2,
    "prerequisites": [
      "seismic_sonar"
    ],
    "description": "Wall bounces begin steering toward remaining tiles sooner and with more force.",
    "slot": 2,
    "group": 3,
    "effect": "gravity_well",
    "increment": 1
  },
  {
    "id": "golden_jackpot",
    "branch": "EXCAVATION",
    "tier": "CAPSTONE",
    "name": "Golden Jackpot",
    "maxRank": 1,
    "costPerRank": 3,
    "prerequisites": [
      "gravity_well"
    ],
    "description": "Hide up to 100 more treasures once per world. Each gold tile cleared while active strips two layers across a 7×7 square.",
    "slot": 3,
    "group": 3,
    "effect": "golden_jackpot",
    "increment": 1
  }
]];
const SKILLS_BY_ID = Object.fromEntries(SKILL_NODES.map(node => [node.id, node]));
const emptyRanks = () => Object.fromEntries([...SKILL_NODES.map(node => [node.id, 0]), ['perpetual_motion', 0]]);

const LOWER_TIER_SPEND = Object.freeze({ 1: 0, 2: 2, 3: 5, CAPSTONE: 9, PRESTIGE: 0 });

function rankPrice(node, rank) {
  if (node.branch !== 'KINETIC') return node.costPerRank;
  if (node.tier === 'PRESTIGE') return 10 + rank * 3;
  return node.tier === 'CAPSTONE' ? 15 : RANK_COSTS[rank];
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
    const reason = shortfall ? 'Spend ' + shortfall + ' more ' + (shortfall === 1 ? 'point' : 'points') + ' in lower tiers'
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
    const rank = ranks[node.id] ?? (previous && !Object.hasOwn(LEGACY_SKILLS, node.id) ? 0 : undefined);
    return Number.isSafeInteger(rank) && rank >= 0 && rank <= node.maxRank;
  }) && [undefined, 0, 1].includes(ranks.perpetual_motion);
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

function computeSkillModifiers(ranks) {
  const totals = Object.create(null);
  for (const node of SKILL_NODES) {
    const rank = ranks[node.id] || 0;
    const value = node.tier === 'PRESTIGE' ? node.increment * 10 * Math.log1p(rank / 10) : node.increment * rank;
    totals[node.effect] = (totals[node.effect] || 0) + value;
  }
  const n = id => totals[id] || 0;
  const cap = (id, max = 1) => Math.min(max, n(id));
  const gravity = ranks.gravity_well || 0;
  const ricochet = ranks.ricochet_amplifier || 0;
  const tunneling = ranks.quantum_tunneling || 0;
  const capacitor = ranks.capacitor_efficiency || 0;
  const juggernaut = n('juggernaut'), annihilator = n('annihilator'), apocalypse = n('apocalypse');
  const laser = n('laser'), architect = n('architect'), collapse = n('collapse');
  return Object.freeze({
    kinetic: Object.freeze(Object.fromEntries(KINETIC_NODES.map(node => [node.id, ranks[node.id] || 0]))),
    speed: 450 * (1 + .08 * n('velocity_coil') + .02 * n('infinite_momentum')),
    fireRate: 2 * (1 + .2 * n('overclocked_trigger') + cap('fire', 2)),
    lifespan: 12 + 3 * n('superball_alloy') + .25 * n('infinite_momentum'),
    damage: 1 + cap('damage', 2.5) + .35 * architect,
    pulseDamage: 1 + cap('pulseDamage', 2),
    tachyonSpeed: 3.2 * (1 + cap('tachyonSpeed', .85)),
    tachyonHP: .5 + n('tachyonHP'),
    tachyonDamage: 1 + cap('tachyonDamage', 1) + .65 * annihilator,
    tachyonLife: cap('tachyonLife', 15),
    phaseLife: cap('phaseLife', 15),
    phaseDamage: 1 + cap('phaseDamage', 2) + .55 * laser,
    phaseSide: cap('phaseSide', 5) + (tunneling === 3 ? 5 : 0),
    phaseDrain: .35 * (1 - .25 * tunneling) * (1 - cap('phaseDrain', .75)),
    novaDamage: 1 + cap('novaDamage', 2) + .35 * apocalypse,
    novaSplash: 1 + cap('novaSplash', 2) + .35 * apocalypse,
    novaRadius: Math.min(1, Math.floor(n('novaRadius') + apocalypse)),
    novaCost: Math.max(3, 12 - capacitor - Math.floor(n('novaDiscount'))),
    phaseCost: Math.max(5, 22 - 2 * capacitor - Math.floor(n('phaseDiscount'))),
    homingThreshold: [.98, .95, .90][gravity], homingBlend: [.2, .3, .4][gravity],
    sonarRadius: [0, 5, 9, 14][ranks.seismic_sonar || 0] + cap('sonar', 28),
    ricochetInterval: ricochet ? 11 - ricochet : 0,
    battery: n('deep_void_battery'), volatileRank: n('volatile_core'), twinRank: n('twin_barrel_cursor'),
    perpetual: !!ranks.perpetual_motion, jackpot: !!n('golden_jackpot'), bulletHell: !!n('bullet_hell_void'),
    reaction: !!(n('singularity_reaction') || laser), phasePrism: !!n('phasePrism'),
    siphon: Math.min(.6, .05 * n('kinetic_siphon') + n('siphon')),
    capBonus: 1 + cap('overflow', 5) + architect,
    armorDamage: 1 + cap('armorDamage', 2), vaultDamage: 1 + cap('vaultDamage', 2),
    chargeYield: Math.min(2, n('chargeYield')), goldYield: cap('goldYield', .95),
    mineDamage: 1 + cap('mineDamage', 2), miniLife: 4 + cap('miniLife', 8), miniSpeed: 1.25 + cap('miniSpeed', .5),
    wallCharge: cap('wallCharge', .95), wake: cap('wake', .7), heat: Math.min(.75, n('heat') + .3 * annihilator),
    pull: Math.min(.44, n('pull') + .14 * collapse), lightning: cap('lightning', .7),
    clusters: Math.min(.65, n('clusters') + .25 * apocalypse), seeder: Math.min(.55, n('seeder') + .2 * apocalypse),
    rail: Math.min(5, Math.floor(n('rail') + 2 * laser)), prismBonus: cap('prismBonus', 6),
    rift: Math.min(.65, n('rift') + .22 * collapse),
    drones: cap('drones', 1.8), meteors: Math.min(1.1, n('meteors') + .32 * collapse),
    fleet: Math.min(1.6, n('fleet') + .4 * architect), opening: Math.min(12, n('opening') + architect * 3),
  });
}

const getComputedStats = computeSkillModifiers;

const SPECIAL_EFFECTS = {
  velocity_coil:[r => Math.round(450 * (1 + .12 * r))+' px/s before other skills','Adds 12% of base ball speed per rank.'],
  superball_alloy:[r => (12+6*r)+' s before other skills','Adds six seconds to the base lifespan.'],
  ricochet_amplifier:[r => r?'Double damage after every '+(8-r)+' bounces':'No guaranteed charge','Bounces charge the next direct hit.'],
  perpetual_motion:[r => r?'Mini split and gold life restoration':'Inactive','Full-size balls split into two Mini Pulses at expiry. A direct gold hit restores two seconds.'],
  overclocked_trigger:[r => (2*(1+.2*r)).toFixed(1)+' shots/s before other skills','Adds 20% of base fire rate per rank.'],
  twin_barrel_cursor:[r => ['Single Pulse','2 Pulses at ±5°','3 Pulses at −7°, 0°, +7°'][r],'Adds an angled Pulse spread to each trigger.'],
  kinetic_siphon:[r => (r*5)+'% spawn chance before other skills','A cleared tile can release one free Pulse.'],
  bullet_hell_void:[r => r?'2× held fire and free Nova every 25th Pulse':'Inactive','Holding fire ramps up over three seconds. Convert every 25th Pulse trigger into a free Nova.'],
  capacitor_efficiency:[r => (12-r)+' Nova / '+(22-2*r)+' Phase charge','Reduces the cost of both charge-funded shots.'],
  volatile_core:[r => ['6 center / 4 neighbors','12 center / 4 neighbors','12 center / 4 extended cross','12 center / 8 inner / 4 outer'][r],'Strengthens Nova and widens the blast at higher ranks.'],
  quantum_tunneling:[r => (25*r)+'% less drain'+(r===3?' and 5 HP side corridor':''),'Reduces Phase lifespan drain and opens a side corridor at rank three.'],
  singularity_reaction:[r => r?'7×7 reaction active':'Inactive','Phase passing through a fresh Nova blast causes a 7×7 reaction.'],
  deep_void_battery:[r => '+'+r+' charge from armored tiles','Adds charge when you clear a tile with more than 20 starting HP.'],
  seismic_sonar:[r => [0,5,9,14][r]+'-tile base radius','Reveals nearby buried gold with a sonar pulse.'],
  gravity_well:[r => [98,95,90][r]+'% cleared threshold','Lets wall ricochets seek remaining tiles earlier.'],
  golden_jackpot:[r => r?'Up to 100 extra gold tiles and 7×7 strikes':'Inactive','Plants extra treasure once per world. Clearing gold unleashes a shockwave.'],
};
function skillStat(node, rank) {
  if (node.branch !== 'KINETIC') return SPECIAL_EFFECTS[node.id][0](rank);
  if (!rank) return 'Inactive';
  switch (node.id) {
    case 'velocity_coil': return '+' + 8 * rank + '% base speed';
    case 'superball_alloy': return (12 + 3 * rank) + ' s of base lifespan';
    case 'aero_core': return (15 * rank) + '% less damping';
    case 'ricochet_amplifier': return '2.5× every ' + (11 - rank) + ' bounces';
    case 'kinetic_battering_ram': return '+' + 15 * rank + '% damage above 15 HP';
    case 'momentum_conservation': return '+' + (.15 * rank).toFixed(2) + ' s per tile';
    case 'gyroscopic_spin': return 'Up to ' + 4 * rank + '° of steering';
    case 'twin_split_trajectory': return 2 * rank + '% clone chance';
    case 'shard_fission': return (rank + 1) + ' micro-shards';
    case 'shatter_impact': return Math.round(25 + 18.75 * (rank - 1)) + '% of overkill';
    case 'perpetual_engine': return '+' + rank + ' s on gold hits';
    case 'infinite_momentum': return '+' + 2 * rank + '% speed and +' + .25 * rank + ' s lifespan';
    default: return 'Rank ' + rank + ' · ' + node.description;
  }
}
function skillDescription(node) { return node.branch === 'KINETIC' ? node.description : SPECIAL_EFFECTS[node.id][1]; }
