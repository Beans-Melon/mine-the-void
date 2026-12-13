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
  const defenseLine = document.createElement('p');
  defenseLine.id = 'skill-defense';
  byId('skill-description').after(defenseLine);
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

  const overview = () => .4;
  const fitScale = () => Math.min(1.55, Math.max(120, Math.min(width, height) - 100) / 480);
  const mapScale = () => camera.zoom * fitScale();

  // Give the large constellations wider sectors. Order siblings by parent
  // so paths follow the same lanes without changing unlock requirements.
  const layouts = {
    KINETIC:    [-135, [[0], [1,2,3,4,5], [6,8,7,9,10,11], [12,14,13,15,16,17], [18], [19]]],
    BALLISTICS: [ -45, [[0], [1,2,3,4,5], [6,7,8,9,10,11], [12,13,14,15,16,17], [18], [19]]],
    ARSENAL:    [  45, [[0], [1,2,3,4,5], [6,7,8,11,9,10], [12,13,15,14,16,17], [18], [19]]],
    EXCAVATION: [ 135, [[0], [1,2,3,4,5], [6,7,8,9,10,11], [12,13,14,15,16,17], [18], [19]]],
  };
  for (const [branch, [degrees, rings]] of Object.entries(layouts)) {
    const nodes = SKILL_NODES.filter(node => node.branch === branch);
    rings.forEach((slots, ring) => {
      const radius = 150 + 500 * ring / (rings.length - 1);
      // Keep the distance between neighboring icons close to one radial step.
      const step = 2 * Math.asin(50 / radius);
      slots.forEach((slot, lane) => {
        const theta = degrees * Math.PI / 180 + (lane - (slots.length - 1) / 2) * step;
        const node = nodes.find(item => item.slot === slot);
        locations.set(node.id, { x: Math.cos(theta) * radius, y: Math.sin(theta) * radius });
      });
    });
  }

  function drawChart() {
    const glow = ctx.createRadialGradient(0, 0, 36, 0, 0, 840);
    glow.addColorStop(0, '#102c3b');
    glow.addColorStop(.52, '#071520');
    glow.addColorStop(.82, '#03080e');
    glow.addColorStop(1, '#000000');
    ctx.fillStyle = glow;
    ctx.fillRect(-850, -850, 1700, 1700);
    ctx.strokeStyle = '#1e3a48';
    ctx.lineWidth = 1.4;
    for (const radius of [115, 150, 250, 350, 450, 550, 650, 689, 728, 815]) {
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
      if (tick % 45 === 0) {
        ctx.moveTo(Math.cos(angle) * 102, Math.sin(angle) * 102);
        ctx.lineTo(Math.cos(angle) * 680, Math.sin(angle) * 680);
      }
    }
    ctx.stroke();
    // Draw Constellation Quadrant Labels
    ctx.save();
    ctx.font = '700 22px "Space Grotesk", Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const branch of SKILL_BRANCHES) {
      const deg = layouts[branch.id][0];
      const rad = deg * Math.PI / 180;
      const lx = Math.cos(rad) * 768;
      const ly = Math.sin(rad) * 768;
      ctx.fillStyle = branch.color;
      ctx.globalAlpha = .86;
      ctx.fillText(branch.name.toUpperCase(), lx, ly);
    }
    ctx.restore();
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
    const fit = fitScale();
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
    const detail = DEFENSE_DETAILS[node.id];
    byId('skill-description').textContent = [skillDescription(node),detail].filter(Boolean).join(' ');
    const levels = world.stats.defense.levels[node.branch];
    const percent = count => (100 * defenseBonus(node.branch,count)).toFixed(2) + '%';
    const next = rank < node.maxRank ? ' → ' + percent(levels+1) : '';
    defenseLine.textContent = DEFENSE_LINKS[node.branch][0] + ' · ' + percent(levels) + next;
    defenseLine.style.color = branch.color;
    byId('skill-current').textContent = skillStat(node, rank);
    byId('skill-next').textContent = rank === node.maxRank ? 'Max rank' : skillStat(node, rank + 1);
    const cost = info.cost ? ' · ' + info.cost + (info.cost === 1 ? ' point' : ' points') : '';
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
    const maxed = Number.isFinite(node.maxRank) && earned >= node.maxRank;
    const color = colors.get(node.branch);
    const active = node === selected;
    const radius = active ? 21 : node.tier === 'CAPSTONE' || node.tier === 'PRESTIGE' ? 20 : 15;
    ctx.globalAlpha = active || (info.matches && (info.available || earned)) ? 1 : info.matches ? .56 : .12;
    ctx.fillStyle = maxed ? '#1f3e4b' : earned ? '#142c38' : '#08121b';
    ctx.shadowColor = color;
    ctx.shadowBlur = active || info.available || maxed || node.tier === 'CAPSTONE' ? 12 : 0;
    ctx.strokeStyle = active ? '#ffffff' : maxed ? color : earned ? color : color + '99';
    ctx.lineWidth = active ? 3 : info.available || maxed ? 2.4 : 1.3;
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
    if (earned > 0 && Number.isFinite(node.maxRank) && node.tier !== 'CAPSTONE') {
      const progress = Math.min(1, earned / node.maxRank);
      ctx.beginPath();
      ctx.strokeStyle = maxed ? '#ffffff' : color;
      ctx.lineWidth = 2.4;
      ctx.arc(x, y, radius + 3.5, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
      ctx.stroke();
    }
    if (radius >= 12 || camera.zoom >= .68) {
      ctx.fillStyle = maxed ? '#ffffff' : color;
      ctx.font = '700 ' + Math.round(radius * 1.15) + 'px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(node.tier === 'PRESTIGE' ? '∞' : node.tier === 'CAPSTONE' ? '✦' : ['➤', '⬡', '⌁', 'ϟ', '≋', '▲', '↯', '✚', '◎', '↕', '⋈', '◌', '✷', '❖', '◉', '✧', '✦', '◍'][node.slot], x, y);
      ctx.textBaseline = 'alphabetic';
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
