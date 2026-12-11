'use strict';

function mountSkillMenu(world, audio, cancelInput) {
  const dialog = document.querySelector('#skill-dialog');
  const branches = document.querySelector('#skill-branches');
  const trigger = document.querySelector('#open-skills');
  const allocate = document.querySelector('#skill-allocate');
  const refund = document.querySelector('#respec');
  const close = document.querySelector('#close-skills');
  const buttons = new Map();
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const diagrams = [];
  let selected = SKILL_NODES[0].id;

  function select(id) {
    selected = id;
    const node = SKILLS_BY_ID[id];
    const rank = world.ranks[id];
    const { available, reason } = skillCost(id, world.ranks, world.points);
    document.querySelector('#skill-inspector-name').textContent = node.name;
    document.querySelector('#skill-description').textContent = node.description;
    const next = rank === node.maxRank ? 'Max rank' : node.stat(rank + 1);
    document.querySelector('#skill-stats').textContent = 'Current: ' + node.stat(rank) + ' · Next: ' + next;
    document.querySelector('#skill-requirements').textContent = node.costPerRank +
      (node.costPerRank === 1 ? ' point' : ' points') + ' per rank · ' + reason;
    allocate.disabled = !available;
    for (const [key, button] of buttons) button.setAttribute('aria-current', String(key === selected));
  }

  function update() {
    document.querySelector('#skill-points').textContent = world.points.toLocaleString();
    refund.disabled = !Object.values(world.ranks).some(Boolean);
    for (const node of SKILL_NODES) {
      const button = buttons.get(node.id);
      const rank = world.ranks[node.id];
      const { available } = skillCost(node.id, world.ranks, world.points);
      const locked = node.prerequisites.some(id => !world.ranks[id]);
      const maxed = rank === node.maxRank;
      button.classList.toggle('locked', locked);
      button.classList.toggle('available', available);
      button.classList.toggle('maxed', maxed);
      button.setAttribute('aria-disabled', String(!available));
      button.querySelector('small').textContent = (locked ? '🔒 ' : '') +
        (maxed ? 'MAX' : rank + '/' + node.maxRank + ' · ' + node.costPerRank + ' pt');
    }
    select(selected);
  }

  function purchase(id) {
    audio.unlock();
    world.buy(id);
    selected = id;
    update();
  }

  for (const branch of SKILL_BRANCHES) {
    const panel = document.createElement('section');
    panel.className = 'skill-branch';
    panel.style.setProperty('--branch', branch.color);
    const heading = document.createElement('h3');
    heading.textContent = branch.id;
    const svg = document.createElementNS(svgNamespace, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('skill-lines');
    panel.append(heading, svg);
    diagrams.push({ panel, svg });
    for (const node of SKILL_NODES.filter(node => node.branch === branch.id)) {
      const button = document.createElement('button');
      button.className = 'skill-node';
      button.dataset.skill = node.id;
      if (branch.id === 'ARSENAL' && node.tier === 2) button.classList.add('half');
      const name = document.createElement('span');
      name.textContent = node.name;
      button.append(name, document.createElement('small'));
      button.addEventListener('pointerenter', () => select(node.id));
      button.addEventListener('focus', () => select(node.id));
      button.addEventListener('click', () => purchase(node.id));
      buttons.set(node.id, button);
      panel.append(button);
    }
    branches.append(panel);
  }

  function drawConnections() {
    if (!dialog.open) return;
    for (const { panel, svg } of diagrams) {
      const bounds = panel.getBoundingClientRect();
      svg.replaceChildren();
      for (const button of panel.querySelectorAll('[data-skill]')) {
        const end = button.getBoundingClientRect();
        const x2 = end.left + end.width / 2 - bounds.left;
        const y2 = end.top - bounds.top;
        for (const id of SKILLS_BY_ID[button.dataset.skill].prerequisites) {
          const start = buttons.get(id).getBoundingClientRect();
          const x1 = start.left + start.width / 2 - bounds.left;
          const y1 = start.bottom - bounds.top;
          const middle = (y1 + y2) / 2;
          const path = document.createElementNS(svgNamespace, 'path');
          path.setAttribute('d', `M ${x1} ${y1} V ${middle} H ${x2} V ${y2}`);
          path.setAttribute('fill', 'none');
          path.setAttribute('stroke', 'var(--branch)');
          path.setAttribute('opacity', '.56');
          svg.append(path);
        }
      }
    }
  }

  function toggle() {
    if (dialog.open) {
      dialog.close();
      return;
    }
    cancelInput();
    update();
    dialog.showModal();
    drawConnections();
  }

  trigger.addEventListener('click', toggle);
  close.addEventListener('click', toggle);
  allocate.addEventListener('click', () => purchase(selected));
  refund.addEventListener('click', () => {
    audio.unlock();
    world.respec();
    update();
  });
  dialog.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const controls = [...dialog.querySelectorAll('button:not(:disabled)')];
    const index = controls.indexOf(document.activeElement);
    const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    controls[(index + controls.length + step) % controls.length]?.focus();
  });
  new ResizeObserver(drawConnections).observe(branches);
  return { toggle, get open() { return dialog.open; } };
}
