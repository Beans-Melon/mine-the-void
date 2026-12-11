'use strict';

function mountCodex(world, cancelInput) {
  const dialog = document.querySelector('#codex-dialog');
  const button = document.querySelector('#open-codex');
  const list = document.querySelector('#codex-list');
  const count = document.querySelector('#codex-count');

  function update(discovered = false) {
    count.value = world.unlockedRelics.size + '/' + VOID_RELICS.length;
    if (discovered) count.classList.add('found-relic');
    if (!dialog.open) return;
    const entries = VOID_RELICS.map(relic => {
      const unlocked = world.unlockedRelics.has(relic.id);
      const entry = document.createElement('article');
      entry.className = 'codex-entry' + (unlocked ? ' unlocked' : '');
      const icon = document.createElement('span');
      icon.className = 'relic-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = unlocked ? relic.icon : '◇';
      const copy = document.createElement('div');
      const heading = document.createElement('h3');
      heading.textContent = unlocked ? relic.name : 'Encrypted relic';
      const detail = document.createElement('p');
      detail.textContent = unlocked ? relic.effect : relic.hint;
      copy.append(heading, detail);
      if (unlocked) {
        const lore = document.createElement('p');
        lore.className = 'relic-lore';
        lore.textContent = relic.lore;
        copy.append(lore);
      }
      entry.append(icon, copy);
      return entry;
    });
    list.replaceChildren(...entries);
  }

  function toggle() {
    if (dialog.open) {
      dialog.close();
      return;
    }
    cancelInput();
    dialog.showModal();
    update();
  }

  count.addEventListener('animationend', () => count.classList.remove('found-relic'));
  button.addEventListener('click', toggle);
  document.querySelector('#close-codex').addEventListener('click', toggle);
  update();
  return { update, toggle, get open() { return dialog.open; } };
}
