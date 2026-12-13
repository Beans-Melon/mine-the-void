'use strict';

const MAX_DAMAGE_BASE64 = Math.ceil(CELL_COUNT * 4 / 3) * 4;
const MAX_SAVE_FILE = MAX_DAMAGE_BASE64 + 4194304;

function encodeMineSave(snapshot, view) {
  const { damage, ...state } = snapshot;
  let bytes = '';
  for (let offset = 0; offset < damage.length; offset += 8192) {
    bytes += String.fromCharCode(...damage.subarray(offset, offset + 8192));
  }
  return JSON.stringify({ ...state, damage: btoa(bytes), view });
}

function decodeMineSave(text) {
  if (typeof text !== 'string' || text.length > MAX_SAVE_FILE) return null;
  try {
    const state = JSON.parse(text);
    if (typeof state?.damage !== 'string' || state.damage.length > MAX_DAMAGE_BASE64) return null;
    state.damage = Uint8Array.from(atob(state.damage), character => character.charCodeAt(0));
    return state;
  } catch {
    return null;
  }
}
