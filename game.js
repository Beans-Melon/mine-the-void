'use strict';

const canvas = document.querySelector('#field');
const ctx = canvas.getContext('2d', { alpha: false });
const chargeLabel = document.querySelector('#charge');
const clearedLabel = document.querySelector('#cleared');
const statusLabel = document.querySelector('#status');
const shotLabel = document.querySelector('#shot');
const pixelsLabel = document.querySelector('#pixels');
const pointsLabel = document.querySelector('#points');
const upgradeButtons = [...document.querySelectorAll('[data-upgrade]')];
const buttons = [...document.querySelectorAll('[data-mode]')];
const modes = [
  { color: '#2dffdf', cost: 0, name: 'Pulse' },
  { color: '#ff39b7', cost: 12, name: 'Nova' },
  { color: '#c5ff36', cost: 22, name: 'Phase' },
];
const width = 900;
const height = 540;
const startPosition = { x: 450, y: 506 };
const launcher = { ...startPosition };
const camera = { zoom: 1.35, x: 0, y: 0 };
const cameraFocus = { ...startPosition };
let zoomOffset = 0;
let drag = null;
const size = 15;
const columns = width / size;
const rows = height / size;
const grid = new Uint8Array(columns * rows);
const layers = new Uint8Array(grid.length);
const revealed = new Uint8Array(grid.length);
const shades = ['#7040ff', '#be46ff', '#ff39b7', '#426bff', '#20bbff', '#2dffdf'];
const layerColors = ['#ff782b', '#ff285c', '#9b36ee'];
const treasureTile = shades.length + 1;
const maxUpgradeLevel = 5;
const upgrades = { speed: 0, rate: 0, life: 0 };
const baseBallLife = 12;
const lifePerLevel = 6;
let points = 0;
const total = grid.length;
let mined, lifetimeMined, field, nextFieldAt, charge, mode, angle, nextShot, balls, sparks;

function reset() {
  Object.assign(launcher, startPosition);
  Object.assign(cameraFocus, startPosition);
  drag = null;
  zoomOffset = 0;
  camera.zoom = 1.35;
  lifetimeMined = charge = nextShot = 0;
  points = upgrades.speed = upgrades.rate = upgrades.life = 0;
  field = 1;
  angle = -Math.PI / 2;
  balls = [];
  sparks = [];
  shotLabel.textContent = '● Ready';
  select(0);
  loadField();
  updateCamera(1);
  updateUpgrades();
}

function loadField() {
  revealed.fill(0);
  for (const ball of balls) ball.contact = -1;
  mined = 0;
  nextFieldAt = null;
  const phase = (field - 1) * 1.37;
  const candidates = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const wave = Math.sin(x * .34 + y * .59 + phase) + Math.cos(y * .72 - x * .38 - phase * .6);
      const index = y * columns + x;
      grid[index] = 1 + Math.floor((x * .085 + y * .13 + wave * .4 + 6) % shades.length);
      const hardness = Math.random();
      layers[index] = 1 + Number(hardness >= .55) + Number(hardness >= .8) + Number(hardness >= .95);
      candidates.push(index);
    }
  }
  for (let i = 0; i < 3 && candidates.length; i++) {
    const choice = Math.floor(Math.random() * candidates.length);
    grid[candidates.splice(choice, 1)[0]] = treasureTile;
  }
  statusLabel.textContent = 'Field ' + field;
  updateScore();
}

function select(index) {
  mode = index;
  buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(index === i)));
}

function updateScore() {
  chargeLabel.textContent = charge;
  clearedLabel.textContent = Math.floor(mined / total * 100) + '%';
  pixelsLabel.textContent = lifetimeMined.toLocaleString();
}

function updateUpgrades() {
  pointsLabel.textContent = points;
  for (const button of upgradeButtons) {
    const level = upgrades[button.dataset.upgrade];
    const cost = level + 1;
    button.disabled = level === maxUpgradeLevel || points < cost;
    button.querySelector('small').textContent = level === maxUpgradeLevel
      ? 'Lv ' + level + ' · Max'
      : 'Lv ' + level + ' · ' + cost + (cost === 1 ? ' point' : ' points');
  }
}

function ballSpeed() {
  return 460 + upgrades.speed * 36;
}

function buyUpgrade(type) {
  const cost = upgrades[type] + 1;
  if (upgrades[type] >= maxUpgradeLevel || points < cost) return;
  const previousSpeed = ballSpeed();
  points -= cost;
  upgrades[type]++;
  if (type === 'speed') {
    const multiplier = ballSpeed() / previousSpeed;
    for (const ball of balls) {
      ball.vx *= multiplier;
      ball.vy *= multiplier;
    }
  } else if (type === 'life') {
    for (const ball of balls) ball.life += lifePerLevel;
  }
  updateUpgrades();
}

function updateCamera(blend) {
  if (drag) return;
  const target = Math.max(1, Math.min(3, 1.35 - .35 * (total ? mined / total : 0) + zoomOffset));
  camera.zoom += (target - camera.zoom) * blend;
  const viewWidth = width / camera.zoom;
  const viewHeight = height / camera.zoom;
  camera.x = Math.max(0, Math.min(width - viewWidth, cameraFocus.x - viewWidth / 2));
  camera.y = Math.max(0, Math.min(height - viewHeight, cameraFocus.y - viewHeight / 2));
}

function changeZoom(amount) {
  const automatic = 1.35 - .35 * mined / total;
  const current = Math.max(1, Math.min(3, automatic + zoomOffset));
  zoomOffset = Math.max(1, Math.min(3, current + amount)) - automatic;
  Object.assign(cameraFocus, launcher);
}

function pointerPosition(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: camera.x + (event.clientX - rect.left) * width / rect.width / camera.zoom,
    y: camera.y + (event.clientY - rect.top) * height / rect.height / camera.zoom,
  };
}

function aim(x, y) {
  if (x !== launcher.x || y !== launcher.y) angle = Math.atan2(y - launcher.y, x - launcher.x);
}

function moveLauncher(x, y) {
  launcher.x = Math.max(12, Math.min(width - 12, x));
  launcher.y = Math.max(30, Math.min(height - 12, y));
}

function fire() {
  const now = performance.now();
  if (now < nextShot) return;
  const shot = modes[mode];
  if (shot.cost > charge) {
    shotLabel.textContent = shot.name + ' needs ' + shot.cost + ' charge';
    return;
  }
  charge -= shot.cost;
  updateScore();
  nextShot = now + 135 - upgrades.rate * 12;
  const relaunch = balls.length >= 40;
  const ball = relaunch ? balls.shift() : {};
  shotLabel.textContent = relaunch ? '● Relaunched ' + shot.name : '● ' + shot.name;
  Object.assign(ball, { ...launcher, vx: Math.cos(angle) * ballSpeed(), vy: Math.sin(angle) * ballSpeed(),
    mode, color: shot.color, trail: [], contact: -1,
    life: baseBallLife + upgrades.life * lifePerLevel });
  balls.push(ball);
}

function mine(x, y, color) {
  const index = y * columns + x;
  if (x < 0 || x >= columns || y < 0 || y >= rows || !grid[index]) return;
  layers[index]--;
  if (layers[index]) {
    revealed[index] = layers[index];
    return;
  }
  revealed[index] = grid[index];
  grid[index] = 0;
  mined++;
  lifetimeMined++;
  charge++;
  if (revealed[index] === treasureTile) {
    points++;
    statusLabel.textContent = 'Field ' + field + ' · Treasure +1 point';
    updateUpgrades();
    color = '#ffe652';
  }
  for (let i = 0; i < 3; i++) {
    sparks.push({ x: (x + .5) * size, y: (y + .5) * size,
      vx: (Math.random() - .5) * 210, vy: (Math.random() - .5) * 210, life: .38, color });
  }
  if (mined === total) {
    nextFieldAt = performance.now() + 750;
    statusLabel.textContent = 'Field ' + field + ' cleared';
  }
}

function step(ball, dt) {
  const previousX = ball.x;
  const previousY = ball.y;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  if (ball.x < 5 || ball.x > width - 5) {
    ball.x = Math.max(5, Math.min(width - 5, ball.x));
    ball.vx *= -1;
  }
  if (ball.y < 5 || ball.y > height - 5) {
    ball.y = Math.max(5, Math.min(height - 5, ball.y));
    ball.vy *= -1;
  }
  const x = Math.floor(ball.x / size);
  const y = Math.floor(ball.y / size);
  const index = x >= 0 && x < columns && y >= 0 && y < rows ? y * columns + x : -1;
  if (ball.contact === index) return;
  ball.contact = index;
  if (index === -1 || !grid[index]) return;
  mine(x, y, ball.color);
  if (ball.mode === 1) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx || dy) mine(x + dx, y + dy, ball.color);
      }
    }
  }
  if (ball.mode !== 2) {
    if (Math.floor(previousX / size) !== x) ball.vx *= -1;
    else if (Math.floor(previousY / size) !== y) ball.vy *= -1;
  }
  updateScore();
}

function draw() {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);
  for (let i = 0; i < grid.length; i++) {
    const value = revealed[i];
    if (!value) continue;
    ctx.fillStyle = grid[i] ? layerColors[value - 1] : shades[value - 1] ?? '#ffe652';
    ctx.fillRect(i % columns * size, Math.floor(i / columns) * size, size - 2, size - 2);
  }
  for (const spark of sparks) {
    ctx.globalAlpha = spark.life / .38;
    ctx.fillStyle = spark.color;
    ctx.fillRect(spark.x, spark.y, 3, 3);
  }
  ctx.globalAlpha = 1;
  for (const ball of balls) {
    const opacity = Math.min(1, ball.life / 2);
    ctx.strokeStyle = ball.color;
    ctx.globalAlpha = .35 * opacity;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const point of ball.trail) ctx.lineTo(point.x, point.y);
    ctx.lineTo(ball.x, ball.y);
    ctx.stroke();
    ctx.globalAlpha = opacity;
    orb(ball.x, ball.y, 4, ball.color);
  }
  ctx.globalAlpha = 1;
  const accent = modes[mode].color;
  for (let i = 1; i <= 11; i++) {
    ctx.globalAlpha = 1 - i / 12;
    ctx.fillStyle = accent;
    ctx.fillRect(launcher.x + Math.cos(angle) * i * 10, launcher.y + Math.sin(angle) * i * 10, 2, 2);
  }
  ctx.globalAlpha = 1;
  orb(launcher.x, launcher.y, 7, accent);
  ctx.restore();
}

function orb(x, y, radius, color) {
  ctx.shadowBlur = 18;
  ctx.shadowColor = color;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(x, y, radius * .4, 0, Math.PI * 2);
  ctx.fill();
}

let previous = performance.now();
function frame(now) {
  const dt = Math.min(.035, (now - previous) / 1000);
  previous = now;
  if (nextFieldAt !== null && now >= nextFieldAt) {
    field++;
    loadField();
  }
  for (const ball of balls) {
    ball.trail.push({ x: ball.x, y: ball.y });
    if (ball.trail.length > 7) ball.trail.shift();
    const activeTime = Math.min(dt, ball.life);
    const steps = Math.max(1, Math.ceil(activeTime / .008));
    for (let i = 0; i < steps; i++) step(ball, activeTime / steps);
    ball.life -= activeTime;
  }
  balls = balls.filter(ball => ball.life > 0);
  for (const spark of sparks) {
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    spark.life -= dt;
  }
  sparks = sparks.filter(spark => spark.life > 0);
  updateCamera(1 - Math.exp(-dt * 7));
  draw();
  requestAnimationFrame(frame);
}

buttons.forEach((button, index) => button.addEventListener('click', () => select(index)));
upgradeButtons.forEach(button => button.addEventListener('click', () => buyUpgrade(button.dataset.upgrade)));
document.querySelector('#reset').addEventListener('click', reset);
document.querySelector('#zoom-in').addEventListener('click', () => changeZoom(.25));
document.querySelector('#zoom-out').addEventListener('click', () => changeZoom(-.25));
canvas.addEventListener('wheel', event => {
  if (!event.deltaY || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  changeZoom(event.deltaY < 0 ? .15 : -.15);
}, { passive: false });
function aimFromDrag(event) {
  if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return;
  const { x, y } = pointerPosition(event);
  aim(x, y);
}

canvas.addEventListener('pointermove', event => {
  if (drag) {
    if (event.pointerId === drag.id) aimFromDrag(event);
  } else if (event.pointerType === 'mouse') {
    Object.assign(launcher, pointerPosition(event));
  }
});
canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0 || drag) return;
  Object.assign(launcher, pointerPosition(event));
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointerup', event => {
  if (drag?.id !== event.pointerId) return;
  aimFromDrag(event);
  drag = null;
  fire();
});
canvas.addEventListener('lostpointercapture', event => {
  if (drag?.id === event.pointerId) drag = null;
});
const movement = { w: [0, -14], a: [-14, 0], s: [0, 14], d: [14, 0] };
canvas.addEventListener('keydown', event => {
  if (drag) return;
  const direction = movement[event.key.toLowerCase()];
  if (direction) {
    event.preventDefault();
    moveLauncher(launcher.x + direction[0], launcher.y + direction[1]);
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    angle += event.key === 'ArrowLeft' ? -.09 : .09;
  } else if (event.key === ' ') {
    event.preventDefault();
    fire();
  }
});
reset();
requestAnimationFrame(frame);
