'use strict';

function mountSkillMenu(world, audio, cancelInput) {
  const dialog = document.querySelector('#skill-dialog');
  const trigger = document.querySelector('#open-skills');
  const canvas = document.querySelector('#skill-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const byId = id => document.getElementById(id);
  const search = byId('skill-search');
  const filter = byId('skill-affordable');
  const allocate = byId('skill-allocate');
  const bulk = byId('skill-allocate-max');
  const refund = byId('respec');
  const status = byId('skill-purchase-status');
  const tabs = byId('skill-jumps');
  const picker = byId('skill-picker');
  const locations = new Map();
  const states = new Map();
  const pointers = new Map();
  const branches = new Map(SKILL_BRANCHES.map(branch => [branch.id, branch]));
  const colors = new Map(SKILL_BRANCHES.map(branch => [branch.id, branch.color]));
  const target = { x: 0, y: 0, zoom: .4 };
  const camera = { ...target };
  let width = 0, height = 0, pixelRatio = 1;
  let selected = SKILL_NODES[0];
  let matches = [];
  let frame = 0;
  let drag = null;
  let pinch = null;

  const angles = SKILL_BRANCHES.map(branch => branch.id);
  const angleFor = id => (angles.includes(id) ? angles.indexOf(id) : SKILL_BRANCHES.findIndex(branch => branch.id === id)) * Math.PI / 2 - Math.PI * .75;
  const overview = () => .4;
  const mapScale = () => camera.zoom * Math.min(1.55, Math.min(width, height) / 600);

  for (const node of SKILL_NODES) {
    const kinetic = node.branch === 'KINETIC';
    const row = typeof node.tier === 'number' ? node.tier - 1 : 0;
    const sectorSlot = kinetic && node.slot < 18 ? KINETIC_NODES.filter(skill => skill.tier === node.tier).indexOf(node) : 0;
    const isArsenalFork = node.branch === 'ARSENAL' && (node.slot === 1 || node.slot === 2);
    const radius = kinetic ? (node.slot === 18 ? 530 : node.slot === 19 ? 600 :
      [160, 282, 408][row] + (sectorSlot % 2) * 24)
      : isArsenalFork ? 350 : [165, 300, 433, 556][node.slot];
    const spread = kinetic && node.slot < 18 ? (sectorSlot - 2.5) * (.11 + row * .025)
      : isArsenalFork ? (node.slot === 1 ? -.23 : .23) : 0;
    const theta = angleFor(node.branch) + spread;
    locations.set(node.id, { x: Math.cos(theta) * radius, y: Math.sin(theta) * radius });
  }

  function drawChart() {
    const glow = ctx.createRadialGradient(0, 0, 36, 0, 0, 820);
    glow.addColorStop(0, '#0e2531');
    glow.addColorStop(.74, '#061018');
    glow.addColorStop(1, '#000000');
    ctx.fillStyle = glow;
    ctx.fillRect(-820, -820, 1640, 1640);
    ctx.strokeStyle = '#25414f';
    ctx.lineWidth = 1.5;
    for (const radius of [115, 172, 272, 378, 504, 645, 689, 728, 815]) {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    for (let tick = 0; tick < 180; tick++) {
      const angle = tick * Math.PI / 90;
      const inner = tick % 5 ? 690 : 680;
      const outer = tick % 5 ? 700 : 728;
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
      if (tick % 15 === 0) {
        ctx.moveTo(Math.cos(angle) * 100, Math.sin(angle) * 100);
        ctx.lineTo(Math.cos(angle) * 645, Math.sin(angle) * 645);
      }
    }
    ctx.stroke();
    ctx.font = '700 19px "Space Grotesk", Inter, sans-serif';
    ctx.textAlign = 'center';
    for (const branch of SKILL_BRANCHES) {
      const angle = angleFor(branch.id);
      ctx.fillStyle = branch.color;
      ctx.fillText(branch.name.toUpperCase(), Math.cos(angle) * 625, Math.sin(angle) * 625 + 6);
    }
  }

  function drawCore() {
    ctx.save();
    ctx.strokeStyle = '#FFD166';
    ctx.shadowColor = '#FFD166';
    ctx.shadowBlur = 16;
    ctx.lineWidth = 3;
    for (const radius of [51, 66, 82]) {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, 2 * Math.PI);
      ctx.stroke();
    }
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8 - Math.PI / 2;
      const r = i % 2 ? 60 : 93;
      ctx.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff0c6';
    ctx.font = '700 23px "Space Grotesk", Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('VOID', 0, -4);
    ctx.fillText('CORE', 0, 22);
    ctx.restore();
  }

  function requestDraw() {
    if (!frame && dialog.open) frame = requestAnimationFrame(draw);
  }

  function clampZoom(zoom) { return Math.max(.4, Math.min(1.5, zoom)); }

  function moveTo(x, y, zoom = target.zoom) {
    target.x = Math.max(-850, Math.min(850, x));
    target.y = Math.max(-850, Math.min(850, y));
    target.zoom = clampZoom(zoom);
    requestDraw();
  }

  function zoomAt(x, y, factor) {
    const zoom = clampZoom(target.zoom * factor);
    const fit = Math.min(1.55, Math.min(width, height) / 600);
    const ratio = (1 / target.zoom - 1 / zoom) / fit;
    moveTo(target.x + (x - width / 2) * ratio, target.y + (y - height / 2) * ratio, zoom);
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    width = bounds.width;
    height = bounds.height;
    pixelRatio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    requestDraw();
  }

  function select(node) {
    selected = node;
    picker.value = node.id;
    const branch = branches.get(node.branch);
    const rank = world.ranks[node.id];
    const info = states.get(node.id);
    const accent = byId('skill-badge');
    accent.textContent = branch.name + ' · ' + (typeof node.tier === 'number' ? 'Tier ' + node.tier : node.tier);
    accent.style.color = branch.color;
    byId('skill-inspector-name').textContent = node.name;
    byId('skill-rank').textContent = 'Rank ' + rank + ' / ' + (Number.isFinite(node.maxRank) ? node.maxRank : '∞');
    byId('skill-description').textContent = skillDescription(node);
    byId('skill-current').textContent = skillStat(node, rank);
    byId('skill-next').textContent = rank === node.maxRank ? 'Max rank' : skillStat(node, rank + 1);
    const cost = info.cost ? ' · ' + info.cost + (info.cost === 1 ? ' point' : ' points') : '';
    byId('skill-purchase-name').textContent = node.name;
    byId('skill-requirements').textContent = info.reason + (info.progress ? ' · ' + info.progress : '') + cost;
    allocate.textContent = info.cost ? 'Allocate · ' + info.cost + ' pt' : 'Allocate rank';
    allocate.setAttribute('aria-disabled', String(!info.available));
    bulk.setAttribute('aria-disabled', String(!info.available));
    const links = byId('skill-prerequisites');
    links.replaceChildren();
    for (const [id, bridge] of [...node.prerequisites.map(id => [id, false]), ...(node.bridge ? [[node.bridge, true]] : [])]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = (bridge ? 'Bridge · ' : '') + SKILLS_BY_ID[id].name;
      button.addEventListener('click', () => focusNode(SKILLS_BY_ID[id]));
      links.append(button);
    }
    requestDraw();
  }

  function focusNode(node) {
    if (!matches.includes(node)) {
      filter.checked = false;
      search.value = '';
      refresh();
    }
    select(node);
    const at = locations.get(node.id);
    moveTo(at.x, at.y, Math.max(target.zoom, .85));
  }

  function refresh() {
    const query = search.value.trim().toLowerCase();
    states.clear();
    for (const node of SKILL_NODES) {
      const info = skillCost(node.id, world.ranks, world.points);
      info.matches = (!query || node.name.toLowerCase().includes(query) ||
        branches.get(node.branch).name.toLowerCase().includes(query)) && (!filter.checked || info.available);
      states.set(node.id, info);
    }
    matches = SKILL_NODES.filter(node => states.get(node.id).matches);
    picker.replaceChildren();
    for (const node of matches) {
      const option = document.createElement('option');
      option.value = node.id;
      option.textContent = node.name;
      picker.append(option);
    }
    picker.disabled = !matches.length;
    byId('skill-results').textContent = matches.length + (matches.length === 1 ? ' skill' : ' skills');
    byId('skill-points').textContent = world.points.toLocaleString();
    refund.disabled = !world.skillSpent;
    if (matches.length && !matches.includes(selected)) selected = matches[0];
    select(selected);
  }

  function purchase(node, max = false) {
    const eligibility = skillCost(node.id, world.ranks, world.points);
    if (!eligibility.available) {
      const hint = world.points === 0 && eligibility.reason === 'Not enough upgrade points'
        ? 'Mine gold treasure for upgrade points.'
        : eligibility.reason + (eligibility.reason === 'Not enough upgrade points' ? ' · ' + eligibility.cost + ' needed' : '');
      status.textContent = hint;
      return;
    }
    const before = world.ranks[node.id];
    const pointsBefore = world.points;
    // Audio is optional so an unavailable audio context cannot block a purchase.
    try { audio.unlock(); } catch {}
    if (!world.buy(node.id, max)) {
      status.textContent = 'Rank unavailable. Select the skill again to see its requirements.';
      return;
    }
    if (filter.checked && !skillCost(node.id, world.ranks, world.points).available) filter.checked = false;
    selected = node;
    refresh();
    status.textContent = node.name + ' · rank ' + before + ' → ' + world.ranks[node.id] +
      ' · ' + (pointsBefore - world.points) + ' spent';
  }

  function drawConnections() {
    for (const node of SKILL_NODES) {
      const here = locations.get(node.id);
      for (const id of node.prerequisites.length ? node.prerequisites : [null]) {
        const there = locations.get(id) || { x: 0, y: 0 };
        ctx.strokeStyle = colors.get(node.branch);
        ctx.globalAlpha = world.ranks[id] && world.ranks[node.id] ? .71 : states.get(node.id).matches ? .23 : .06;
        ctx.beginPath();
        ctx.moveTo(there.x, there.y);
        ctx.lineTo(here.x, here.y);
        ctx.stroke();
      }
      if (node.bridge && node.id < node.bridge) {
        const other = locations.get(node.bridge);
        ctx.globalAlpha = world.ranks[node.id] || world.ranks[node.bridge] ? .85 : .32;
        ctx.strokeStyle = '#E0FFFF';
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.moveTo(here.x, here.y);
        ctx.lineTo(other.x, other.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  function drawNode(node) {
    const { x, y } = locations.get(node.id);
    const info = states.get(node.id);
    const earned = world.ranks[node.id];
    const maxed = earned === node.maxRank;
    const color = colors.get(node.branch);
    const active = node === selected;
    const radius = active ? 20 : node.tier === 'CAPSTONE' || node.tier === 'PRESTIGE' ? 20 : node.branch === 'KINETIC' ? 11 : 16;
    ctx.globalAlpha = active || (info.matches && (info.available || earned)) ? 1 : info.matches ? .56 : .12;
    ctx.fillStyle = earned ? '#19323d' : '#09151f';
    ctx.shadowColor = color;
    ctx.shadowBlur = active || info.available || node.tier === 'CAPSTONE' ? 9 : 0;
    ctx.strokeStyle = active ? '#ffffff' : color;
    ctx.lineWidth = active || info.available ? 2.7 : 1.4;
    ctx.beginPath();
    if (node.tier === 'CAPSTONE' || node.tier === 'PRESTIGE') {
      ctx.moveTo(x, y - radius);
      ctx.lineTo(x + radius, y);
      ctx.lineTo(x, y + radius);
      ctx.lineTo(x - radius, y);
      ctx.closePath();
    } else ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    if (radius >= 12 || camera.zoom >= .68) {
      ctx.fillStyle = color;
      ctx.font = '700 ' + Math.round(radius * 1.2) + 'px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(node.tier === 'PRESTIGE' ? '∞' : node.tier === 'CAPSTONE' ? '✦' : ['·', '＋', '↗', '∿', '×', '◈'][node.slot % 6], x, y);
      ctx.textBaseline = 'alphabetic';
    }
    if (maxed || active || camera.zoom >= .65) {
      ctx.globalAlpha = active || info.matches ? 1 : .12;
      ctx.fillStyle = '#eff6ff';
      ctx.font = (active ? '700 ' : '') + '13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(active ? node.name : maxed ? 'MAX' : node.name, x, y + radius + 16);
    }
  }

  function draw() {
    frame = 0;
    if (!dialog.open || !width || !height) return;
    for (const key of ['x', 'y', 'zoom']) {
      const delta = target[key] - camera[key];
      camera[key] += Math.abs(delta) < .001 ? delta : delta * .24;
    }
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
    ctx.translate(width / 2, height / 2);
    ctx.scale(mapScale(), mapScale());
    ctx.translate(-camera.x, -camera.y);
    drawChart();
    ctx.lineWidth = 2;
    drawConnections();
    ctx.globalAlpha = 1;
    drawCore();
    for (const node of SKILL_NODES) if (node !== selected) drawNode(node);
    drawNode(selected);
    byId('skill-zoom-value').textContent = camera.zoom.toFixed(2) + '×';
    if (Object.keys(target).some(key => target[key] !== camera[key])) requestDraw();
  }

  function point(event) {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function hit(at) {
    const x = camera.x + (at.x - width / 2) / mapScale();
    const y = camera.y + (at.y - height / 2) / mapScale();
    let node = null;
    let distance = (27 / Math.sqrt(camera.zoom)) ** 2;
    for (const item of matches) {
      const spot = locations.get(item.id);
      const squared = (spot.x - x) ** 2 + (spot.y - y) ** 2;
      if (squared < distance) { node = item; distance = squared; }
    }
    return node;
  }

  function pinchState() {
    const [a, b] = pointers.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  }

  for (const branch of SKILL_BRANCHES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.style.setProperty('--constellation', branch.color);
    button.textContent = branch.name;
    button.addEventListener('click', () => focusNode(matches.find(node => node.branch === branch.id) || SKILL_NODES.find(node => node.branch === branch.id)));
    tabs.append(button);
  }
  byId('skill-close').addEventListener('click', () => dialog.close());
  byId('skill-zoom-out').addEventListener('click', () => zoomAt(width / 2, height / 2, 1 / 1.25));
  byId('skill-zoom-in').addEventListener('click', () => zoomAt(width / 2, height / 2, 1.25));
  byId('skill-overview').addEventListener('click', () => moveTo(0, 0, overview()));
  picker.addEventListener('change', () => focusNode(SKILLS_BY_ID[picker.value]));
  allocate.addEventListener('click', () => purchase(selected));
  bulk.addEventListener('click', () => purchase(selected, true));
  refund.addEventListener('click', () => {
    try { audio.unlock(); } catch {}
    const points = world.respec();
    refresh();
    status.textContent = points ? 'Refunded ' + points + ' upgrade ' + (points === 1 ? 'point.' : 'points.') : '';
  });
  search.addEventListener('input', refresh);
  filter.addEventListener('change', refresh);
  search.addEventListener('keydown', event => {
    if (event.key === 'Enter' && matches.length) { event.preventDefault(); focusNode(matches[0]); }
  });
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    canvas.focus({ preventScroll: true });
    const at = point(event);
    pointers.set(event.pointerId, at);
    canvas.setPointerCapture(event.pointerId);
    if (pointers.size === 1) drag = { id: event.pointerId, start: at, x: camera.x, y: camera.y, moved: false };
    if (pointers.size === 2) { pinch = pinchState(); drag = null; }
  });
  canvas.addEventListener('pointermove', event => {
    const at = point(event);
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, at);
    if (pinch && pointers.size === 2) {
      const next = pinchState();
      if (pinch.distance > 0) zoomAt(pinch.x, pinch.y, next.distance / pinch.distance);
      moveTo(target.x + (pinch.x - next.x) / mapScale(), target.y + (pinch.y - next.y) / mapScale());
      Object.assign(camera, target);
      pinch = next;
    } else if (drag?.id === event.pointerId) {
      const x = at.x - drag.start.x;
      const y = at.y - drag.start.y;
      if (Math.hypot(x, y) > 5) drag.moved = true;
      if (drag.moved) {
        moveTo(drag.x - x / mapScale(), drag.y - y / mapScale());
        camera.x = target.x;
        camera.y = target.y;
      }
    }
  });
  function release(event) {
    const wasDrag = drag?.id === event.pointerId ? drag : null;
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    if (!wasDrag) return;
    drag = null;
    if (event.type !== 'pointerup' || wasDrag.moved) return;
    const node = hit(point(event));
    if (node && event.shiftKey) purchase(node, true);
    else if (node) select(node);
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(name, release);
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    const at = point(event);
    zoomAt(at.x, at.y, Math.exp(-Math.max(-180, Math.min(180, event.deltaY)) * .0018));
  }, { passive: false });
  canvas.addEventListener('keydown', event => {
    const direction = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : 0;
    if (direction && matches.length) {
      event.preventDefault();
      const index = Math.max(0, matches.indexOf(selected));
      focusNode(matches[(index + direction + matches.length) % matches.length]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      purchase(selected, event.shiftKey);
    }
  });

  function toggle() {
    if (dialog.open) { dialog.close(); return; }
    cancelInput();
    status.textContent = '';
    refresh();
    dialog.showModal();
    resize();
    if (!camera.x && !camera.y) target.zoom = camera.zoom = overview();
    canvas.focus({ preventScroll: true });
  }

  trigger.addEventListener('click', toggle);
  dialog.addEventListener('close', () => {
    pointers.clear();
    pinch = drag = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  });
  new ResizeObserver(resize).observe(canvas);
  return { toggle, get open() { return dialog.open; } };
}
