'use strict';

const RANK_COSTS = Object.freeze([1, 1, 2, 2, 3, 4, 5, 6, 8, 10]);
const LEGACY_SKILLS = Object.freeze({
  velocity_coil: [5, 1], superball_alloy: [3, 1], ricochet_amplifier: [3, 2], perpetual_motion: [1, 3],
  overclocked_trigger: [5, 1], twin_barrel_cursor: [2, 2], kinetic_siphon: [3, 2], bullet_hell_void: [1, 3],
  capacitor_efficiency: [4, 1], volatile_core: [3, 2], quantum_tunneling: [3, 2], singularity_reaction: [1, 3],
  deep_void_battery: [4, 1], seismic_sonar: [3, 1], gravity_well: [2, 2], golden_jackpot: [1, 3],
});

// id | name | max rank | modifier | amount per rank
const CONSTELLATIONS = [
  ['KINETIC', 'Kinetic', '#38F6FF', `velocity_coil|Velocity Coil|5|velocity_coil|1
superball_alloy|Superball Alloy|3|superball_alloy|1
wall_capacitor|Wall Capacitor|5|wallCharge|.12
elastic_spin|Elastic Spin|5|speed|.018
pulse_hardening|Pulse Hardening|5|pulseDamage|.1
polished_shell|Polished Shell|5|life|.5
ricochet_amplifier|Ricochet Amplifier|3|ricochet_amplifier|1
slipstream_wake|Slipstream Wake|5|wake|.07
rebound_timing|Rebound Timing|5|speed|.024
dense_core|Dense Core|5|armorDamage|.045
afterglow|Afterglow|5|life|.8
mini_temper|Mini Temper|5|miniLife|.18
impact_forging|Impact Forging|5|pulseDamage|.14
perpetual_motion|Perpetual Motion|1|perpetual_motion|1
vector_lock|Vector Lock|5|wallCharge|.18
kinetic_flood|Kinetic Flood|5|wake|.09
momentum_anchor|Momentum Anchor|5|armorDamage|.055
mini_thrusters|Mini Thrusters|5|miniSpeed|.06
juggernaut_overdrive|Juggernaut Overdrive|1|juggernaut|1
infinite_momentum|Infinite Momentum|0|speed|.025`],
  ['TACHYON', 'Tachyon', '#7DF9FF', `particle_accelerator|Particle Accelerator|8|tachyonSpeed|.025
micro_abrasion|Micro-Abrasion|8|tachyonHP|.1
flicker_coat|Flicker Coat|5|tachyonLife|.35
skip_trace|Skip Trace|5|tachyonSpeed|.02
beam_axle|Beam Axle|5|tachyonLife|.45
spectrum_boost|Spectrum Boost|5|tachyonDamage|.05
friction_heat|Friction Heat|5|heat|.08
pocket_trapper|Pocket Trapper|5|pull|.025
quantum_blur|Quantum Blur|5|tachyonSpeed|.035
razor_particles|Razor Particles|5|tachyonDamage|.06
chromatic_lifetime|Chromatic Lifetime|5|tachyonLife|.55
hyperstep|Hyperstep|5|heat|.07
heat_reservoir|Heat Reservoir|5|heat|.12
photon_reflex|Photon Reflex|5|pull|.035
counterphase_shell|Counterphase Shell|5|armorDamage|.05
speed_memory|Speed Memory|5|tachyonSpeed|.05
overrun_charge|Overrun Charge|5|wallCharge|.15
tachyon_confinement|Tachyon Confinement|5|tachyonLife|.65
light_speed_annihilator|Light-Speed Annihilator|1|annihilator|1
infinite_velocity|Infinite Velocity|0|tachyonSpeed|.04`],
  ['BALLISTICS', 'Ballistics', '#E0FFFF', `overclocked_trigger|Overclocked Trigger|5|overclocked_trigger|1
twin_barrel_cursor|Twin-Barrel Cursor|2|twin_barrel_cursor|1
trigger_return|Trigger Return|5|fire|.035
pulse_payload|Pulse Payload|5|pulseDamage|.12
echo_chamber|Echo Chamber|5|siphon|.012
steady_mount|Steady Mount|5|fire|.045
kinetic_siphon|Kinetic Siphon|3|kinetic_siphon|1
void_drones|Void Drones|5|drones|.055
chain_lightning|Chain Lightning|5|lightning|.07
scatter_relays|Scatter Relays|5|miniLife|.3
split_current|Split Current|5|siphon|.016
burst_cycler|Burst Cycler|5|fire|.055
swarm_link|Swarm Link|5|drones|.085
electric_fork|Electric Fork|5|lightning|.095
pulse_coordinator|Pulse Coordinator|5|pulseDamage|.17
hammer_trigger|Hammer Trigger|5|fire|.065
ghost_reserve|Ghost Reserve|5|siphon|.022
fleet_telemetry|Fleet Telemetry|5|drones|.11
bullet_hell_void|Bullet Hell Void|1|bullet_hell_void|1
infinite_swarm|Infinite Swarm|0|drones|.07`],
  ['SINGULARITY', 'Singularity', '#B388FF', `event_horizon|Black Hole Event Horizon|5|pull|.046
magnetic_ricochet|Magnetic Ricochet|5|pull|.032
gravity_ink|Gravity Ink|5|pull|.02
orbital_damping|Orbital Damping|5|life|.7
mass_coupon|Mass Coupon|5|armorDamage|.06
bending_ray|Bending Ray|5|phaseDamage|.045
void_rifts|Void Rifts|5|rift|.065
time_dilation|Time Dilation Mastery|5|life|1.15
meteor_storm|Meteor Storm|5|meteors|.05
lensing_gradient|Lensing Gradient|5|pull|.036
event_tail|Event Tail|5|rift|.074
mass_driver|Mass Driver|5|novaDamage|.055
red_shift|Red Shift|5|meteors|.085
tidal_surge|Tidal Surge|5|pull|.05
abyssal_echo|Abyssal Echo|5|rift|.1
temporal_anchor|Temporal Anchor|5|life|1.45
gravity_forge|Gravity Forge|5|armorDamage|.08
impact_meteor|Impact Meteor|5|meteors|.105
supermassive_collapse|Supermassive Collapse|1|collapse|1
infinite_gravity|Infinite Gravity|0|pull|.036`],
  ['ARSENAL', 'Arsenal', '#FF47A3', `capacitor_efficiency|Capacitor Efficiency|4|capacitor_efficiency|1
nova_economy|Nova Economy|5|novaDiscount|.33
hot_primer|Hot Primer|5|novaDamage|.055
blast_sleeve|Blast Sleeve|5|novaSplash|.055
thermal_lining|Thermal Lining|5|armorDamage|.042
volatile_signal|Volatile Signal|5|mineDamage|.065
volatile_core|Volatile Core|3|volatile_core|1
chain_detonation|Chain Detonation|5|mineDamage|.1
cluster_submunitions|Cluster Sub-Munitions|5|clusters|.05
nova_expansion|Nova Expansion|5|novaRadius|.25
pressure_shell|Pressure Shell|5|novaDamage|.075
payload_shaping|Payload Shaping|5|novaSplash|.075
volatile_mine_seeder|Volatile Mine Seeder|5|seeder|.07
detonation_fork|Detonation Fork|5|clusters|.07
concussion_line|Concussion Line|5|novaSplash|.1
armor_shredder|Armor Shredder|5|armorDamage|.07
second_fuse|Second Fuse|5|seeder|.093
shockwave_lens|Shockwave Lens|5|mineDamage|.13
apocalypse_cascade|Apocalypse Cascade|1|apocalypse|1
infinite_ordnance|Infinite Ordnance|0|novaDamage|.07`],
  ['PHASE', 'Phase & Beam', '#2EE59D', `phase_economy|Phase Economy|5|phaseDiscount|.5
ion_focus|Ion Focus|5|phaseDamage|.06
ghost_sheath|Ghost Sheath|5|phaseDrain|.03
transparent_core|Transparent Core|5|phaseLife|.45
emerald_spill|Emerald Spill|5|phaseSide|.22
refraction_sync|Refraction Sync|5|prismBonus|.1
quantum_tunneling|Quantum Tunneling|3|quantum_tunneling|1
orbital_beam_railgun|Orbital Beam Railgun|5|rail|.2
prism_harmonic|Prism Harmonic|5|prismBonus|.22
quantum_duplication|Quantum Duplication|1|phasePrism|1
slender_ion|Slender Ion|5|phaseDrain|.045
spectral_corridor|Spectral Corridor|5|phaseSide|.25
singularity_reaction|Singularity Reaction|1|singularity_reaction|1
parallel_beam|Parallel Beam|5|rail|.23
phase_discharge|Phase Discharge|5|phaseDamage|.08
ion_membrane|Ion Membrane|5|phaseLife|.65
glancing_refraction|Glancing Refraction|5|prismBonus|.3
wave_guide|Wave Guide|5|phaseDrain|.06
singularity_laser|Singularity Laser|1|laser|1
infinite_wavelength|Infinite Wavelength|0|phaseDamage|.065`],
  ['EXCAVATION', 'Excavation', '#FFD166', `deep_void_battery|Deep Void Battery|4|deep_void_battery|1
seismic_sonar|Seismic Sonar|3|seismic_sonar|1
prospectors_greed|Prospector's Greed|5|goldYield|.045
extraction_meter|Extraction Meter|5|chargeYield|.07
armor_index|Armor Index|5|armorDamage|.065
sonar_focus|Sonar Focus|5|sonar|.9
gravity_well|Gravity Well|2|gravity_well|1
vault_cracker|Vault Cracker|5|vaultDamage|.13
early_extraction|Early Extraction|5|chargeYield|.10
vein_reader|Vein Reader|5|sonar|1.2
ore_yield|Ore Yield|5|chargeYield|.12
gate_breaker|Gate Breaker|5|vaultDamage|.17
golden_fever|Golden Fever|5|goldYield|.065
core_scout|Core Scout|5|sonar|1.55
crushed_ore|Crushed Ore|5|armorDamage|.075
deep_survey|Deep Survey|5|chargeYield|.14
vein_saver|Vein Saver|5|vaultDamage|.21
fortune_coil|Fortune Coil|5|goldYield|.075
golden_jackpot|Golden Jackpot|1|golden_jackpot|1
infinite_fortune|Infinite Fortune|0|goldYield|.04`],
  ['ARCHITECT', 'Architect', '#FF9E44', `opening_salvo|Opening Salvo|5|opening|1
global_damage_matrix|Global Damage Matrix|5|damage|.035
core_compression|Core Compression|5|armorDamage|.065
load_balancer|Load Balancer|5|overflow|.22
pulse_injector|Pulse Injector|5|pulseDamage|.12
cold_start|Cold Start|5|opening|1
auto_excavator_fleet|Auto-Excavator Fleet|5|fleet|.055
smart_cap_optimizer|Smart Cap Optimizer|5|overflow|.26
frame_alloy|Frame Alloy|5|armorDamage|.07
network_discharge|Network Discharge|5|damage|.045
excavation_logic|Excavation Logic|5|chargeYield|.10
activation_coil|Activation Coil|5|opening|1
automatic_array|Automatic Array|5|fleet|.085
efficiency_loop|Efficiency Loop|5|overflow|.3
damage_bus|Damage Bus|5|damage|.055
structural_node|Structural Node|5|armorDamage|.085
repair_protocol|Repair Protocol|5|life|1.1
distributed_fleet|Distributed Fleet|5|fleet|.11
god_of_the_void|God of the Void|1|architect|1
infinite_architect|Infinite Architect|0|damage|.055`],
];

const SKILL_BRANCHES = CONSTELLATIONS.map(([id, name, color]) => ({ id, name, color }));
const roster = CONSTELLATIONS.map(([branch, , , rows], group) =>
  rows.split('\n').map((row, slot) => {
    const [id, name, limit, effect, increment] = row.split('|');
    return { id, name, branch, group, slot, effect, increment: Number(increment), maxRank: Number(limit) || Infinity,
      tier: slot === 18 ? 'CAPSTONE' : slot === 19 ? 'PRESTIGE' : 1 + Math.floor(slot / 6),
      prerequisites: [], bridge: null };
  }));
const legacyPrerequisites = {
  superball_alloy: ['velocity_coil'], ricochet_amplifier: ['superball_alloy'], perpetual_motion: ['ricochet_amplifier'],
  twin_barrel_cursor: ['overclocked_trigger'], kinetic_siphon: ['twin_barrel_cursor'],
  volatile_core: ['capacitor_efficiency'], quantum_tunneling: ['phase_economy'],
  singularity_reaction: ['volatile_core', 'quantum_tunneling'], seismic_sonar: ['deep_void_battery'], gravity_well: ['seismic_sonar'],
};
for (const branch of roster) {
  for (const node of branch) {
    const slot = node.slot;
    node.prerequisites = slot === 0 ? [] : slot < 6 ? [branch[0].id]
      : slot < 18 ? [branch[slot - 6].id]
      : slot === 18 ? [branch[12].id, branch[13].id] : [branch[18].id];
    if (legacyPrerequisites[node.id]) node.prerequisites = legacyPrerequisites[node.id];
  }
}
for (let group = 0; group < roster.length; group += 2) {
  const left = roster[group][12], right = roster[group + 1][12];
  left.bridge = right.id;
  right.bridge = left.id;
}
const SKILL_NODES = roster.flat();
const SKILLS_BY_ID = Object.fromEntries(SKILL_NODES.map(node => [node.id, node]));
const emptyRanks = () => Object.fromEntries(SKILL_NODES.map(node => [node.id, 0]));

function skillPrice(node, rank) {
  if (node.tier === 'PRESTIGE') return 10 + rank * 3;
  return node.tier === 'CAPSTONE' ? 15 : RANK_COSTS[rank];
}

function skillCost(id, ranks, points) {
  const node = Object.hasOwn(SKILLS_BY_ID, id) && SKILLS_BY_ID[id];
  if (!node) return { available: false, reason: 'Unknown skill' };
  const rank = ranks[id] || 0;
  const cost = skillPrice(node, rank);
  if (rank >= node.maxRank) return { available: false, reason: 'Max rank', cost: 0 };
  const missing = node.prerequisites.filter(key => !ranks[key]);
  if (!rank && missing.length && !(node.bridge && ranks[node.bridge])) {
    return { available: false, reason: 'Requires ' + missing.map(key => SKILLS_BY_ID[key].name).join(' and '), cost };
  }
  return { available: points >= cost, reason: points >= cost ? 'Available' : 'Not enough upgrade points', cost };
}

function affordableRanks(node, rank, points, bulk) {
  if (!bulk) return { count: 1, spent: skillPrice(node, rank) };
  if (node.tier === 'PRESTIGE') {
    let low = 0, high = Math.min(Math.floor(points / 10), Number.MAX_SAFE_INTEGER - rank);
    const price = count => count * (10 + 3 * rank + 1.5 * (count - 1));
    while (low < high) {
      const mid = low + Math.ceil((high - low) / 2);
      if (price(mid) <= points) low = mid;
      else high = mid - 1;
    }
    return { count: low, spent: price(low) };
  }
  let count = 0, spent = 0;
  while (rank + count < node.maxRank) {
    const cost = skillPrice(node, rank + count);
    if (spent + cost > points) break;
    spent += cost;
    count++;
  }
  return { count, spent };
}

function validRanks(ranks, legacy = false) {
  if (!ranks || typeof ranks !== 'object' || Array.isArray(ranks)) return false;
  const nodes = legacy ? Object.entries(LEGACY_SKILLS).map(([id, [maxRank]]) => ({ id, maxRank })) : SKILL_NODES;
  return nodes.every(node => Number.isSafeInteger(ranks[node.id]) &&
    ranks[node.id] >= 0 && ranks[node.id] <= node.maxRank);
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
    speed: 450 * (1 + .12 * n('velocity_coil') + cap('speed', 1.3)),
    fireRate: 2 * (1 + .2 * n('overclocked_trigger') + cap('fire', 2)),
    lifespan: 12 + 6 * n('superball_alloy') + cap('life', 40),
    damage: 1 + cap('damage', 2.5) + .35 * architect,
    pulseDamage: 1 + cap('pulseDamage', 2) + .5 * juggernaut,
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
    ricochetInterval: ricochet ? Math.max(2, 8 - ricochet - juggernaut) : 0,
    battery: n('deep_void_battery'), volatileRank: n('volatile_core'), twinRank: n('twin_barrel_cursor'),
    perpetual: !!n('perpetual_motion'), jackpot: !!n('golden_jackpot'), bulletHell: !!n('bullet_hell_void'),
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

const EFFECT_LABELS = {
  speed:'ball speed multiplier', fire:'shots-per-second multiplier', life:'ball lifespan (seconds)',
  damage:'all direct damage multiplier', pulseDamage:'Pulse direct damage multiplier', armorDamage:'armored tile damage multiplier',
  vaultDamage:'vault wall damage multiplier', tachyonDamage:'Tachyon damage multiplier', tachyonHP:'Tachyon base damage (HP)',
  tachyonSpeed:'Tachyon speed multiplier', tachyonLife:'Tachyon lifespan (seconds)', phaseLife:'Phase lifespan (seconds)',
  phaseDamage:'Phase damage multiplier', phaseSide:'Phase side-lane damage (HP)', phaseDrain:'Phase drain reduction',
  novaDamage:'Nova direct damage multiplier', novaSplash:'Nova splash damage multiplier', novaRadius:'Nova blast radius (rounded tiles)',
  novaDiscount:'Nova charge discount (rounded)', phaseDiscount:'Phase charge discount (rounded)',
  chargeYield:'bonus charge per cleared pixel (whole units plus chance)', goldYield:'chance of one extra treasure point',
  wallCharge:'chance a wall bounce charges the next hit', wake:'chance to damage a nearby tile on a Pulse impact',
  heat:'chance to scorch nearby tiles on a Tachyon impact', pull:'steering blend toward nearby solid tiles',
  lightning:'chance for a Pulse impact to arc to one nearby tile', clusters:'chance a Nova impact releases two Mini Pulses',
  seeder:'chance a Nova impact triggers a delayed mine blast', rail:'extra tiles pierced ahead (rounded)',
  prismBonus:'lifespan gained on prism refraction (seconds)', rift:'chance Phase or Tachyon opens a damaging rift',
  drones:'automatic Pulse launches per second', meteors:'automatic Nova launches per second', fleet:'automatic Tachyon launches per second',
  opening:'additional automatic Pulse balls on the first shot', overflow:'additional damage granted when auto spawns are capped',
  miniLife:'Mini Pulse lifespan (seconds)', miniSpeed:'Mini Pulse speed multiplier', siphon:'chance of a free Pulse on a tile clear',
  mineDamage:'volatile mine damage multiplier', sonar:'sonar range (tiles)',
};
const SPECIAL_EFFECTS = {
  velocity_coil:[r => Math.round(450 * (1 + .12 * r))+' px/s before other skills','Adds 12% of base ball speed per rank.'],
  superball_alloy:[r => (12+6*r)+' s before other skills','Adds six seconds to the base lifespan.'],
  ricochet_amplifier:[r => r?'Double damage after every '+(8-r)+' bounces':'No guaranteed charge','Bounces charge the next direct hit. Juggernaut reduces the interval further.'],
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
  phasePrism:[r => r?'Phase can split at a prism once':'Inactive','Reflect a Phase twin through an exposed prism.'],
  juggernaut:[r => r?'+50% Pulse damage and one fewer bounce per charge':'Inactive','A heavier Pulse and faster Ricochet Amplifier charging.'],
  annihilator:[r => r?'+65% Tachyon damage and +30% heat chance':'Inactive','Accelerates excavation through direct impacts and wider heat damage.'],
  collapse:[r => r?'+0.14 pull, +22% rift chance, +0.32 meteors/s':'Inactive','Pulls projectiles toward nearby terrain and intensifies rifts and meteor fire.'],
  apocalypse:[r => r?'+35% Nova damage, +1 radius, more clusters and seeds':'Inactive','Expands Nova and makes splash damage spawn projectiles and mine blasts more often.'],
  laser:[r => r?'+55% Phase damage, +2 beam tiles, reaction enabled':'Inactive','A longer orbital rail beam and automatic Singularity Reaction.'],
  architect:[r => r?'+35% global damage, +3 opening shots, +0.4 fleet/s, +1 overflow HP':'Inactive','Amplifies the opening salvo, automatic launchers, and damage.'],
};
function skillStat(node, rank) {
  const special = SPECIAL_EFFECTS[node.effect];
  if (special) return special[0](rank);
  const value = node.tier === 'PRESTIGE' ? node.increment * 10 * Math.log1p(rank / 10) : node.increment * rank;
  const percent = /chance|multiplier|reduction|blend/.test(EFFECT_LABELS[node.effect]);
  return '+' + (percent ? (value * 100).toFixed(2) + '%' : value.toFixed(2)) + ' · ' + EFFECT_LABELS[node.effect];
}

function skillDescription(node) {
  if (SPECIAL_EFFECTS[node.effect]) return SPECIAL_EFFECTS[node.effect][1];
  return 'Improves ' + EFFECT_LABELS[node.effect] + '. ' + (node.tier === 'PRESTIGE'
    ? 'Ranks are unlimited. Each additional rank has a smaller effect, and the result respects the simulation limits.'
    : 'The inspector shows this skill’s contribution before other effects and safety limits.');
}
