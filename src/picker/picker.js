'use strict';

const grid = document.getElementById('grid');

function makeCard(source) {
  const card = document.createElement('div');
  card.className = 'card';
  card.title = source.name;

  const thumb = document.createElement('img');
  thumb.className = 'thumb';
  thumb.src = source.thumbnail;
  thumb.alt = '';

  const meta = document.createElement('div');
  meta.className = 'meta';
  if (source.appIcon) {
    const icon = document.createElement('img');
    icon.src = source.appIcon;
    icon.alt = '';
    meta.appendChild(icon);
  }
  const label = document.createElement('span');
  label.textContent = source.name;
  meta.appendChild(label);

  card.appendChild(thumb);
  card.appendChild(meta);
  card.addEventListener('click', () => window.picker.choose(source.id));
  return card;
}

window.picker.onSources((sources) => {
  grid.innerHTML = '';
  if (!sources || sources.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'No screens or windows available to share.';
    grid.appendChild(empty);
    return;
  }
  // Screens first, then windows.
  const screens = sources.filter((s) => s.kind === 'screen');
  const windows = sources.filter((s) => s.kind !== 'screen');
  for (const s of [...screens, ...windows]) grid.appendChild(makeCard(s));
});

document.getElementById('cancel').addEventListener('click', () => window.picker.cancel());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.picker.cancel();
});
