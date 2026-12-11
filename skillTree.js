'use strict';

const SKILL_BRANCHES = [
  { id: 'KINETIC', color: '#38F6FF' },
  { id: 'BALLISTICS', color: '#E0FFFF' },
  { id: 'ARSENAL', color: '#FF47A3' },
  { id: 'EXCAVATION', color: '#FFD166' },
];

const SKILL_NODES = [
  ['velocity_coil', 'KINETIC', 1, 'Velocity Coil', 5, 1, [],
    'Drive a faster orbit. Ball speed increases by 12% of base speed per rank.', r => Math.round(450 * (1 + .12 * r)) + ' px/s'],
  ['superball_alloy', 'KINETIC', 2, 'Superball Alloy', 3, 1, ['velocity_coil'],
    'Temper the shell. Each rank adds six seconds to all balls.', r => (12 + 6 * r) + ' s lifespan'],
  ['ricochet_amplifier', 'KINETIC', 3, 'Ricochet Amplifier', 3, 2, ['superball_alloy'],
    'Bank energy from wall and tile bounces. The next direct impact after a charge deals double damage.', r => r ? 'Charge every ' + (8 - r) + ' bounces' : 'No impact charge'],
  ['perpetual_motion', 'KINETIC', 'CAPSTONE', 'Perpetual Motion', 1, 3, ['ricochet_amplifier'],
    'Direct gold hits restore two seconds. Expired full-sized balls split into two Mini Pulses with four seconds of life and 125% speed.', r => r ? 'Gold restoration and mini-orbs' : 'Dormant'],
  ['overclocked_trigger', 'BALLISTICS', 1, 'Overclocked Trigger', 5, 1, [],
    'Cycle the launcher faster. Each rank adds 20% of the base fire rate.', r => (2 * (1 + .2 * r)).toFixed(1) + ' shots/s'],
  ['twin_barrel_cursor', 'BALLISTICS', 2, 'Twin-Barrel Cursor', 2, 2, ['overclocked_trigger'],
    'Fan Pulse shots outward. Other shot types retain a single projectile.', r => ['One Pulse', 'Two Pulses at ±5°', 'Three Pulses at −7°, 0°, +7°'][r]],
  ['kinetic_siphon', 'BALLISTICS', 3, 'Kinetic Siphon', 3, 2, ['twin_barrel_cursor'],
    'A cleared tile can release a free Pulse orb in a random direction.', r => (r * 5) + '% spawn chance'],
  ['bullet_hell_void', 'BALLISTICS', 'CAPSTONE', 'Bullet Hell Void', 1, 3, ['kinetic_siphon'],
    'Hold fire for three seconds to reach double fire rate. Every 25th Pulse trigger fires a free Nova instead.', r => r ? 'Hold ramp and free Nova' : 'Dormant'],
  ['capacitor_efficiency', 'ARSENAL', 1, 'Capacitor Efficiency', 4, 1, [],
    'Conserve charge. Each rank cuts Nova cost by one and Phase cost by two.', r => (12 - r) + ' Nova / ' + (22 - 2 * r) + ' Phase'],
  ['volatile_core', 'ARSENAL', 2, 'Volatile Core', 3, 2, ['capacitor_efficiency'],
    'Widen and strengthen the Nova blast.', r => ['6 center / 4 splash', '12 center / 4 splash', '12 center / extended 4-damage cross', '5×5: 12 center / 8 inner / 4 outer'][r]],
  ['quantum_tunneling', 'ARSENAL', 2, 'Quantum Tunneling', 3, 2, ['capacitor_efficiency'],
    'Spend less Phase lifespan per tile. At rank three, Phase strips both sides of its travel lane.', r => (25 * r) + '% less drain' + (r === 3 ? ' + side corridor' : '')],
  ['singularity_reaction', 'ARSENAL', 'CAPSTONE', 'Singularity Reaction', 1, 3, ['volatile_core', 'quantum_tunneling'],
    'Phase crossing a fresh Nova blast strips two layers in a 7×7 square. Each Phase ball has a half-second cooldown.', r => r ? '7×7 reaction active' : 'Dormant'],
  ['deep_void_battery', 'EXCAVATION', 1, 'Deep Void Battery', 4, 1, [],
    'Recover extra charge from armored tiles that began with more than 20 HP.', r => r ? '+' + r + ' charge per armored tile' : 'Standard charge'],
  ['seismic_sonar', 'EXCAVATION', 2, 'Seismic Sonar', 3, 1, ['deep_void_battery'],
    'Sweep for hidden treasure. Gold tiles near your launch point pulse every 1.2 seconds.', r => [0, 5, 9, 14][r] + '-tile detection radius'],
  ['gravity_well', 'EXCAVATION', 3, 'Gravity Well', 2, 2, ['seismic_sonar'],
    'Wall bounces begin steering toward remaining tiles sooner and with more force.', r => [98, 95, 90][r] + '% cleared · ' + [20, 30, 40][r] + '% steering'],
  ['golden_jackpot', 'EXCAVATION', 'CAPSTONE', 'Golden Jackpot', 1, 3, ['gravity_well'],
    'Hide up to 100 more treasures once per world. Each gold tile cleared while active strips two layers across a 7×7 square.', r => r ? 'Extra gold and 7×7 shockwaves' : 'Dormant'],
].map(([id, branch, tier, name, maxRank, costPerRank, prerequisites, description, stat]) =>
  ({ id, branch, tier, name, maxRank, costPerRank, prerequisites, description, stat }));

const SKILLS_BY_ID = Object.fromEntries(SKILL_NODES.map(node => [node.id, node]));
const emptyRanks = () => Object.fromEntries(SKILL_NODES.map(node => [node.id, 0]));

function getComputedStats(rank) {
  return {
    speed: 450 * (1 + .12 * rank.velocity_coil),
    fireRate: 2 * (1 + .2 * rank.overclocked_trigger),
    lifespan: 12 + 6 * rank.superball_alloy,
    novaCost: 12 - rank.capacitor_efficiency,
    phaseCost: 22 - 2 * rank.capacitor_efficiency,
    homingThreshold: [.98, .95, .90][rank.gravity_well],
    homingBlend: [.2, .3, .4][rank.gravity_well],
    sonarRadius: [0, 5, 9, 14][rank.seismic_sonar],
    ricochetInterval: rank.ricochet_amplifier ? 8 - rank.ricochet_amplifier : 0,
    phaseDrain: .35 * (1 - .25 * rank.quantum_tunneling),
  };
}

function skillCost(id, ranks, points) {
  const node = Object.hasOwn(SKILLS_BY_ID, id) && SKILLS_BY_ID[id];
  if (!node) return { available: false, reason: 'Unknown skill' };
  if (ranks[id] === node.maxRank) return { available: false, reason: 'Max rank' };
  const missing = node.prerequisites.filter(required => !ranks[required]);
  if (missing.length) return { available: false, reason: 'Requires ' + missing.map(id => SKILLS_BY_ID[id].name).join(' and ') };
  if (points < node.costPerRank) return { available: false, reason: 'Not enough upgrade points' };
  return { available: true, reason: 'Allocate rank' };
}

function validRanks(ranks) {
  return ranks && SKILL_NODES.every(node => Number.isInteger(ranks[node.id]) &&
    ranks[node.id] >= 0 && ranks[node.id] <= node.maxRank &&
    (!ranks[node.id] || node.prerequisites.every(id => ranks[id] > 0)));
}
