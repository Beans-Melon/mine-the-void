'use strict';

const canvas = document.querySelector('#field');
const context = canvas.getContext('2d', { alpha: false });
const { width: worldWidth, height: worldHeight, columns, rows, tile } = WORLD;
const width = 900;
const height = 540;
const minZoom = width / worldWidth;
const maxZoom = 6;
const start = { x: worldWidth / 2, y: worldHeight / 2 };
const terrain = document.createElement('canvas');
terrain.width = columns;
terrain.height = rows;
const tiles = terrain.getContext('2d', { alpha: false });
const terrainImage = tiles.createImageData(columns, rows);
let tileLeft = columns, tileTop = rows, tileRight = -1, tileBottom = -1;
const ui = Object.fromEntries(['cleared', 'percent', 'pixel-count', 'treasure-count',
  'charge', 'points', 'notice', 'save-status'].map(id => [id, document.getElementById(id)]));
const shotButtons = [...document.querySelectorAll('.shots [data-mode]')];
// Keep physics IDs stable while following the displayed order for all controls.
const shotOrder = shotButtons.map(button => Number(button.dataset.mode));
const guide = document.getElementById('how-to-play');
function showGuide() {
  document.getElementById('start-mining').textContent = hasProgress ? 'Continue mining' : 'Start mining';
  guide.showModal();
}
guide.addEventListener('close', () => canvas.focus({preventScroll:true}));
const audio = new MineAudio();
const kineticEffects = [];
const turretButton = document.querySelector('#toggle-turrets');
const repairButton=document.getElementById('repair-turret');
let repairMode=false;
let turretMode = false;
let movingShield=null;
let building = false;
const buildButton=document.getElementById('fortify');
const homeButton=document.getElementById('home-hp');
const rivalButton=document.getElementById('rival-hp');
const homeCoreSprite = new Image();
homeCoreSprite.src = 'assets/homebase-core.webp';
const rivalCoreSprite = new Image();
rivalCoreSprite.src = 'assets/rival-core.webp';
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
let nextHudUpdate = 0;
let muzzleUntil = 0, wingUntil = 0, lastPing = -1, lastMotion = null;
let muzzleColor = '#E0FFFF';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let lastHudCharge = 0;
let noticeUntil = 0;
const enemyAlert=document.getElementById('enemy-alert');
let alertUntil=0, detections=0, nextAlarm=0;
let aspectScale = 1;
let canvasCssScale = 1;

function showNotice(message, duration = 1.4, relic = false) {
  ui.notice.classList.toggle('relic-toast', relic);
  ui.notice.textContent = message;
  noticeUntil = world.time + duration;
}

function graphite(color) {
  const value = 27 + Math.round(((color >> 16) + ((color >> 8) & 255) + (color & 255)) / 11);
  return (value << 16) | ((value + 3) << 8) | (value + 8);
}

function writeTerrainPixel(state, index) {
  const health = state.health[index];
  const color = state.drops.has(index) ? 0xffd166 : health ? damagePalette[Math.round(100 * (1 - health / state.maxHealth[index]))]
    : state.specialType[index] === TILE_TYPE.PRISM ? 0x185f50 : graphite(state.tileColors[index]);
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
  if (!saveTimer) saveTimer = setTimeout(saveWorld, 4000);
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
  if(event==='cargo') {
    dirtyHud=true;
    paintTile(world,data.index%columns,Math.floor(data.index/columns));
    if(data.banked) {
      world.depositUntil=world.time+.32;
      burst((data.index%columns+.5)*tile,(Math.floor(data.index/columns)+.5)*tile,GOLD,5);
    }
    scheduleSave();
    return;
  }
  if(event==='clash') {
    burst(data.x,data.y,'#fff',8);
    burst(data.x,data.y,'#ff3b30',7);
    return;
  }
  if(event==='defense') {
    dirtyHud=true;
    nextHudUpdate=0;
    const {kind,index}=data;
    const x=(index%columns+.5)*tile, y=(Math.floor(index/columns)+.5)*tile;
    const destroyed=kind==='destroyed'||kind==='jackpot'||kind==='rival-destroyed'||kind==='rival-jackpot';
    const rivalReboot=kind==='rival-reboot';
    const reboot=kind==='reboot';
    const hostile=destroyed||rivalReboot||['awake','damage','lost','strike','rival-shield-down'].includes(kind);
    burst(x,y,kind==='heal'?'#2ee59d':rivalReboot?'#c77dff':hostile?'#ff3b30':'#38f6ff',rivalReboot?36:destroyed?24:kind==='heal'?3:7);
    if(destroyed||rivalReboot) burst(x,y,GOLD,rivalReboot?32:20);
    if(reboot||rivalReboot||kind==='deploy'||kind==='rival-deploy') rings.push({x,y,event:rivalReboot?'nova':'capacitor',radius:reboot||rivalReboot?10:2,duration:.6,life:.6});
    if(reboot) showNotice('Reboot · Kept '+Math.round(world.stats.defense.rebootRetention*100)+'% Charge and 50% Blocks',3);
    if(rivalReboot) {
      const pts=data.points||3;
      enemyAlert.hidden=false;
      enemyAlert.style.background='#1a0726';
      enemyAlert.style.borderColor='#c77dff';
      enemyAlert.style.color='#f3d5ff';
      alertUntil=world.time+4.5;
      enemyAlert.textContent='★ RIVAL CITADEL BREACHED · Plundered +'+data.blocks+' Blocks, +'+data.charge+' Charge & +'+pts+' Points!';
      showNotice('Rival Citadel rebooting (15s) · +'+pts+' Upgrade Points!',4,true);
    }
    if(kind==='awake' || destroyed) {
      enemyAlert.hidden=false;
      enemyAlert.style.background=destroyed?'#021d14':'#200605';
      enemyAlert.style.borderColor=destroyed?'#2ee59d':'#ff5538';
      enemyAlert.style.color=destroyed?'#84ffcd':'#ffac86';
    }
    if(kind==='awake') {
      if(world.time>=nextAlarm && !audio.muted && audio.context?.state==='running') {
        audio.tone(660,880,.18,.14,'triangle');
        audio.tone(880,660,.21,.14,'triangle',.22);
        nextAlarm=world.time+.8;
      }
      detections=world.time<alertUntil?detections+1:1;
      alertUntil=world.time+3.5;
      enemyAlert.textContent='⚠ ENEMY DETECTED'+(detections>1?' ×'+detections:'')+' · '+(index%columns+1)+', '+(Math.floor(index/columns)+1);
    }
    if(destroyed) {
      detections=0;
      alertUntil=world.time+2.5;
      const isRival=kind.startsWith('rival-');
      const gotPoint=kind.endsWith('jackpot');
      enemyAlert.textContent=isRival?'Rival Turret Destroyed':'Enemy Neutralized';
      showNotice((isRival?'+30 Charge · +25 Blocks':'+25 Charge · +20 Blocks')+(gotPoint?' · +1 point':''),2);
    }
    if(kind==='lost') showNotice('Defense destroyed');
    if(reboot||rivalReboot||destroyed) audio.play('mine-blast',{depth:rivalReboot?4:1},world.found);
    scheduleSave();
    return;
  }
  if (event === 'shot') {
    muzzleUntil = world.time + .14;
    muzzleColor=data.cluster?'#FFD166':data.mode===0?'#E0FFFF':SHOTS[data.mode].color;
    if (data.scatter) wingUntil=world.time+.13;
  }
  if (event === 'shot' || event === 'world' || event === 'upgrade' || event === 'respec' || event === 'turret' || data?.treasure) nextHudUpdate = 0;
  if (event === 'kinetic-fx') {
    if (data.kind==='ballistic-crit' && world.time-lastPing>.08) {
      lastPing=world.time;
      audio.play('prism',data,world.found);
    }
    if (kineticEffects.length < 72) kineticEffects.push({ ...data, remaining: data.kind === 'echo' ? .3 : .38 });
    return;
  }
  if (event === 'world') {
    kineticEffects.length=0;
    muzzleUntil=wingUntil=0;
    dirtyHud=true;
  }
  if ((event === 'hit' && (!data.health || world.charge !== lastHudCharge)) || event === 'world' ||
      event === 'upgrade' || event === 'respec' || event === 'shot') dirtyHud = true;
  const visible = !data || !Number.isInteger(data.col) || isVisible((data.col + .5) * tile, (data.row + .5) * tile, 20);
  // Keep treasure and launch cues, silence repeated impact and rebound sounds.
  if (data?.treasure || event === 'relic' || event === 'mine-blast' ||
      (visible && !['hit','ricochet','nova'].includes(event))) audio.play(event, data, world.found);
  if (event === 'world') {
    alertUntil=nextAlarm=detections=0; enemyAlert.hidden=true;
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
  } else if (event === 'milestone') {
    dirtyHud = true;
    const unlock = TURRET_UNLOCKS.includes(data.cleared) ? ' · Turret unlocked' : '';
    showNotice(number.format(data.cleared) + ' mined · +' + data.reward + ' points' + unlock, 4, true);
    burst(camera.focusX, camera.focusY, GOLD, 20);
  } else if (event === 'complete') {
    burst(camera.focusX, camera.focusY, GOLD, 32);
    setZoom(minZoom, start);
    showNotice('World cleared · 216,000 tiles · +10 points', 10, true);
    saveWorld();
  } else if (event === 'nova' || event === 'singularity' || event === 'jackpot' || event === 'mine-blast' || event === 'prism') {
    if (visible && rings.length < 24) {
      const duration = event === 'nova' ? (world.stats.reaction ? .45 : .22) : .4;
      const radius = data.radius ?? 3;
      rings.push({ x: (data.col + .5) * tile, y: (data.row + .5) * tile, life: duration, duration, radius, event, cross:data.cross, needles:data.needles, fragment:data.fragment });
      if(event==='nova') {
        const a=world.stats.arsenal;
        burst((data.col+.5)*tile,(data.row+.5)*tile,a.thermobaric_payload?'#FF99CC':'#FF47A3',Math.min(20,2+a.thermobaric_payload+a.infinite_ordnance));
      }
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
        showNotice(data.goldValue === 4 ? 'Rare vault · +4 points' : data.goldValue === 2 ? 'Vault core +2 upgrade points' : 'Treasure +1 upgrade point');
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
  if (!Number.isFinite(world.shotCost(next))) {
    if(report) showNotice('Unlock Cluster Sub-Munitions in Arsenal');
    return false;
  }
  if (world.shotCost(next) > world.charge) {
    if (report) showNotice(SHOTS[next].name + ' needs ' + world.shotCost(next) + ' charge');
    return false;
  }
  if (turretMode) toggleTurretMode(building,repairMode);
  mode = next;
  nextHudUpdate = 0;
  dirtyHud = true;
  return true;
}

function cycleMode(direction) {
  for (let offset = 1; offset <= SHOTS.length; offset++) {
    if (setMode(shotOrder[(shotOrder.indexOf(mode) + offset * direction + shotOrder.length) % shotOrder.length])) break;
  }
}

function updateHud() {
  ui.cleared.value = world.cleared;
  document.getElementById('life-bonus').textContent = world.explorationLife ? ' · Life +'+world.explorationLife+'s' : '';
  ui.percent.textContent = (Math.floor(world.cleared * 10000 / CELL_COUNT) / 100) + '%';
  ui['pixel-count'].textContent = number.format(world.cleared) + ' / ' + number.format(CELL_COUNT);
  ui['treasure-count'].textContent = world.found + '/' + world.treasures.size;
  ui.charge.textContent = number.format(world.charge);
  lastHudCharge = world.charge;
  const cargo=document.getElementById('cargo');
  cargo.hidden=!(world.pendingBlocks || world.pendingCharge);
  cargo.textContent='Unbanked · '+number.format(world.pendingBlocks)+' Blocks · '+number.format(world.pendingCharge)+' Charge';
  document.getElementById('blocks').textContent=number.format(world.minedBlocks);
  document.getElementById('deployment').hidden=!!world.homeBase;
  homeButton.disabled=buildButton.disabled=turretButton.disabled=repairButton.disabled=!world.homeBase;
  homeButton.textContent=world.homeBase ? Math.ceil(world.homeBase.hp)+'/'+world.homeBase.maxHp : '—';
  if(rivalButton) {
    const rv=world.rival;
    rivalButton.disabled=!rv?.base;
    if(!rv?.base) {
      rivalButton.textContent='—';
    } else if(world.time < rv.rebootUntil) {
      rivalButton.textContent='REBOOT '+Math.ceil(rv.rebootUntil-world.time)+'s';
    } else {
      rivalButton.textContent=Math.ceil(rv.base.hp)+'/'+rv.base.maxHp;
    }
    rivalButton.title=rv?.base
      ? 'Scout Rival Void Citadel · '+world.rivalCombatTurretCount+'/'+world.rivalTurretLimit+' turrets · '+rv.fields.size+' shields · '+rv.skillSpent+' skill pts · '+number.format(rv.cleared)+' tiles mined'
      : 'Deploys across the map after HomeBase';
  }
  buildButton.textContent='Fortify · '+world.fieldCost;
  repairButton.textContent='✚ '+REPAIR_COST;
  const defense=world.stats.defense;
  homeButton.title='Center on HomeBase · '+(100*defense.baseReduction).toFixed(1)+'% damage reduction';
  buildButton.title='B · Shield '+world.fieldCost+' Blocks · '+(100*defense.shieldReduction).toFixed(1)+'% damage reduction · Upgrades cost 10–50 Blocks';
  turretButton.title='T · '+world.turretBuildCost+' Blocks · '+(2/(defense.turretRate*world.stats.fireRate)).toFixed(2)+' s between volleys · '+(1+defense.fan)+' barrels';
  ui.points.textContent = number.format(world.points);
  turretButton.textContent = 'Turrets ' + world.combatTurretCount + '/' + world.turretLimit;
  document.getElementById('objective').textContent = world.cleared === CELL_COUNT ? 'World cleared' : world.nextUnlock ? number.format(world.nextUnlock - world.cleared) + ' tiles to next turret' : number.format(CELL_COUNT - world.cleared) + ' tiles remaining';
  ui.points.classList.toggle('ready', world.points > 0);
  if (mode===4 && !world.stats.arsenal.cluster_sub_munitions) mode=0;
  shotButtons.forEach(button => {
    const index = Number(button.dataset.mode);
    const cost = world.shotCost(index);
    button.hidden = !Number.isFinite(cost);
    button.disabled = world.charge < cost;
    if (button.hidden) return;
    button.classList.toggle('discounted',(index===1 && cost<25) || (index===2 && cost<50) || (index===3 && cost<10) || (index===4 && cost<60));
    button.classList.toggle('vented',index===1 && world.freeNova);
    button.querySelector('small').textContent = cost ? cost + ' Charge' : 'Free';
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

const reactorGlow=makeOrb("#ffbc32");
const rivalReactorGlow=makeOrb("#ff2e63");
const orbs = SHOTS.map(shot => makeOrb(shot.color));

// Internal order: Pulse, Nova, Phase, Tachyon, Cluster. Stay below 3 Hz at max cadence.
const glowHz = [1.2, .8, 1.6, 2.2, 1.4];
function shotGlowHz(mode, level) {
  const base = glowHz[mode];
  return base + (3.6 - base) * .5 * level / TURRET_LIMITS.cadence;
}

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
  // Keep every projectile at the same apparent size at every camera zoom.
  const radius = 5 * screenUnit;
  const hz = shotGlowHz(ball.mode, ball.turretCadence);
  ctx.globalAlpha = opacity * (reducedMotion.matches ? 1 : .79 + .21*Math.cos(2*Math.PI*hz*world.time));
  ctx.drawImage(orbs[ball.mode], ball.x-radius, ball.y-radius, radius*2, radius*2);
  ctx.globalAlpha = opacity;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(ball.x,ball.y,1.25*screenUnit,0,2*Math.PI);
  ctx.fill();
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
  const crackRatio = world.unlockedRelics.has('obsidian_lens') ? .55 : .35;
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
      const maxHp = world.maxHealth[index];
      const active = type === TILE_TYPE.PRISM && !health;
      const facet = type === TILE_TYPE.VAULT_WALL && health > 0 && health < maxHp;
      if (!active && !facet && (!health || health > maxHp * crackRatio || health === maxHp)) continue;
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

function drawBallistics(ctx,u) {
  const b=world.stats.ballistics, t=world.time;
  const motion=reducedMotion.matches?0:t;
  ctx.save();
  ctx.strokeStyle='#e0ffff';
  ctx.fillStyle='#e0ffff';
  ctx.lineWidth=1.2*u;
  if (b.crossfire_link && world.drones.length>1) {
    ctx.beginPath();
    for (const d of world.drones) ctx.lineTo(d.x,d.y);
    ctx.closePath();
    ctx.stroke();
  }
  for (const d of world.drones) {
    ctx.save();
    ctx.translate(d.x,d.y);
    ctx.rotate(motion*3);
    if (b.drone_overclock) {
      ctx.beginPath();
      ctx.ellipse(0,0,9*u,4*u,0,0,Math.PI*2);
      ctx.stroke();
    }
    ctx.rotate(Math.PI/4-motion*3);
    ctx.strokeRect(-3*u,-3*u,6*u,6*u);
    if (d.flash>t) ctx.drawImage(orbs[0],-11*u,-11*u,22*u,22*u);
    ctx.restore();
  }
  if (!world.canLaunch(origin) || turretMode) { ctx.restore(); return; }
  ctx.translate(origin.x,origin.y);
  const held=keyboardFireSince ?? (gesture?.type==='shot' && !gesture.aiming ? gesture.since : t);
  const spool=Math.min(1,(t-held)/2.5)*b.spool_up_capacitor/5;
  if (b.spool_up_capacitor || b.ballistic_frenzy) {
    ctx.globalAlpha=.4+.6*spool;
    const r=(11+(b.ballistic_frenzy?Math.sin(motion*(5+world.balls.length*.06))*2:0))*u;
    for (let i=0;i<3;i++) {
      const a=i*Math.PI*2/3+motion*2+(reducedMotion.matches?0:(t-held)*spool*5);
      ctx.beginPath();
      ctx.arc(0,0,r,a,a+1.45);
      ctx.stroke();
    }
  }
  if (b.magazine_compression) {
    const r=(24-17*clamp((t-world.lastTrigger)/1.5,0,1))*u;
    for(let i=0;i<6;i++) {
      const a=motion+i*Math.PI/3;
      ctx.fillRect(Math.cos(a)*r,Math.sin(a)*r,2*u,2*u);
    }
  }
  if (b.burst_chamber) {
    for(let i=0;i<3;i++) {
      ctx.globalAlpha=world.bursts.length===2-i || world.triggerCount%6>=2*i+1?1:.2;
      ctx.fillRect((i*5-6)*u,-17*u,3*u,3*u);
    }
  }
  if (wingUntil>t) {
    ctx.globalAlpha=.9;
    ctx.rotate(angle);
    for(const sign of [-1,1]) {
      ctx.beginPath();
      ctx.moveTo(7*u,sign*3*u);
      ctx.lineTo(20*u,sign*8*u);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawKineticEffects(ctx, screenUnit) {
  ctx.globalCompositeOperation = 'lighter';
  for (const fx of kineticEffects) {
    const progress = 1 - fx.remaining / (fx.kind === 'echo' ? .3 : .38);
    const x = fx.kind === 'echo' ? fx.x : (fx.col + .5) * tile;
    const y = fx.kind === 'echo' ? fx.y : (fx.row + .5) * tile;
    if(fx.kind==='bullet') {
      const t=Math.min(1,progress*3);
      if(t>=1) continue;
      const dx=x-fx.x, dy=y-fx.y, tail=Math.max(0,t-.38);
      ctx.globalAlpha=1-t*.55;
      ctx.strokeStyle=SHOTS[fx.target].color;
      ctx.lineWidth=1.3*screenUnit;
      ctx.beginPath();
      ctx.moveTo(fx.x+dx*tail,fx.y+dy*tail);
      ctx.lineTo(fx.x+dx*t,fx.y+dy*t);
      ctx.stroke();
      ctx.fillStyle='#fff';
      ctx.fillRect(fx.x+dx*t-screenUnit,fx.y+dy*t-screenUnit,2*screenUnit,2*screenUnit);
      continue;
    }
    const size = screenUnit * (6 + 16 * progress);
    ctx.strokeStyle = fx.kind === 'gold' || fx.kind === 'crit' ? '#ffd166' : '#38f6ff';
    ctx.globalAlpha = .8 * (1 - progress);
    ctx.lineWidth = 1.3 * screenUnit;
    ctx.beginPath();
    if(fx.kind==='armor') {
      ctx.strokeStyle='#fff';
      for(const sign of [-1,1]){
        ctx.moveTo(x-size,y-sign*size);
        ctx.lineTo(x+size,y+sign*size);
      }
    } else if(fx.kind==='breach') {
      ctx.strokeStyle=GOLD;
      ctx.moveTo(fx.x,fx.y);
      ctx.lineTo(x,y);
    } else if (fx.kind==='arc') {
      ctx.moveTo(fx.x,fx.y);
      for (let i=1;i<=4;i++) ctx.lineTo(fx.x+(x-fx.x)*i/4,fx.y+(y-fx.y)*i/4+(i===4?0:(i%2?3:-3)*screenUnit));
    } else if (fx.kind==='ballistic-crit' || fx.kind==='spark') {
      ctx.strokeStyle='#fff';
      const length=size*(fx.kind==='spark'?.35+Math.min(.4,world.stats.ballistics.infinite_swarm*.02):1);
      for(let i=0;i<8;i++) {
        const r=length*(i%2?.15:1);
        ctx.lineTo(x+Math.cos(i*Math.PI/4)*r,y+Math.sin(i*Math.PI/4)*r);
      }
      ctx.closePath();
    } else if (fx.kind === 'wake' || fx.kind === 'gold') {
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

const hostileSprite = makeOrb('#ff3b30');

// Reinforcement follows capacity, so taking damage never hides a wall's tier.
const shieldTiers=['#38F6FF','#579AFF','#A581FF','#FF70CD','#55FF97','#F1FFFF']
  .map((color,i)=>({color,fill:color+['38','50','62','72','82','94'][i]}));
const rivalShieldTiers=['#FF4D6D','#FF758F','#C77DFF','#9D4EDD','#FF9E00','#FFE5EC']
  .map((color,i)=>({color,fill:color+['38','50','62','72','82','94'][i]}));
function shieldTier(t) {
  const step=Math.max(1, Math.round(WALL_STEP*(t.appliedScale||1)));
  return clamp(Math.round((t.maxHp-t.baseHp)/step),0,shieldTiers.length-1);
}

function repairRange(ctx,x,y) {
  ctx.save();
  ctx.strokeStyle='#2ee59dbb';
  ctx.fillStyle='#2ee59d16';
  ctx.lineWidth=.7;
  ctx.beginPath();
  ctx.arc(x,y,1.5*tile,0,Math.PI*2);
  ctx.fill();ctx.stroke();
  ctx.restore();
}

function drawLink(ctx,x,y,r) {
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(Math.PI/4);
  ctx.fillStyle='#251805';
  ctx.fillRect(-r-1,-r-1,2*r+2,2*r+2);
  ctx.fillStyle=GOLD;
  ctx.fillRect(-r,-r,2*r,2*r);
  ctx.restore();
}

function drawDefense(ctx,u) {
  ctx.save();
  const cyan='#38f6ff', red='#ff3b30', amber='#ff6b00';
  const pulse=reducedMotion.matches ? .8 : .75+.25*Math.sin(world.time*6);
  const circle=(x,y,r,portion=1)=>{
    ctx.beginPath();
    ctx.arc(x,y,r,-Math.PI/2,Math.PI*(2*portion-.5));
    ctx.stroke();
  };
  const integrity=(t,r,color)=>{
    ctx.lineWidth=2*u;
    ctx.strokeStyle='#142330';
    circle(t.x,t.y,r);
    ctx.strokeStyle=t.hp/t.maxHp<.3?amber:color;
    circle(t.x,t.y,r,t.hp/t.maxHp);
  };
  for(const blocks of [world.fields,world.barriers,world.rival.fields]) for(const t of blocks.values()) {
    if(!isVisible(t.x,t.y,tile)) continue;
    const ally=blocks===world.fields;
    const isRivalField=blocks===world.rival.fields;
    const tier=ally?shieldTiers[shieldTier(t)]:isRivalField?rivalShieldTiers[shieldTier(t)]:null;
    ctx.fillStyle=tier?tier.fill:'#732900';
    ctx.strokeStyle=t.index===movingShield?'#fff':tier?tier.color:amber;
    ctx.lineWidth=Math.min(2,u);
    ctx.fillRect(t.x-7,t.y-7,14,14);
    ctx.strokeRect(t.x-7,t.y-7,14,14);
    ctx.beginPath();
    for(const line of [-3,3]) {
      ctx.moveTo(t.x+line,t.y-6); ctx.lineTo(t.x+line,t.y+6);
      ctx.moveTo(t.x-6,t.y+line); ctx.lineTo(t.x+6,t.y+line);
    }
    ctx.globalAlpha=.45;
    ctx.stroke();
    ctx.globalAlpha=1;
    if(ally || isRivalField) {
      ctx.fillStyle='#04111e';
      ctx.fillRect(t.x-7,t.y+5,14,2);
    }
    ctx.fillStyle=tier?tier.color:amber;
    ctx.fillRect(t.x-7,t.y+5,14*clamp(t.hp/t.maxHp,0,1),2);
    if(ally && world.isLinkedStructure(t.index)) drawLink(ctx,t.x,t.y,Math.min(2.6,2*u));
    else if(isRivalField && world.isRivalDropOff(t.index)) {
      ctx.save();
      ctx.translate(t.x,t.y);
      ctx.rotate(Math.PI/4);
      ctx.fillStyle='#c77dff';
      const rr=Math.min(2.4,1.9*u);
      ctx.fillRect(-rr,-rr,2*rr,2*rr);
      ctx.restore();
    }
  }
  const sonar=world.stats.sonarRadius*tile;
  for(const t of world.enemies.values()) {
    if(t.buried && world.health[t.index]>=8*HP_UNITS &&
       (!sonar || Math.abs(origin.x-t.x)>sonar || Math.abs(origin.y-t.y)>sonar)) continue;
    if(!isVisible(t.x,t.y,24*u)) continue;
    ctx.strokeStyle=red;
    ctx.lineWidth=1.5*u;
    if(t.buried) {
      if(sonar && Math.hypot(origin.x-t.x,origin.y-t.y)<=sonar) {
        ctx.globalAlpha=pulse;
        circle(t.x,t.y,(8+(reducedMotion.matches?0:world.time%1.2*10))*u);
      } else if(world.health[t.index]>=8*HP_UNITS) continue;
      ctx.globalAlpha=pulse;
      circle(t.x,t.y,5);
      ctx.beginPath();
      ctx.moveTo(t.x-7,t.y); ctx.lineTo(t.x+7,t.y);
      ctx.moveTo(t.x,t.y-7); ctx.lineTo(t.x,t.y+7);
      ctx.stroke();
      ctx.globalAlpha=1;
      continue;
    }
    ctx.drawImage(hostileSprite,t.x-16*u,t.y-16*u,32*u,32*u);
    ctx.fillStyle='#460b03';
    ctx.beginPath();
    ctx.moveTo(t.x-7*u,t.y-5*u); ctx.lineTo(t.x+7*u,t.y-5*u); ctx.lineTo(t.x,t.y+8*u);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle=amber;
    ctx.lineWidth=3*u;
    ctx.beginPath(); ctx.moveTo(t.x,t.y);
    ctx.lineTo(t.x+Math.cos(t.angle)*14*u,t.y+Math.sin(t.angle)*14*u);
    ctx.stroke();
    if(world.time>=t.fortifyAt) circle(t.x,t.y,16*u,(world.time-t.fortifyAt)/1.5);
    if(world.guardingWall(t.index)) {
      ctx.strokeStyle=amber;
      ctx.lineWidth=1.5*u;
      ctx.setLineDash([3*u,2*u]);
      circle(t.x,t.y,13*u);
      ctx.setLineDash([]);
    }
    integrity(t,10*u,red);
  }
  for(const b of world.hostiles) if(b.life>0) {
    ctx.drawImage(hostileSprite,b.x-10*u,b.y-10*u,20*u,20*u);
    ctx.fillStyle=red;
    ctx.fillRect(b.x-2*u,b.y-2*u,4*u,4*u);
  }
  const rv=world.rival;
  if(rv.base && isVisible(rv.base.x,rv.base.y,40*u)) {
    const rb=rv.base;
    const stunned=world.time<rv.rebootUntil;
    const beat=reducedMotion.matches?.65:.5+.5*Math.sin(world.time*4.2);
    const glow=(22+7*beat)*u;
    ctx.globalAlpha=stunned?.38:1;
    ctx.drawImage(rivalReactorGlow,rb.x-glow,rb.y-glow,2*glow,2*glow);
    if(rivalCoreSprite.complete && rivalCoreSprite.naturalWidth) {
      const sz=34*u;
      ctx.drawImage(rivalCoreSprite,rb.x-sz/2,rb.y-sz/2,sz,sz);
    } else {
      ctx.strokeStyle='#ff4d6d';
      ctx.lineWidth=1.6*u;
      ctx.fillStyle='#2a0614';
      ctx.beginPath();
      for(let i=0;i<6;i++) {
        const a=i*Math.PI/3;
        ctx.lineTo(rb.x+Math.cos(a)*12*u,rb.y+Math.sin(a)*12*u);
      }
      ctx.closePath();ctx.fill();ctx.stroke();
    }
    ctx.globalAlpha=1;
    if(stunned) {
      ctx.strokeStyle='#c77dff';
      ctx.lineWidth=2.2*u;
      circle(rb.x,rb.y,19*u,1-(rv.rebootUntil-world.time)/15);
    }
    integrity(rb,17.5*u,'#ff4d6d');
  }
  if(rv.cursor && rv.base && world.time>=rv.rebootUntil && isVisible(rv.cursor.x,rv.cursor.y,24*u)) {
    ctx.save();
    ctx.globalAlpha=.65*pulse;
    ctx.strokeStyle='#ff4d6d';
    ctx.lineWidth=1.3*u;
    circle(rv.cursor.x,rv.cursor.y,7.5*u);
    ctx.beginPath();
    ctx.moveTo(rv.cursor.x+Math.cos(rv.aim)*5*u, rv.cursor.y+Math.sin(rv.aim)*5*u);
    ctx.lineTo(rv.cursor.x+Math.cos(rv.aim)*15*u, rv.cursor.y+Math.sin(rv.aim)*15*u);
    ctx.stroke();
    ctx.restore();
  }
  for(const rt of rv.turrets.values()) {
    if(!isVisible(rt.x,rt.y,24*u)) continue;
    const m=7*u;
    if(rt.repair) {
      ctx.save();
      ctx.strokeStyle='#ff70a666';
      ctx.fillStyle='#ff70a612';
      ctx.lineWidth=.7;
      ctx.beginPath();ctx.arc(rt.x,rt.y,1.5*tile,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.translate(rt.x,rt.y);
      ctx.scale(m,m);
      ctx.fillStyle='#2b081c';
      ctx.strokeStyle='#ff70a6';
      ctx.lineWidth=.18;
      ctx.beginPath();ctx.arc(0,0,1,0,2*Math.PI);ctx.fill();ctx.stroke();
      ctx.fillStyle='#ffb3d1';
      ctx.fillRect(-.6,-.18,1.2,.36);
      ctx.fillRect(-.18,-.6,.36,1.2);
      ctx.restore();
    } else {
      ctx.fillStyle='#260714';
      ctx.strokeStyle=SHOTS[rt.mode].color;
      ctx.lineWidth=1.6*u;
      ctx.beginPath();
      for(let i=0;i<6;i++) {
        const a=i*Math.PI/3;
        ctx.lineTo(rt.x+Math.cos(a)*m,rt.y+Math.sin(a)*m);
      }
      ctx.closePath();ctx.fill();ctx.stroke();
      ctx.strokeStyle='#ff4d6d';
      ctx.lineWidth=2.0*u;
      ctx.beginPath();
      const rFan=rt.mode===0 ? rv.stats.defense.fan : 0;
      for(let i=0;i<=rFan;i++) {
        const off=i===0 ? 0 : i===2 || (rFan===1 && rt.volleys%2) ? -.12 : .12;
        const a=rt.angle+off;
        ctx.moveTo(rt.x,rt.y);
        ctx.lineTo(rt.x+Math.cos(a)*m*1.75,rt.y+Math.sin(a)*m*1.75);
      }
      ctx.stroke();
    }
    if(world.isRivalLinkedStructure(rt.index)) {
      ctx.save();
      ctx.translate(rt.x,rt.y);
      ctx.rotate(Math.PI/4);
      ctx.fillStyle='#c77dff';
      const rr=Math.min(2.3,1.8*u);
      ctx.fillRect(-rr,-rr,2*rr,2*rr);
      ctx.restore();
    }
    if(rt.hp<rt.maxHp) integrity(rt,10*u,'#ff4d6d');
  }
  const h=world.homeBase;
  if(h) {
    if(world.stats.defense.slow && (world.hostiles.length || rv.balls.length)) {
      ctx.save();
      ctx.strokeStyle=GOLD;
      ctx.globalAlpha=.28*pulse;
      ctx.lineWidth=1.5*u;
      ctx.setLineDash([4*u,5*u]);
      circle(h.x,h.y,7*tile);
      ctx.restore();
    }
    const beat=reducedMotion.matches?.65:.5+.5*Math.sin(world.time*3.8);
    const glow=(21+7*beat)*u;
    ctx.drawImage(reactorGlow,h.x-glow,h.y-glow,2*glow,2*glow);
    if(homeCoreSprite.complete && homeCoreSprite.naturalWidth) {
      const sz=33*u;
      ctx.drawImage(homeCoreSprite,h.x-sz/2,h.y-sz/2,sz,sz);
    } else {
      ctx.strokeStyle='#ffe49e';
      ctx.lineWidth=1.5*u;
      ctx.fillStyle='#391f03';
      ctx.beginPath();
      for(let i=0;i<8;i++) {
        const a=(i+.5)*Math.PI/4;
        ctx.lineTo(h.x+Math.cos(a)*10*u,h.y+Math.sin(a)*10*u);
      }
      ctx.closePath();ctx.fill();ctx.stroke();
      const core=(7+3*beat)*u;
      ctx.drawImage(reactorGlow,h.x-core,h.y-core,2*core,2*core);
    }
    integrity(h,17*u,GOLD);
    if(world.depositUntil>world.time && !reducedMotion.matches) {
      const fade=(world.depositUntil-world.time)/.32;
      ctx.globalAlpha=fade;
      ctx.strokeStyle=GOLD;
      circle(h.x,h.y,(23-12*fade)*u);
      ctx.globalAlpha=1;
    }
    for(const t of world.turrets.values()) if(t.hp<t.maxHp) integrity(t,10*u,cyan);
  } else {
    ctx.globalAlpha=pulse;
    ctx.strokeStyle=cyan;
    ctx.lineWidth=1.6*u;
    circle(origin.x,origin.y,(10+4*pulse)*u);
  }
  ctx.restore();
}

const visibleBalls = [];
function draw() {
  const ctx = context;
  flushTerrain();
  const impact = kineticEffects.find(fx => (fx.kind === 'juggernaut'||fx.kind==='armor') && fx.remaining > .28);
  const shake = impact && !reducedMotion.matches ? Math.sin(world.time * 116) * (impact.remaining - .28) * 9 : 0;
  ctx.setTransform(aspectScale, 0, 0, aspectScale, shake, 0);
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(terrain, camera.x / tile, camera.y / tile,
    width / (camera.zoom * tile), height / (camera.zoom * tile), 0, 0, width, height);
  ctx.setTransform(aspectScale * camera.zoom, 0, 0, aspectScale * camera.zoom,
    -camera.x * aspectScale * camera.zoom + shake, -camera.y * aspectScale * camera.zoom);
  drawGrid();
  ctx.save();
  ctx.lineWidth=1/camera.zoom;
  ctx.strokeStyle='#ff47a3';
  for (const index of world.seeded) {
    if(!world.health[index]) continue;
    const x=index%columns*tile,y=Math.floor(index/columns)*tile;
    if(!isVisible(x,y,tile)) continue;
    ctx.globalAlpha=.65+.25*Math.sin(world.time*6);
    ctx.beginPath();
    ctx.moveTo(x+2,y+4); ctx.lineTo(x+7,y+11); ctx.lineTo(x+13,y+4);
    ctx.stroke();
  }
  for(const [i,until] of world.heated) {
    const x=i%columns*tile,y=Math.floor(i/columns)*tile;
    if(!isVisible(x,y,tile)) continue;
    ctx.globalAlpha=.15*(until-world.time);
    ctx.strokeRect(x,y,tile,tile);
  }
  for (const z of world.plasma) {
    if(!isVisible(z.col*tile,z.row*tile,(z.radius+1)*tile)) continue;
    ctx.fillStyle='#ff47a3';
    for(let y=-z.radius;y<=z.radius;y++) for(let x=-z.radius;x<=z.radius;x++) {
      if(blastGap(x,y,z.radius,z.cross)>0) continue;
      ctx.globalAlpha=.045*z.ticks;
      ctx.fillRect((z.col+x)*tile,(z.row+y)*tile,tile-1,tile-1);
    }
    ctx.globalAlpha=.9;
    ctx.fillRect((z.col+.5)*tile,(z.row+.5)*tile-(world.time*40)%30,3,3);
  }
  ctx.restore();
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
    if(ring.event==='nova') {
      ctx.save();
      ctx.translate(ring.x,ring.y);
      const r=(ring.radius+.5)*tile*Math.min(1,(1-remaining)*2);
      const w=ring.cross ? r*(2*ring.cross-ring.radius+.5)/(ring.radius+.5) : r;
      const corner=ring.cross ? r*(ring.cross+.5)/(ring.radius+.5) : r;
      if(ring.fragment) ctx.strokeStyle=GOLD;
      for(let j=0;j<4;j++) {
        ctx.lineTo(w,-r);
        ctx.lineTo(w,-corner);
        ctx.lineTo(corner,-corner);
        ctx.lineTo(corner,-w);
        ctx.lineTo(r,-w);
        ctx.rotate(Math.PI/2);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.strokeStyle='#ffd6ed';
      for(let j=0;j<ring.needles;j++) {
        const a=j*Math.PI*2/ring.needles;
        ctx.moveTo(Math.cos(a)*r,Math.sin(a)*r);
        ctx.lineTo(Math.cos(a)*(r+40),Math.sin(a)*(r+40));
      }
      ctx.stroke();
      ctx.restore();
      if(!world.stats.arsenal.doomsday_yield) continue;
      ctx.beginPath();
    }
    if(ring.event==='mine-blast' && world.stats.arsenal.demolitionist) {
      ctx.strokeStyle='#ff3355';
      ctx.arc(ring.x,ring.y,radius*.72,0,Math.PI*2);
      ctx.stroke();
      ctx.beginPath();
      ctx.strokeStyle='#ff47a3';
    }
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
    ctx.strokeStyle = '#2ee59d';
    for (let index = 0; index < CELL_COUNT; index++) {
      if (!world.relicFor[index] || !world.health[index]) continue;
      const x = (index % columns + .5) * tile;
      const y = (Math.floor(index / columns) + .5) * tile;
      if ((x - origin.x) ** 2 + (y - origin.y) ** 2 > sonarRange ** 2) continue;
      ctx.beginPath();
      ctx.arc(x, y, 6 + 22 * pulse, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  let pulseCount = 0;
  for (const ball of world.balls) if (ball.mode === 0) pulseCount++;
  visibleBalls.length = 0;
  for (const ball of world.balls) {
    if (isVisible(ball.x, ball.y, 160 / camera.zoom)) visibleBalls.push(ball);
  }
  const crowded = visibleBalls.length > 240;
  const pulseOpacity = pulseCount > 50 ? .65 : 1;
  const screenUnit = 1 / (camera.zoom * canvasCssScale);
  if (world.safeZoneVisible) {
    const x=world.homeBase?.x ?? (Math.floor(origin.x/tile)+.5)*tile;
    const y=world.homeBase?.y ?? (Math.floor(origin.y/tile)+.5)*tile;
    ctx.save();
    ctx.globalAlpha=.6;
    ctx.strokeStyle='#38f6ff';
    ctx.lineWidth=.8*screenUnit;
    ctx.beginPath();
    ctx.arc(x,y,SAFE_ZONE_RADIUS*tile,0,Math.PI*2);
    ctx.stroke();
    ctx.restore();
  }
  if (kineticEffects.length) drawKineticEffects(ctx, screenUnit);
  if (crowded) drawCrowdedTrails(visibleBalls, pulseOpacity, screenUnit);
  for (const ball of visibleBalls) drawBall(ball, pulseOpacity, crowded, screenUnit);
  for (const rb of world.rival.balls) {
    if (!isVisible(rb.x, rb.y, 48 * screenUnit)) continue;
    const rOpacity = clamp(rb.life / 2, 0, 1);
    ctx.globalAlpha = rOpacity * .52;
    ctx.strokeStyle = rb.mode === 0 ? '#ff4d6d' : SHOTS[rb.mode].color;
    ctx.lineWidth = (rb.mode === 2 ? 1.5 : 1.05) * screenUnit;
    ctx.beginPath();
    if (rb.trailCount) {
      for (let i = 0; i < rb.trailCount; i++) {
        const tIdx = ((rb.trailHead + 8 - rb.trailCount + i) % 8) * 2;
        ctx.lineTo(rb.trail[tIdx], rb.trail[tIdx + 1]);
      }
    } else {
      ctx.moveTo(rb.x - rb.vx * .022, rb.y - rb.vy * .022);
    }
    ctx.lineTo(rb.x, rb.y);
    ctx.stroke();
    ctx.globalAlpha = rOpacity * .88;
    const rr = 5.6 * screenUnit;
    ctx.drawImage(hostileSprite, rb.x - rr, rb.y - rr, rr * 2, rr * 2);
    if (orbs[rb.mode]) {
      ctx.globalAlpha = rOpacity * .65;
      ctx.drawImage(orbs[rb.mode], rb.x - rr * .78, rb.y - rr * .78, rr * 1.56, rr * 1.56);
    }
    ctx.globalAlpha = rOpacity;
    ctx.fillStyle = SHOTS[rb.mode].color;
    ctx.beginPath();
    ctx.arc(rb.x, rb.y, 1.45 * screenUnit, 0, Math.PI * 2);
    ctx.fill();
    if (rb.cargoBlocks || rb.cargoCharge) {
      ctx.fillStyle = '#c77dff';
      ctx.fillRect(rb.x + 3 * screenUnit, rb.y - 5 * screenUnit, 2.5 * screenUnit, 2.5 * screenUnit);
    }
  }
  ctx.fillStyle=GOLD;
  ctx.globalAlpha=.95;
  for(const b of visibleBalls) if(b.cargoBlocks || b.cargoCharge)
    ctx.fillRect(b.x+3*screenUnit,b.y-5*screenUnit,2.5*screenUnit,2.5*screenUnit);

  ctx.globalAlpha = 1;
  // Keep adjacent structures legible without hiding the base in map view.
  const defenseUnit=Math.min(screenUnit,Math.max(.62,screenUnit*.38));
  drawDefense(ctx,defenseUnit);
  drawBallistics(ctx,screenUnit);
  const marker = 7 * defenseUnit;
  ctx.lineWidth = 1.5 * defenseUnit;
  ctx.strokeStyle = '#38f6ff';
  ctx.fillStyle = '#042531';
  for (const turret of world.turrets.values()) {
    if (!isVisible(turret.x, turret.y, Math.max(tile*1.5,marker*2))) continue;
    if(turret.repair) {
      ctx.save();
      const x=turret.x,y=turret.y;
      repairRange(ctx,x,y);
      ctx.translate(x,y);
      ctx.scale(marker,marker);
      ctx.fillStyle='#03291f';
      ctx.strokeStyle='#2ee59d';
      ctx.lineWidth=.18;
      ctx.beginPath();ctx.arc(0,0,1,0,2*Math.PI);ctx.fill();ctx.stroke();
      ctx.fillStyle='#92ffce';
      ctx.fillRect(-.63,-.18,1.26,.36);
      ctx.fillRect(-.18,-.63,.36,1.26);
      ctx.restore();
      if(world.isLinkedStructure(turret.index)) drawLink(ctx,x+marker*.76,y-marker*.76,marker*.25);
      continue;
    }
    ctx.strokeStyle=SHOTS[turret.mode].color;
    ctx.beginPath();
    if (world.stats.ballistics.auto_turret_beacon) {
      const r=marker*(1+.08*Math.sin(world.time*5));
      for(let i=0;i<8;i++) ctx.lineTo(turret.x+Math.cos(i*Math.PI/4)*r,turret.y+Math.sin(i*Math.PI/4)*r);
      ctx.closePath();
    } else ctx.arc(turret.x, turret.y, marker, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    const fan=turret.mode===0?world.stats.defense.fan:0;
    for(let i=0;i<=fan;i++) {
      const offset=i===0 ? 0 : i===2 || (fan===1 && turret.volleys%2) ? -.12 : .12;
      const a=turret.angle+offset;
      ctx.moveTo(turret.x,turret.y);
      ctx.lineTo(turret.x+Math.cos(a)*marker*1.7,turret.y+Math.sin(a)*marker*1.7);
    }
    ctx.stroke();
    if(world.isLinkedStructure(turret.index)) drawLink(ctx,turret.x,turret.y,marker*.32);
  }
  if (!world.canLaunch(origin)) {
    ctx.strokeStyle = '#ff708a';
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, marker, 0, Math.PI * 2);
    ctx.moveTo(origin.x - marker * .7, origin.y + marker * .7);
    ctx.lineTo(origin.x + marker * .7, origin.y - marker * .7);
    ctx.stroke();
    return;
  }
  if (turretMode) {
    const x=Math.floor(origin.x/tile)*tile, y=Math.floor(origin.y/tile)*tile;
    if(repairMode) repairRange(ctx,x+tile/2,y+tile/2);
    ctx.fillStyle=repairMode?'#2ee59d44':'rgba(56,246,255,.22)';
    ctx.strokeStyle=repairMode?'#2ee59d':'#38f6ff';
    ctx.fillRect(x,y,tile,tile);
    ctx.strokeRect(x,y,tile,tile);
    return;
  }

  const color = SHOTS[mode].color;
  for (const deg of PULSE_SPREAD[mode===0?world.stats.twinRank:0]) {
    const aim=angle+deg*Math.PI/180;
    for (let i = 1; i <= 14; i++) {
    ctx.globalAlpha = 1 - i / 15;
    ctx.fillStyle = color;
    ctx.fillRect(origin.x + Math.cos(aim) * i * 8 / camera.zoom, origin.y + Math.sin(aim) * i * 8 / camera.zoom, 2 / camera.zoom, 2 / camera.zoom);
  }
  }
  ctx.globalAlpha = 1;
  if (!reducedMotion.matches && muzzleUntil > world.time) {
    const fade = (muzzleUntil - world.time) / .14;
    ctx.globalAlpha = Math.min(1,fade*(.9+.05*world.stats.ballistics.infinite_swarm));
    ctx.strokeStyle = muzzleColor;
    ctx.lineWidth = screenUnit * 1.5;
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, (6 + (13-.6*world.stats.ballistics.overclocked_trigger) * (1 - fade)) * screenUnit, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  let radius = 6 * screenUnit;
  if(mode===1 && gesture?.type==='shot' && !gesture.aiming && world.canOvercharge(1)){
    const t=Math.min(1,(world.time-gesture.since)/(.8-.1*world.stats.arsenal.mega_nova_overcharge));
    radius*=1+t;
    ctx.strokeStyle='#ff47a3';
    ctx.beginPath();
    ctx.arc(origin.x,origin.y,(26-15*t)*screenUnit,0,Math.PI*2);
    ctx.stroke();
  }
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
  if (!world.canLaunch(origin)) {
    if (report) showNotice('Launch from a cleared tile · Drag toward rock to aim');
    return false;
  }
  if (world.shotCost(mode) > world.charge) {
    if (report) showNotice(SHOTS[mode].name + ' needs ' + world.shotCost(mode) + ' charge');
    return false;
  }
  const fired = world.fire(mode, origin, angle, holdSeconds);
  if (fired && world.charge < world.shotCost(mode)) {
    setMode(0);
    showNotice('Pulse selected · Refill Charge by mining');
  }
  return fired;
}

function cancelInput() {
  gesture = null;
  hover = null;
  pointers.clear();
  keyboardFireSince = null;
}

function toggleTurretMode(fortify=false,repair=false) {
  if(!world.homeBase && !turretMode) return;
  cancelInput();
  movingShield=null;
  turretMode=!turretMode || building!==fortify || repairMode!==repair;
  repairMode=turretMode && repair;
  building=turretMode && fortify;
  if(turretMode && canvasCssScale<.7 && camera.zoom*canvasCssScale*tile<26) {
    const anchor=world.canLaunch(origin) && isVisible(origin.x,origin.y,0) ? origin : toWorld({x:width/2,y:height/2});
    setZoom(26/(canvasCssScale*tile),anchor);
  }
  turretButton.setAttribute('aria-pressed',String(turretMode && !building && !repairMode));
  repairButton.setAttribute('aria-pressed',String(repairMode));
  buildButton.setAttribute('aria-pressed',String(building));
  canvas.classList.toggle('turret-placement',turretMode);
  const d=world.stats.defense;
  showNotice(!turretMode?'':repairMode?REPAIR_COST+' Blocks · Repairs adjacent allies ('+REPAIR_HP+'–'+REPAIR_FIELD_HP+' HP/s) · No combat slot needed':building?
    'Tap floor to build · Tap a shield to repair, move or delete':
    world.turretBuildCost+' Blocks · '+(1+d.fan)+'× Pulse every '+(2/(d.turretRate*world.stats.fireRate)).toFixed(2)+' s · Tap turret to change type',3);
}

const workshop=document.getElementById('workshop');
const turretTypes=document.getElementById('turret-types');
for(const mode of shotOrder.filter(id=>id<4)) {
  const button=document.createElement('button');
  button.type='button';
  button.textContent=SHOTS[mode].name;
  button.dataset.shot=mode;
  button.style.setProperty('--shot',SHOTS[mode].color);
  turretTypes.append(button);
}

function inspectShield(index) {
  turretTypes.hidden=true;
  workshop.classList.remove('medic');
  const t=world.fields.get(index);
  const level=shieldTier(t);
  const title=document.getElementById('workshop-title');
  title.textContent='FORCE FIELD · '+(level===5?'MAX':'LV '+level+'/5');
  title.style.color=shieldTiers[level].color;
  document.getElementById('workshop-stock').textContent=number.format(world.minedBlocks)+' Blocks · '+Math.ceil(t.hp)+' / '+t.maxHp+' HP'+(world.isDropOff(index)?' · ◆ Cargo drop-off':' · Unlinked');
  workshop.querySelector('small').textContent='Moves preserve health and upgrades. Deleting gives no refund.';
  const heal=document.getElementById('cadence'),move=document.getElementById('power');
  const cost=world.fortifyCost(index);
  heal.disabled=world.minedBlocks<cost || (t.hp===t.maxHp && t.maxHp===2*t.baseHp);
  const next=shieldTiers[level+1];
  heal.style.color=next?.color || shieldTiers[level].color;
  heal.textContent=next?'Fortify → '+Math.round(t.maxHp+WALL_STEP*(t.appliedScale||1))+' max HP · '+cost+' Blocks':
    heal.disabled && t.hp>=t.maxHp?'Fully fortified':'Repair +'+Math.round(world.stats.defense.repair*(WALL_SCALE/3))+' HP · '+cost+' Blocks';
  heal.onclick=()=>{world.fortify(index);workshop.close()};
  move.disabled=false;
  move.textContent='Move · Free';
  move.onclick=()=>{
    workshop.close();
    if(!building) toggleTurretMode(true);
    movingShield=index;
    showNotice('Tap empty floor to move · Tap the same shield to cancel',6);
  };
  const scrap=document.getElementById('scrap');
  scrap.textContent='Delete shield';
  scrap.onclick=()=>{
    scrap.textContent='Confirm deletion';
    scrap.onclick=()=>{world.editShield(index);workshop.close();showNotice('Shield deleted')};
  };
  workshop.showModal();
}

function inspectTurret(index) {
  document.getElementById('workshop-title').style.color='';
  document.getElementById('cadence').style.color='';
  document.getElementById('workshop-title').textContent='TURRET UPGRADES';
  workshop.querySelector('small').textContent='Upgrades stay with this turret. Removing it gives no refund.';
  const t=world.turrets.get(index);
  turretTypes.hidden=!!t.repair;
  if(!t.repair) {
    document.getElementById('workshop-title').textContent=SHOTS[t.mode].name.toUpperCase()+' TURRET';
    document.getElementById('workshop-title').style.color=SHOTS[t.mode].color;
    const canSwitch=world.charge>=TURRET_SWITCH_COST;
    workshop.querySelector('small').textContent='Switch type for '+TURRET_SWITCH_COST+' Charge · '+Math.floor(world.charge)+' banked. '+
      (canSwitch?'':'Bank '+Math.ceil(TURRET_SWITCH_COST-world.charge)+' more Charge. ')+
      'Firing is free. Switching keeps upgrades and the current cooldown. Removal gives no refund.';
    for(const button of turretTypes.children) {
      const mode=Number(button.dataset.shot);
      const seconds=1/world.turretStats({...t,mode}).rate;
      button.textContent=SHOTS[mode].name+' · '+seconds.toFixed(2)+'s';
      button.disabled=mode===t.mode || !canSwitch;
      button.setAttribute('aria-pressed',String(mode===t.mode));
      button.onclick=()=>{if(world.assignTurret(index,mode)) inspectTurret(index)};
    }
  }
  workshop.classList.toggle('medic',!!t.repair);
  if(t.repair) {
    document.getElementById('workshop-title').textContent='✚ REPAIR TURRET';
    workshop.querySelector('small').textContent='Restores '+Math.round(REPAIR_HP*world.stats.defense.repairPulseBonus)+' HP/s ('+Math.round(REPAIR_FIELD_HP*world.stats.defense.repairPulseBonus)+' HP/s on shields) to adjacent allies. No self-repair. Removal gives no refund.';
  }
  const stats=world.turretStats(t);
  document.getElementById('workshop-stock').textContent=number.format(world.minedBlocks)+' Blocks · '+Math.ceil(t.hp)+' / '+t.maxHp+' HP'+(world.isDropOff(index)?' · ◆ Cargo drop-off':' · Unlinked');
  for(const key of ['cadence','power']) {
    const button=document.getElementById(key);
    const level=t[key], cost=25*(level+1), limit=TURRET_LIMITS[key];
    const next=world.turretStats({...t,[key]:level+1});
    const cadence=key==='cadence';
    const value=s=>cadence?(1/s.rate).toFixed(2):(world.shotDamage(t.mode)*world.stats.damage*s.power).toFixed(t.mode===3?3:2);
    button.textContent=(cadence?'Cooldown':SHOTS[t.mode].name+' damage')+' · '+level+'/'+limit+' · '+(level>=limit?'MAX':cost+' Blocks')+'\n'+
      value(stats)+(level>=limit?'':' → '+value(next))+(cadence?' seconds':t.mode===3?' avg/hit':' per hit');
    button.disabled=level>=limit || world.minedBlocks<cost;
    button.onclick=()=>{if(world.upgradeTurret(index,key)) inspectTurret(index)};
  }
  const scrap=document.getElementById('scrap');
  scrap.textContent='Remove turret';
  scrap.onclick=()=>{
    scrap.textContent='Confirm removal';
    scrap.onclick=()=>{world.toggleTurret(index);workshop.close()};
  };
  if(!workshop.open) workshop.showModal();
}

function placeOrRemoveTurret(position,fortify=building) {
  if(!world.homeBase || !world.canLaunch(position)) return showNotice('Choose cleared ground');
  const index=Math.floor(position.y/tile)*columns+Math.floor(position.x/tile);
  if(movingShield!==null) {
    const from=movingShield;
    movingShield=null;
    if(!world.fields.has(from)) return showNotice('Shield destroyed');
    if(index===from) return showNotice('Move cancelled');
    if(world.editShield(from,index)) return showNotice('Shield moved');
    movingShield=from;
    return showNotice('Occupied · Choose empty floor');
  }
  if(fortify && world.fields.has(index)) return inspectShield(index);
  if(!fortify && world.turrets.has(index)) return inspectTurret(index);
  const result=fortify?world.fortify(index):world.toggleTurret(index,repairMode);
  const messages={
    solid:'Choose cleared ground',occupied:'Tile occupied',full:'Fully fortified',
    funds:'Need '+(fortify?world.fortifyCost(index):repairMode?REPAIR_COST:world.turretBuildCost)+' Blocks',
    limit:'No free turret slots',complete:'World cleared',placed:repairMode?'Repair turret online':'Turret placed',
    removed:'Turret removed',built:'Force field active',repaired:'Structure fortified'
  };
  showNotice(messages[result] || 'Invalid placement');
}

repairButton.addEventListener('click',()=>toggleTurretMode(false,true));
turretButton.addEventListener('click',()=>toggleTurretMode(false));
buildButton.addEventListener('click',()=>toggleTurretMode(true));
homeButton.addEventListener('click',()=>{
  if(!world.homeBase) return;
  Object.assign(origin,{x:world.homeBase.x,y:world.homeBase.y});
  camera.focusX=origin.x;
  camera.focusY=origin.y;
  hover=null;
  placeCamera();
});
rivalButton?.addEventListener('click',()=>{
  if(!world.rival?.base) return;
  camera.focusX=world.rival.base.x;
  camera.focusY=world.rival.base.y;
  hover=null;
  placeCamera();
  showNotice('Scouting Rival Void Citadel · Tap Base HP to return home',2.5);
});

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
  if (!turretMode && world.stats.ballistics.static_discharge && !gesture && !paused && !skillMenu.open && !codexMenu.open) {
    if (lastMotion) {
      const distance=Math.hypot(event.clientX-lastMotion.x,event.clientY-lastMotion.y);
      world.moveStatic(toWorld(point),distance,event.timeStamp-lastMotion.at);
      if (world.staticDistance && kineticEffects.length<48) world.kineticFX('arc',lastMotion.p,Math.floor(origin.x/tile),Math.floor(origin.y/tile));
    }
    lastMotion={x:event.clientX,y:event.clientY,at:event.timeStamp,p:toWorld(point)};
  }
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
  if(!paused && world.homeBase) placeOrRemoveTurret(toWorld(screenPoint(event)),true);
});
canvas.addEventListener('wheel', event => {
  if (!event.deltaY || event.ctrlKey || event.metaKey || gesture) return;
  event.preventDefault();
  setZoom(camera.zoom * (event.deltaY < 0 ? 1.22 : 1 / 1.22), toWorld(screenPoint(event)));
}, { passive: false });

const movement = { w: [0, -14], a: [-14, 0], s: [0, 14], d: [14, 0] };
document.addEventListener('keydown', event => {
  if (workshop.open || guide.open) return;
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
  if (skillMenu.open || paused) return;
  if (key === 'h' || key === 'b' || key === 't' || (key === 'escape' && turretMode)) {
    event.preventDefault();
    if (!event.repeat) toggleTurretMode(key==='escape'?building:key==='b',key==='escape'?repairMode:key==='h');
    return;
  }
  if (['1', '2', '3', '4', '5'].includes(key)) {
    setMode(shotOrder[Number(key) - 1], true);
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
  if(turretMode) toggleTurretMode(building,repairMode);
  world.reset();
  hasProgress = false;
  if (paused) pauseButton.click();
  updateHud();
  showGuide();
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
  if (document.hidden) {
    cancelInput();
    saveWorld();
  }
});

let previousFrame = performance.now();
let paused = false;
const pauseButton = document.getElementById('pause-game');
pauseButton.addEventListener('click', () => {
  paused = !paused;
  cancelInput();
  canvas.inert = paused;
  pauseButton.textContent = paused ? 'Resume' : 'Pause';
  pauseButton.setAttribute('aria-pressed', String(paused));
  showNotice(paused ? 'Paused' : '');
  if (paused) saveWorld();
});

function frame(now) {
  const dt = clamp((now - previousFrame) / 1000, 0, .05);
  previousFrame = now;
  if (workshop.open || guide.open || skillMenu.open || codexMenu.open || paused) {
    if (dirtyHud) updateHud();
    requestAnimationFrame(frame);
    return;
  }
  world.kineticCursor = origin;
  if (dt > 0) world.advance(dt);
  if (keyboardFireSince !== null) fireOnce(false, world.time - keyboardFireSince);
  if (gesture?.type === 'shot' && !gesture.aiming && world.time - gesture.since >= (mode===1 && world.canOvercharge(1) ? .8-.1*world.stats.arsenal.mega_nova_overcharge : .19)) {
    gesture.fired = fireOnce(false, world.time - gesture.since) || gesture.fired;
  }
  // Coalesce rapid tile hits into at most ten counter refreshes a second.
  if (dirtyHud && now >= nextHudUpdate) {
    updateHud();
    nextHudUpdate = now + 100;
  }
  if(!enemyAlert.hidden && world.time>=alertUntil) enemyAlert.hidden=true;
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
showGuide();
new ResizeObserver(resizeCanvas).observe(canvas);
requestAnimationFrame(frame);
