'use strict';

const canvas = document.querySelector('#field');
const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
const { width: worldWidth, height: worldHeight, columns, rows, tile } = WORLD;
const width = 900;
const height = 540;
const minZoom = width / worldWidth;
const maxZoom = 3;
const start = { x: worldWidth / 2, y: worldHeight / 2 };
const terrain = document.createElement('canvas');
terrain.width = columns;
terrain.height = rows;
const tiles = terrain.getContext('2d', { alpha: false, willReadFrequently: true });
const terrainImage = tiles.createImageData(columns, rows);
let tileLeft = columns, tileTop = rows, tileRight = -1, tileBottom = -1;
const ui = Object.fromEntries(['cleared', 'percent', 'pixel-count', 'treasure-count',
  'charge', 'points', 'notice', 'save-status'].map(id => [id, document.getElementById(id)]));
const shotButtons = [...document.querySelectorAll('[data-mode]')];
const audio = new MineAudio();
const kineticEffects = [];
const turretButton = document.querySelector('#toggle-turrets');
let turretMode = false;
const camera = { x: 0, y: 0, zoom: 1.35, offset: 0, focusX: start.x, focusY: start.y };
const origin = { ...start };
const pointers = new Map();
const sparks = [];
const rings = [];
const chargeLabels = [];
const damagePalette = Array.from({ length: 101 }, (_, index) => {
  const stops = [[0, 0, 0], [20, 12, 46], [59, 24, 102], [26, 92, 112]];
  const position = index * (stops.length - 1) / 100;
  const segment = Math.min(Math.floor(position), stops.length - 2);
  const ratio = position - segment;
  return stops[segment].map((channel, i) =>
    Math.round(channel + (stops[segment + 1][i] - channel) * ratio))
    .reduce((color, channel) => (color << 8) | channel, 0);
});
const SAVE_KEY = 'mine-the-void-world-600x360';
let saveTimer = 0;
let saveDirty = false;
let hasProgress = false;
const number = new Intl.NumberFormat();
let mode = 0;
let angle = -Math.PI / 2;
let gesture = null;
let hover = null;
let keyboardFireSince = null;
let dirtyHud = true;
let lastHudCharge = 0;
let noticeUntil = 0;
let aspectScale = 1;
let canvasCssScale = 1;

function showNotice(message, duration = 1.4, relic = false) {
  ui.notice.classList.toggle('relic-toast', relic);
  ui.notice.textContent = message;
  noticeUntil = world.time + duration;
}

function writeTerrainPixel(state, index) {
  const health = state.health[index];
  const color = health ? damagePalette[Math.round(100 * (1 - health / state.maxHealth[index]))]
    : state.specialType[index] === TILE_TYPE.PRISM ? 0x185f50 : state.tileColors[index];
  const offset = index * 4;
  terrainImage.data[offset] = (color >>> 16) & 255;
  terrainImage.data[offset + 1] = (color >>> 8) & 255;
  terrainImage.data[offset + 2] = color & 255;
  terrainImage.data[offset + 3] = 255;
}

function paintTile(state, col, row) {
  writeTerrainPixel(state, row * columns + col);
  tileLeft = Math.min(tileLeft, col);
  tileTop = Math.min(tileTop, row);
  tileRight = Math.max(tileRight, col);
  tileBottom = Math.max(tileBottom, row);
}

function flushTerrain() {
  if (tileRight < tileLeft) return;
  tiles.putImageData(terrainImage, 0, 0, tileLeft, tileTop, tileRight - tileLeft + 1, tileBottom - tileTop + 1);
  tileLeft = columns;
  tileTop = rows;
  tileRight = tileBottom = -1;
}

function resetTerrain(state) {
  for (let index = 0; index < CELL_COUNT; index++) writeTerrainPixel(state, index);
  tileLeft = tileTop = 0;
  tileRight = columns - 1;
  tileBottom = rows - 1;
  flushTerrain();
}

function scheduleSave() {
  saveDirty = true;
  if (!saveTimer) saveTimer = setTimeout(saveWorld, 1200);
}

function currentSaveText() {
  return encodeMineSave(world.snapshot(), [camera.focusX, camera.focusY, camera.zoom]);
}

function saveWorld() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!saveDirty) return true;
  try {
    localStorage.setItem(SAVE_KEY, currentSaveText());
    saveDirty = false;
    ui['save-status'].textContent = 'Saved on this device';
    return true;
  } catch {
    ui['save-status'].textContent = 'Local save unavailable';
    return false;
  }
}

function applySavedState(state) {
  if (!state || !world.restore(state)) return false;
  hasProgress = world.turrets.size > 0 || state.damage.length > 0 || world.unlockedRelics.size > 0 ||
    Object.values(world.ranks).some(Boolean);
  if (Array.isArray(state.view) && state.view.length === 3 && state.view.every(Number.isFinite)) {
    camera.focusX = clamp(state.view[0], 0, worldWidth);
    camera.focusY = clamp(state.view[1], 0, worldHeight);
    camera.zoom = clamp(state.view[2], minZoom, maxZoom);
    camera.offset = camera.zoom - automaticZoom();
    origin.x = camera.focusX;
    origin.y = camera.focusY;
    placeCamera();
  }
  return true;
}

function restoreWorld() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return;
    const state = decodeMineSave(raw);
    if (!applySavedState(state)) return;
    ui['save-status'].textContent = 'Saved world loaded';
    if (state.version < SAVE_VERSION) scheduleSave();
  } catch {
    ui['save-status'].textContent = 'Local save unavailable';
  }
}

function exportSave() {
  const url = URL.createObjectURL(new Blob([currentSaveText()], { type: 'application/json' }));
  const download = document.createElement('a');
  download.href = url;
  download.download = 'mine-the-void-save.json';
  document.body.append(download);
  download.click();
  download.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  ui['save-status'].textContent = 'Save exported';
}

async function importSave(file) {
  if (!file) return;
  if (file.size > MAX_SAVE_FILE) {
    ui['save-status'].textContent = 'Save file is too large';
    return;
  }
  try {
    const state = decodeMineSave(await file.text());
    if (!state) {
      ui['save-status'].textContent = 'This save file is invalid';
      return;
    }
    if ((hasProgress || world.charge > 0) && !window.confirm('Replace the world saved on this device?')) return;
    if (!applySavedState(state)) {
      ui['save-status'].textContent = 'This save is invalid or uses an unsupported version';
      return;
    }
    cancelInput();
    sparks.length = rings.length = chargeLabels.length = 0;
    setMode(0);
    saveDirty = true;
    const saved = saveWorld();
    ui['save-status'].textContent = saved ? 'Save imported' : 'Save imported for this session only';
  } catch {
    ui['save-status'].textContent = 'Could not read this save file';
  }
}

function treasureFlight(x, y, count = 10) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const arena = canvas.getBoundingClientRect();
  const startX = clamp(arena.left + (x - camera.x) * camera.zoom * arena.width / width, arena.left, arena.right);
  const startY = clamp(arena.top + (y - camera.y) * camera.zoom * arena.height / height, arena.top, arena.bottom);
  const target = ui.points.getBoundingClientRect();
  const dx = target.left + target.width / 2 - startX;
  const dy = target.top + target.height / 2 - startY;
  for (let i = 0; i < count; i++) {
    const particle = document.createElement('i');
    particle.className = 'gold-particle';
    particle.style.left = startX + 'px';
    particle.style.top = startY + 'px';
    document.body.append(particle);
    const animation = particle.animate([
      { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
      { transform: `translate(${(Math.random() - .5) * 62}px, -24px) rotate(120deg)`, offset: .29 },
      { transform: `translate(${dx}px, ${dy}px) rotate(280deg)`, opacity: .2 },
    ], { duration: 550 + i * 28, easing: 'cubic-bezier(.25,.1,.4,1)' });
    animation.onfinish = animation.oncancel = () => particle.remove();
  }
}

function burst(x, y, color, count = 3) {
  for (let i = 0; i < count && sparks.length < 380; i++) {
    const life = .22 + Math.random() * .28;
    sparks.push({ x, y, color, vx: (Math.random() - .5) * 190,
      vy: (Math.random() - .5) * 190, life, duration: life });
  }
}

function gameEvent(event, data) {
  if (event === 'kinetic-fx') {
    if (kineticEffects.length < 72) kineticEffects.push({ ...data, remaining: data.kind === 'echo' ? .3 : .38 });
    return;
  }
  if (event === 'world') kineticEffects.length = 0;
  if ((event === 'hit' && (!data.health || world.charge !== lastHudCharge)) || event === 'world' ||
      event === 'upgrade' || event === 'respec' || event === 'shot') dirtyHud = true;
  const visible = !data || !Number.isInteger(data.col) || isVisible((data.col + .5) * tile, (data.row + .5) * tile, 20);
  if (visible || data?.treasure || event === 'relic' || event === 'mine-blast') audio.play(event, data, world.found);
  if (event === 'world') {
    resetTerrain(world);
    codexMenu.update();
  } else if (event === 'relic') {
    codexMenu.update(true);
    burst((data.col + .5) * tile, (data.row + .5) * tile, GOLD, 23);
    showNotice('Void relic unearthed: ' + data.relic.name, 5, true);
  } else if (event === 'capacitor' && visible) {
    if (chargeLabels.length < 18) chargeLabels.push({
      x: (data.col + .5) * tile, y: (data.row + .5) * tile, life: .8,
    });
    if (rings.length < 24) rings.push({
      x: (data.col + .5) * tile, y: (data.row + .5) * tile, duration: .36, life: .36, radius: 2, event,
    });
  } else if (event === 'complete') {
    burst(camera.focusX, camera.focusY, GOLD, 32);
    showNotice('World cleared · 216,000 tiles', 5);
  } else if (event === 'nova' || event === 'singularity' || event === 'jackpot' || event === 'mine-blast' || event === 'prism') {
    if (visible && rings.length < 24) {
      const duration = event === 'nova' ? (world.stats.reaction ? .45 : .22) : .4;
      const radius = data.radius ?? 3;
      rings.push({ x: (data.col + .5) * tile, y: (data.row + .5) * tile, life: duration, duration, radius, event });
      if (event !== 'nova') burst((data.col + .5) * tile, (data.row + .5) * tile,
        event === 'jackpot' ? GOLD : event === 'mine-blast' ? SHOTS[1].color : SHOTS[2].color, 18);
    }
  } else if (event === 'hit') {
    paintTile(world, data.col, data.row);
    const x = (data.col + .5) * tile;
    const y = (data.row + .5) * tile;
    hasProgress = true;
    if (visible && !data.health) burst(x, y, data.treasure ? GOLD : SHOTS[data.mode].color);
    if (data.treasure) {
      treasureFlight(x, y, data.goldValue === 2 ? 20 : 10);
      if (data.goldValue === 2 && visible) {
        burst(x, y, GOLD, 14);
        if (rings.length < 24) rings.push({ x, y, duration: .4, life: .4, radius: 2, event: 'jackpot' });
      }
      if (!ui.notice.classList.contains('relic-toast') || !ui.notice.textContent) {
        showNotice(data.goldValue === 2 ? 'Vault core +2 upgrade points' : 'Treasure +1 upgrade point');
      }
    }
  }
  if (event === 'turret') {
    hasProgress = true;
    dirtyHud = true;
  }
  if (event === 'hit' || event === 'upgrade' || event === 'respec' || event === 'shot' || event === 'mine-blast' || event === 'relic' || event === 'turret') scheduleSave();
}

const world = new MineWorld();
world.onEvent = gameEvent;
const skillMenu = mountSkillMenu(world, audio, cancelInput);
const codexMenu = mountCodex(world, cancelInput);

function setMode(next, report = false) {
  if (world.shotCost(next) > world.charge) {
    if (report) showNotice(SHOTS[next].name + ' needs ' + world.shotCost(next) + ' charge');
    return false;
  }
  mode = next;
  dirtyHud = true;
  return true;
}

function cycleMode(direction) {
  for (let offset = 1; offset <= SHOTS.length; offset++) {
    if (setMode((mode + offset * direction + SHOTS.length) % SHOTS.length)) break;
  }
}

function updateHud() {
  ui.cleared.value = world.cleared;
  ui.percent.textContent = (Math.floor(world.cleared * 10000 / CELL_COUNT) / 100) + '%';
  ui['pixel-count'].textContent = number.format(world.cleared) + ' / ' + number.format(CELL_COUNT);
  ui['treasure-count'].textContent = world.found + '/' + world.treasures.size;
  ui.charge.textContent = number.format(world.charge);
  lastHudCharge = world.charge;
  ui.points.textContent = number.format(world.points);
  turretButton.textContent = 'Turrets ' + world.turrets.size + '/' + MAX_TURRETS;
  ui.points.classList.toggle('ready', world.points > 0);
  shotButtons.forEach((button, index) => {
    const cost = world.shotCost(index);
    button.disabled = world.charge < cost;
    button.querySelector('small').textContent = cost ? cost + ' charge' : 'Free';
    button.setAttribute('aria-pressed', String(mode === index));
  });
  dirtyHud = false;
}

function automaticZoom() {
  return 1.35 - .35 * world.cleared / CELL_COUNT;
}

function placeCamera() {
  camera.x = clamp(camera.focusX - width / (2 * camera.zoom), 0, Math.max(0, worldWidth - width / camera.zoom));
  camera.y = clamp(camera.focusY - height / (2 * camera.zoom), 0, Math.max(0, worldHeight - height / camera.zoom));
}

function updateCamera(dt) {
  if (!gesture) {
    const target = clamp(automaticZoom() + camera.offset, minZoom, maxZoom);
    const delta = target - camera.zoom;
    if (Math.abs(delta) > 1e-8) camera.zoom += delta * (1 - Math.exp(-dt * 7));
    placeCamera();
  }
}

function setZoom(zoom, anchor) {
  const next = clamp(zoom, minZoom, maxZoom);
  const screenX = (anchor.x - camera.x) * camera.zoom;
  const screenY = (anchor.y - camera.y) * camera.zoom;
  camera.zoom = next;
  camera.offset = next - automaticZoom();
  camera.focusX = anchor.x + (width / 2 - screenX) / next;
  camera.focusY = anchor.y + (height / 2 - screenY) / next;
  placeCamera();
  scheduleSave();
}

function pan(dx, dy) {
  camera.focusX = camera.x + (width / 2 - dx) / camera.zoom;
  camera.focusY = camera.y + (height / 2 - dy) / camera.zoom;
  placeCamera();
  scheduleSave();
}

function screenPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return { x: (event.clientX - rect.left) * width / rect.width, y: (event.clientY - rect.top) * height / rect.height };
}

function toWorld(point) {
  return { x: camera.x + point.x / camera.zoom, y: camera.y + point.y / camera.zoom };
}

function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function aim(point) {
  const target = toWorld(point);
  angle = Math.atan2(target.y - origin.y, target.x - origin.x);
}

function resizeCanvas() {
  const bounds = canvas.getBoundingClientRect();
  canvasCssScale = bounds.width / width || 1;
  aspectScale = Math.min(Math.min(devicePixelRatio || 1, 2) * canvasCssScale, 1);
  canvas.width = Math.max(1, Math.round(width * aspectScale));
  canvas.height = Math.max(1, Math.round(height * aspectScale));
}

function makeOrb(color) {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 48;
  const paint = sprite.getContext('2d');
  const glow = paint.createRadialGradient(24, 24, 1, 24, 24, 24);
  glow.addColorStop(0, '#ffffff');
  glow.addColorStop(.2, color);
  glow.addColorStop(.34, color + '88');
  glow.addColorStop(1, color + '00');
  paint.fillStyle = glow;
  paint.fillRect(0, 0, 48, 48);
  return sprite;
}

const orbs = SHOTS.map(shot => makeOrb(shot.color));

function drawBall(ball, pulseOpacity, crowded, screenUnit) {
  const ctx = context;
  const color = SHOTS[ball.mode].color;
  const k = world.stats.kinetic;
  const speed = Math.hypot(ball.vx, ball.vy);
  const opacity = clamp(ball.life / 2, 0, 1) * (ball.mode === 0 ? pulseOpacity : 1);
  if (!crowded) {
    ctx.globalAlpha = opacity * .47;
    ctx.strokeStyle = ball.pinball > 9 || k.infinite_momentum ? '#fff0bf' : ball.pinball > 4 || speed > 800 && k.velocity_coil ? '#dffcff' : color;
    ctx.lineWidth = (k.slipstream_wake && speed > 800 ? 2.25 : ball.mode === 2 ? 1.35 : .9) * screenUnit;
    ctx.beginPath();
    for (let i = 0; i < ball.trailCount; i++) {
      const index = ((ball.trailHead + 8 - ball.trailCount + i) % 8) * 2;
      ctx.lineTo(ball.trail[index], ball.trail[index + 1]);
    }
    if (k.velocity_coil && ball.trailCount) {
      ctx.moveTo(ball.x - ball.vx * (.007 + .001 * k.velocity_coil), ball.y - ball.vy * (.007 + .001 * k.velocity_coil));
    }
    ctx.lineTo(ball.x, ball.y);
    ctx.stroke();
  }
  ctx.globalAlpha = opacity;
  const radius = (ball.mode === 1 ? 6.5 : 5) * (ball.mini ? .6 : 1) * screenUnit * (ball.juggernaut ? 2.5 : 1) * Math.min(1.5, 1 + .05 * ball.kineticStacks);
  if (ball.charged) {
    const halo = radius * (1.55 + .25 * Math.sin(world.time * 18));
    ctx.drawImage(orbs[0], ball.x - halo, ball.y - halo, halo * 2, halo * 2);
  }
  ctx.drawImage(orbs[ball.mode], ball.x - radius, ball.y - radius, radius * 2, radius * 2);
  if (k.velocity_coil && speed > 800 && !crowded) {
    const core = radius * .26;
    ctx.globalAlpha = opacity * Math.min(.42, .15 + speed / 6000);
    ctx.drawImage(orbs[0], ball.x - core, ball.y - core, core * 2, core * 2);
    ctx.globalAlpha = opacity;
  }
  const ring = ball.juggernaut || k.gyroscopic_spin || k.terminal_velocity && speed > 1500 ||
    k.superball_alloy && ball.life > world.lifeFor(world.stats, ball.mode, ball.mini) - 1;
  if (ring || ball.shard || ball.goldUntil > world.time) {
    ctx.strokeStyle = ball.goldUntil > world.time ? '#ffd166' : ball.juggernaut ? '#eaffff' : '#38f6ff';
    ctx.lineWidth = (ball.juggernaut ? 1.8 : .85) * screenUnit;
    ctx.beginPath();
    if (ball.shard) {
      ctx.moveTo(ball.x, ball.y - radius);
      ctx.lineTo(ball.x + radius * .65, ball.y);
      ctx.lineTo(ball.x, ball.y + radius);
      ctx.lineTo(ball.x - radius * .65, ball.y);
      ctx.closePath();
    } else {
      const angle = world.time * 5 + ball.bounceCount;
      ctx.arc(ball.x, ball.y, radius * .76, angle, angle + (ball.juggernaut ? 2 * Math.PI : 4.3));
    }
    ctx.stroke();
  }
}

function drawCrowdedTrails(balls, pulseOpacity, screenUnit) {
  const ctx = context;
  for (let mode = 0; mode < SHOTS.length; mode++) {
    ctx.strokeStyle = SHOTS[mode].color;
    ctx.lineWidth = (mode === 2 ? 1.35 : .9) * screenUnit;
    for (let band = 0; band < 4; band++) {
      ctx.globalAlpha = .47 * ((band + 1) / 4) * (mode === 0 ? pulseOpacity : 1);
      ctx.beginPath();
      let count = 0;
      for (const ball of balls) {
        if (ball.mode !== mode || Math.min(3, Math.floor(ball.life * 2)) !== band || !ball.trailCount) continue;
        const oldest = ((ball.trailHead + 8 - Math.min(4, ball.trailCount)) % 8) * 2;
        ctx.moveTo(ball.trail[oldest], ball.trail[oldest + 1]);
        ctx.lineTo(ball.x, ball.y);
        count++;
      }
      if (count) ctx.stroke();
    }
  }
}

function isVisible(x, y, margin = 0) {
  return x >= camera.x - margin && x <= camera.x + width / camera.zoom + margin &&
    y >= camera.y - margin && y <= camera.y + height / camera.zoom + margin;
}

function drawGrid() {
  if (camera.zoom * aspectScale * tile < 8) return;
  const right = Math.min(worldWidth, camera.x + width / camera.zoom);
  const bottom = Math.min(worldHeight, camera.y + height / camera.zoom);
  context.strokeStyle = '#77777722';
  context.lineWidth = 1 / (camera.zoom * aspectScale);
  context.beginPath();
  for (let x = Math.ceil(camera.x / tile) * tile; x < right; x += tile) {
    context.moveTo(x, camera.y);
    context.lineTo(x, bottom);
  }
  for (let y = Math.ceil(camera.y / tile) * tile; y < bottom; y += tile) {
    context.moveTo(camera.x, y);
    context.lineTo(right, y);
  }
  context.stroke();
  drawBuriedDetails(right, bottom);
}

function drawBuriedDetails(right, bottom) {
  const ctx = context;
  const goldHint = (world.unlockedRelics.has('obsidian_lens') ? 9 : 8) * HP_UNITS;
  const pulse = .65 + Math.sin(world.time * 5) * .2;
  const firstRow = Math.floor(camera.y / tile);
  const firstCol = Math.floor(camera.x / tile);
  const lastRow = Math.min(rows, Math.ceil(bottom / tile));
  const lastCol = Math.min(columns, Math.ceil(right / tile));
  for (let row = firstRow; row < lastRow; row++) {
    for (let col = firstCol; col < lastCol; col++) {
      const index = row * columns + col;
      const type = world.specialType[index];
      if (!type) continue;
      const health = world.health[index];
      const active = type === TILE_TYPE.PRISM && !health;
      const facet = type === TILE_TYPE.VAULT_WALL && health > 0 && health < world.maxHealth[index];
      if (!active && !facet && (!health || health > (type === TILE_TYPE.GOLD ? goldHint : 8 * HP_UNITS) ||
          health === world.maxHealth[index])) continue;
      const x = col * tile;
      const y = row * tile;
      ctx.globalAlpha = active ? .85 : pulse;
      ctx.beginPath();
      if (type === TILE_TYPE.PRISM || type === TILE_TYPE.CAPACITOR) {
        ctx.strokeStyle = type === TILE_TYPE.PRISM ? SHOTS[2].color : SHOTS[0].color;
        ctx.moveTo(x + 7.5, y + 2);
        ctx.lineTo(x + 12.5, y + 7.5);
        ctx.lineTo(x + 7.5, y + 13);
        ctx.lineTo(x + 2.5, y + 7.5);
        ctx.closePath();
        if (active) {
          ctx.fillStyle = '#2ee59d30';
          ctx.fill();
          ctx.moveTo(x + 3, y + 7.5);
          ctx.lineTo(x + 12, y + 7.5);
        }
      } else if (type === TILE_TYPE.VOLATILE_MINE) {
        ctx.strokeStyle = SHOTS[1].color;
        ctx.moveTo(x + 3, y + 9);
        ctx.lineTo(x + 9, y + 3);
        ctx.moveTo(x + 6, y + 12);
        ctx.lineTo(x + 12, y + 6);
      } else if (facet) {
        ctx.strokeStyle = '#606574';
        ctx.moveTo(x + 2, y + 12);
        ctx.lineTo(x + 2, y + 2);
        ctx.lineTo(x + 12, y + 2);
      } else {
        ctx.strokeStyle = GOLD;
        ctx.moveTo(x + 2, y + 5);
        ctx.lineTo(x + 7, y + 8);
        ctx.lineTo(x + 11, y + 5);
        ctx.lineTo(x + 13, y + 11);
        if (type === TILE_TYPE.RELIC_QUAD) {
          ctx.moveTo(x, y + 8);
          ctx.lineTo(x + tile, y + 8);
          ctx.moveTo(x + 7, y);
          ctx.lineTo(x + 7, y + tile);
        }
      }
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

function drawKineticEffects(ctx, screenUnit) {
  ctx.globalCompositeOperation = 'lighter';
  for (const fx of kineticEffects) {
    const progress = 1 - fx.remaining / (fx.kind === 'echo' ? .3 : .38);
    const x = fx.kind === 'echo' ? fx.x : (fx.col + .5) * tile;
    const y = fx.kind === 'echo' ? fx.y : (fx.row + .5) * tile;
    const size = screenUnit * (6 + 16 * progress);
    ctx.strokeStyle = fx.kind === 'gold' || fx.kind === 'crit' ? '#ffd166' : '#38f6ff';
    ctx.globalAlpha = .8 * (1 - progress);
    ctx.lineWidth = 1.3 * screenUnit;
    ctx.beginPath();
    if (fx.kind === 'wake' || fx.kind === 'gold') {
      for (let i = 0; i < 3; i++) {
        const angle = fx.angle + i * Math.PI * 2 / 3;
        const px = x + Math.cos(angle) * size * .5;
        const py = y + Math.sin(angle) * size * .5 - (fx.kind === 'gold' ? size * progress : 0);
        ctx.moveTo(px - screenUnit, py);
        ctx.lineTo(px + screenUnit, py);
      }
    } else if (fx.kind === 'fracture' || fx.kind === 'siphon') {
      const tx = fx.target ? (fx.target.col + .5) * tile : fx.x;
      const ty = fx.target ? (fx.target.row + .5) * tile : fx.y;
      ctx.moveTo(x, y);
      ctx.lineTo((x + tx) / 2 + size * .15, (y + ty) / 2 - size * .12);
      ctx.lineTo(tx, ty);
    } else if (fx.kind === 'aero' || fx.kind === 'ram' || fx.kind === 'split' || fx.kind === 'crit' || fx.kind === 'charged' || fx.kind === 'wall' || fx.kind === 'fission') {
      const rays = fx.kind === 'fission' ? 6 : fx.kind === 'crit' ? 4 : 2;
      for (let i = 0; i < rays; i++) {
        const angle = fx.kind === 'wall' ? (x < tile || x >= worldWidth - tile ? Math.PI / 2 : 0) + i * Math.PI
          : fx.kind === 'charged' ? i * Math.PI : fx.angle + (rays === 2 ? (i ? .5 : -.5) : i * Math.PI * 2 / rays);
        ctx.moveTo(x + Math.cos(angle) * size * .25, y + Math.sin(angle) * size * .25);
        ctx.lineTo(x + Math.cos(angle) * size, y + Math.sin(angle) * size);
      }
    } else {
      const radius = fx.kind === 'echo' ? size * (1 - progress) :
        fx.kind === 'resonance' ? tile * (1 + world.stats.kinetic.kinetic_resonance) * progress : size;
      ctx.arc(x, y, Math.max(screenUnit, radius), 0, Math.PI * 2);
    }
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
}

function draw() {
  const ctx = context;
  flushTerrain();
  const impact = kineticEffects.find(fx => fx.kind === 'juggernaut' && fx.remaining > .28);
  const shake = impact ? Math.sin(world.time * 116) * (impact.remaining - .28) * 9 : 0;
  ctx.setTransform(aspectScale, 0, 0, aspectScale, shake, 0);
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(terrain, camera.x / tile, camera.y / tile,
    width / (camera.zoom * tile), height / (camera.zoom * tile), 0, 0, width, height);
  ctx.setTransform(aspectScale * camera.zoom, 0, 0, aspectScale * camera.zoom,
    -camera.x * aspectScale * camera.zoom + shake, -camera.y * aspectScale * camera.zoom);
  drawGrid();
  ctx.imageSmoothingEnabled = true;
  for (const spark of sparks) {
    ctx.globalAlpha = spark.life / spark.duration;
    ctx.fillStyle = spark.color;
    ctx.fillRect(spark.x, spark.y, 2.5, 2.5);
  }
  for (const ring of rings) {
    const remaining = ring.life / ring.duration;
    const radius = 3 + (ring.radius + .5) * tile * (1 - remaining);
    ctx.globalAlpha = remaining * .65;
    ctx.strokeStyle = ring.event === 'jackpot' ? GOLD : ring.event === 'capacitor' ? SHOTS[0].color
      : ring.event === 'prism' ? SHOTS[2].color : SHOTS[1].color;
    ctx.lineWidth = 1.8 / Math.min(1, camera.zoom);
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    if (ring.event === 'singularity') {
      ctx.strokeStyle = SHOTS[2].color;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, radius * .76, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  if (chargeLabels.length) {
    ctx.fillStyle = SHOTS[0].color;
    ctx.font = `700 ${11 / camera.zoom}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    for (const label of chargeLabels) {
      ctx.globalAlpha = label.life / .8;
      ctx.fillText('+20 CHARGE', label.x, label.y - (1 - label.life / .8) * 28 / camera.zoom);
    }
    ctx.textAlign = 'start';
  }
  const sonarRange = world.stats.sonarRadius * tile;
  if (sonarRange) {
    const pulse = world.time % 1.2 / 1.2;
    ctx.strokeStyle = GOLD;
    ctx.globalAlpha = .65 * (1 - pulse);
    ctx.lineWidth = 1.6 / Math.min(1, camera.zoom);
    for (const index of world.treasures) {
      if (!world.health[index]) continue;
      const x = (index % columns + .5) * tile;
      const y = (Math.floor(index / columns) + .5) * tile;
      if ((x - origin.x) ** 2 + (y - origin.y) ** 2 > sonarRange ** 2) continue;
      ctx.beginPath();
      ctx.arc(x, y, 4 + 17 * pulse, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  let pulseCount = 0;
  for (const ball of world.balls) if (ball.mode === 0) pulseCount++;
  const visibleBalls = world.balls.filter(ball => isVisible(ball.x, ball.y, 160 / camera.zoom));
  const crowded = visibleBalls.length > 240;
  const pulseOpacity = pulseCount > 50 ? .65 : 1;
  const screenUnit = 1 / (camera.zoom * canvasCssScale);
  if (kineticEffects.length) drawKineticEffects(ctx, screenUnit);
  if (crowded) drawCrowdedTrails(visibleBalls, pulseOpacity, screenUnit);
  for (const ball of visibleBalls) drawBall(ball, pulseOpacity, crowded, screenUnit);

  ctx.globalAlpha = 1;
  const marker = 7 / camera.zoom;
  ctx.lineWidth = 1.5 / camera.zoom;
  ctx.strokeStyle = '#2EE59D';
  ctx.fillStyle = '#061c19';
  for (const turret of world.turrets.values()) {
    if (!isVisible(turret.x, turret.y, marker * 2)) continue;
    ctx.beginPath();
    ctx.arc(turret.x, turret.y, marker, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(turret.x, turret.y);
    ctx.lineTo(turret.x + Math.cos(turret.angle) * marker * 1.7, turret.y + Math.sin(turret.angle) * marker * 1.7);
    ctx.stroke();
  }
  if (turretMode) {
    ctx.strokeRect(origin.x - marker, origin.y - marker, marker * 2, marker * 2);
    return;
  }

  const color = SHOTS[mode].color;
  for (let i = 1; i <= 14; i++) {
    ctx.globalAlpha = 1 - i / 15;
    ctx.fillStyle = color;
    ctx.fillRect(origin.x + Math.cos(angle) * i * 8 / camera.zoom, origin.y + Math.sin(angle) * i * 8 / camera.zoom, 2 / camera.zoom, 2 / camera.zoom);
  }
  ctx.globalAlpha = 1;
  const radius = 6 * screenUnit;
  ctx.drawImage(orbs[mode], origin.x - radius, origin.y - radius, radius * 2, radius * 2);
}

function updateEffects(dt) {
  for (let i = kineticEffects.length - 1; i >= 0; i--) {
    kineticEffects[i].remaining -= dt;
    if (kineticEffects[i].remaining <= 0) kineticEffects.splice(i, 1);
  }
  for (let i = chargeLabels.length - 1; i >= 0; i--) {
    chargeLabels[i].life -= dt;
    if (chargeLabels[i].life <= 0) chargeLabels.splice(i, 1);
  }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const spark = sparks[i];
    spark.life -= dt;
    if (spark.life <= 0) {
      sparks[i] = sparks.at(-1);
      sparks.pop();
    } else {
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
    }
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    rings[i].life -= dt;
    if (rings[i].life <= 0) rings.splice(i, 1);
  }
}

function fireOnce(report = false, holdSeconds = 0) {
  if (world.shotCost(mode) > world.charge) {
    if (report) showNotice(SHOTS[mode].name + ' needs ' + world.shotCost(mode) + ' charge');
    return false;
  }
  return world.fire(mode, origin, angle, holdSeconds);
}

function cancelInput() {
  gesture = null;
  hover = null;
  pointers.clear();
  keyboardFireSince = null;
}

function toggleTurretMode() {
  cancelInput();
  turretMode = !turretMode;
  turretButton.setAttribute('aria-pressed', String(turretMode));
  canvas.classList.toggle('turret-placement', turretMode);
  if (turretMode) showNotice('Tap to place · Tap a turret to remove · Drag to pan', 3);
}

function placeOrRemoveTurret(position) {
  let index = Math.floor(position.y / tile) * columns + Math.floor(position.x / tile);
  let closest = (9 / camera.zoom) ** 2;
  for (const [id, turret] of world.turrets) {
    const d = (turret.x - position.x) ** 2 + (turret.y - position.y) ** 2;
    if (d < closest) {
      closest = d;
      index = id;
    }
  }
  const result = world.toggleTurret(index);
  if (result === 'limit') showNotice('All 8 turrets are placed. Tap one to remove it.');
  else if (result === 'complete') showNotice('The map is already cleared.');
  else if (result === 'placed') showNotice('Turret placed');
  else if (result === 'removed') showNotice('Turret removed');
}

turretButton.addEventListener('click', toggleTurretMode);

canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0 && event.button !== 1) return;
  if (gesture && event.pointerType !== 'touch') return;
  event.preventDefault();
  canvas.focus({ preventScroll: true });
  if (!turretMode) audio.unlock();
  const point = screenPoint(event);
  hover = null;
  pointers.set(event.pointerId, point);
  canvas.setPointerCapture(event.pointerId);
  if (pointers.size === 2) {
    gesture = { type: 'pinch' };
  } else if (pointers.size === 1) {
    const type = event.shiftKey || event.button === 1 ? 'pan' : turretMode ? 'turret' : 'shot';
    gesture = { id: event.pointerId, type, point, since: world.time, aiming: false, fired: false };
    if (type === 'shot' || type === 'turret') Object.assign(origin, toWorld(point));
  }
});

canvas.addEventListener('pointermove', event => {
  const point = screenPoint(event);
  if (!gesture) {
    if (event.pointerType === 'mouse') {
      hover = point;
      Object.assign(origin, toWorld(point));
    }
    return;
  }
  const previousPoint = pointers.get(event.pointerId);
  if (!previousPoint) return;
  pointers.set(event.pointerId, point);
  if (gesture.type === 'pinch' && pointers.size === 2) {
    const other = [...pointers].find(([id]) => id !== event.pointerId)[1];
    const previousCenter = midpoint(previousPoint, other);
    const center = midpoint(point, other);
    const anchor = toWorld(previousCenter);
    setZoom(camera.zoom * distance(point, other) / Math.max(1, distance(previousPoint, other)), anchor);
    pan(center.x - previousCenter.x, center.y - previousCenter.y);
  } else if (gesture.id === event.pointerId && gesture.type === 'turret' && distance(point, gesture.point) > 7) {
    gesture.type = 'pan';
    pan(point.x - gesture.point.x, point.y - gesture.point.y);
  } else if (gesture.id === event.pointerId && gesture.type === 'pan') {
    pan(point.x - previousPoint.x, point.y - previousPoint.y);
  } else if (gesture.id === event.pointerId && gesture.type === 'shot') {
    gesture.aiming ||= distance(point, gesture.point) > 7;
    if (gesture.aiming) aim(point);
  }
});

function endPointer(event, fire) {
  if (!pointers.delete(event.pointerId) || !gesture) return;
  if (gesture.type === 'pinch') {
    if (!pointers.size) gesture = null;
    return;
  }
  if (gesture.id !== event.pointerId) return;
  if (fire && gesture.type === 'turret' && distance(screenPoint(event), gesture.point) <= 7) {
    placeOrRemoveTurret(toWorld(screenPoint(event)));
  }
  if (fire && gesture.type === 'shot') {
    const point = screenPoint(event);
    if (distance(point, gesture.point) > 7) {
      aim(point);
      gesture.aiming = true;
    }
    if (!gesture.fired || gesture.aiming) fireOnce(true);
  }
  gesture = null;
}

canvas.addEventListener('pointerup', event => endPointer(event, true));
canvas.addEventListener('pointerleave', () => { hover = null; });
canvas.addEventListener('pointercancel', event => endPointer(event, false));
canvas.addEventListener('lostpointercapture', event => endPointer(event, false));
canvas.addEventListener('contextmenu', event => {
  event.preventDefault();
  cycleMode(1);
});
canvas.addEventListener('wheel', event => {
  if (!event.deltaY || event.ctrlKey || event.metaKey || gesture) return;
  event.preventDefault();
  setZoom(camera.zoom * (event.deltaY < 0 ? 1.22 : 1 / 1.22), toWorld(screenPoint(event)));
}, { passive: false });

const movement = { w: [0, -14], a: [-14, 0], s: [0, 14], d: [14, 0] };
document.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const key = event.key.toLowerCase();
  if (key === 'c' && !skillMenu.open) {
    event.preventDefault();
    if (!event.repeat) codexMenu.toggle();
    return;
  }
  if (codexMenu.open) return;
  if (key === 'tab' && !event.shiftKey && !skillMenu.open && (event.target === canvas ||
      event.target === document.body || event.target.closest?.('#open-skills'))) {
    event.preventDefault();
    if (!event.repeat) skillMenu.toggle();
    return;
  }
  if (skillMenu.open) return;
  if (key === 't' || (key === 'escape' && turretMode)) {
    event.preventDefault();
    if (!event.repeat) toggleTurretMode();
    return;
  }
  if (['1', '2', '3', '4'].includes(key)) {
    setMode(Number(key) - 1, true);
  } else if (key === 'q' || key === 'e') {
    if (!event.repeat) cycleMode(key === 'q' ? -1 : 1);
  } else if (event.target === canvas || event.target === document.body) {
    if (key === ' ') {
      event.preventDefault();
      if (turretMode) {
        if (!event.repeat) placeOrRemoveTurret(origin);
        return;
      }
      if (keyboardFireSince === null) {
        audio.unlock();
        keyboardFireSince = world.time;
        fireOnce(true);
      }
    } else if (!gesture && (key === 'arrowleft' || key === 'arrowright')) {
      event.preventDefault();
      angle += key === 'arrowleft' ? -.09 : .09;
    } else if (!gesture && Object.hasOwn(movement, key)) {
      hover = null;
      origin.x = clamp(origin.x + movement[key][0], 0, worldWidth - .001);
      origin.y = clamp(origin.y + movement[key][1], 0, worldHeight - .001);
    }
  }
});
document.addEventListener('keyup', event => { if (event.key === ' ') keyboardFireSince = null; });
window.addEventListener('blur', cancelInput);

for (const button of shotButtons) {
  button.addEventListener('click', () => { audio.unlock(); setMode(Number(button.dataset.mode)); });
}
document.querySelector('#mute').addEventListener('click', event => {
  const muted = audio.toggle();
  event.currentTarget.setAttribute('aria-pressed', String(muted));
  event.currentTarget.textContent = muted ? 'Sound off' : 'Sound on';
});
document.querySelector('#reset').addEventListener('click', () => {
  if (hasProgress && !window.confirm('Start a new world and erase this saved run?')) return;
  cancelInput();
  sparks.length = rings.length = chargeLabels.length = 0;
  mode = 0;
  angle = -Math.PI / 2;
  Object.assign(origin, start);
  Object.assign(camera, { zoom: 1.35, offset: 0, focusX: start.x, focusY: start.y });
  placeCamera();
  ui.notice.textContent = '';
  world.reset();
  hasProgress = false;
  saveDirty = true;
  saveWorld();
});
for (const [id, direction] of [['zoom-in', 1], ['zoom-out', -1]]) {
  document.getElementById(id).addEventListener('click', () => {
    setZoom(camera.zoom * 1.35 ** direction, toWorld({ x: width / 2, y: height / 2 }));
  });
}

document.querySelector('#zoom-fit').addEventListener('click', () => {
  setZoom(minZoom, start);
});
const importButton = document.querySelector('#import-save');
const saveFile = document.querySelector('#save-file');
document.querySelector('#export-save').addEventListener('click', exportSave);
importButton.addEventListener('click', () => saveFile.click());
saveFile.addEventListener('change', async () => {
  const file = saveFile.files[0];
  saveFile.value = '';
  importButton.disabled = true;
  try { await importSave(file); } finally { importButton.disabled = false; }
});
window.addEventListener('pagehide', saveWorld);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveWorld();
});

let previousFrame = performance.now();
function frame(now) {
  const dt = clamp((now - previousFrame) / 1000, 0, .05);
  previousFrame = now;
  if (skillMenu.open || codexMenu.open) {
    if (dirtyHud) updateHud();
    requestAnimationFrame(frame);
    return;
  }
  world.kineticCursor = origin;
  if (dt > 0) world.advance(dt);
  if (keyboardFireSince !== null) fireOnce(false, world.time - keyboardFireSince);
  if (gesture?.type === 'shot' && !gesture.aiming && world.time - gesture.since >= .19) {
    gesture.fired = fireOnce(false, world.time - gesture.since) || gesture.fired;
  }
  if (dirtyHud) updateHud();
  if (ui.notice.textContent && world.time >= noticeUntil) ui.notice.textContent = '';
  updateCamera(dt);
  if (hover && !gesture) Object.assign(origin, toWorld(hover));
  updateEffects(dt);
  draw();
  requestAnimationFrame(frame);
}

restoreWorld();
placeCamera();
resizeCanvas();
resetTerrain(world);
updateHud();
new ResizeObserver(resizeCanvas).observe(canvas);
requestAnimationFrame(frame);
