'use strict';

const accts = document.getElementById('accts');
const buttons = new Map(); // id -> { btn, badge }
let activeId = null;
let autostartOn = false;
let startupBtn = null;

const ICONS = {
  min: '<svg viewBox="0 0 12 12"><rect x="1" y="5.5" width="10" height="1.2" fill="currentColor"/></svg>',
  max: '<svg viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
  restore:
    '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2">' +
    '<rect x="1.5" y="3" width="7" height="7"/><path d="M3.5 3 V1.5 H10.5 V8.5 H9"/></svg>',
  close:
    '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.3">' +
    '<path d="M1.5 1.5 L10.5 10.5 M10.5 1.5 L1.5 10.5"/></svg>',
  power:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round"><path d="M12 3 V12"/><path d="M7.4 6.6 a7 7 0 1 0 9.2 0"/></svg>',
};

// "jariah@rcmedicalspecialist.com" -> "rcmedicalspecialist"
function orgOf(email) {
  const domain = String(email || '').split('@')[1] || '';
  return domain.split('.')[0] || '';
}

function initials(name) {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function label(acc) {
  return acc.displayName || acc.name;
}

function render(accounts) {
  accts.innerHTML = '';
  buttons.clear();

  for (const acc of accounts) {
    // Signed-in accounts label by org (the email domain); others by name.
    const secondary = acc.email ? orgOf(acc.email) : acc.name;

    const btn = document.createElement('button');
    btn.className = secondary ? 'acct' : 'acct solo';
    btn.title = acc.email ? `${label(acc)} — ${acc.email}` : label(acc);

    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.style.setProperty('--c', acc.color || '#6264A7');
    avatar.textContent = initials(label(acc));

    const badge = document.createElement('span');
    badge.className = 'badge';
    avatar.appendChild(badge);

    btn.appendChild(avatar);
    if (secondary) {
      const org = document.createElement('span');
      org.className = 'org';
      org.textContent = secondary;
      btn.appendChild(org);
    }
    btn.addEventListener('click', () => window.ltw.switchAccount(acc.id));
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const ok = window.confirm(
        `Remove "${label(acc)}" from the switcher?\n\nThe saved login session stays on disk.`
      );
      if (ok) window.ltw.removeAccount(acc.id);
    });

    accts.appendChild(btn);
    buttons.set(acc.id, { btn, badge });
  }

  const sep = document.createElement('div');
  sep.className = 'sep';
  accts.appendChild(sep);

  const add = document.createElement('button');
  add.className = 'tool';
  add.title = 'Add account';
  add.textContent = '+';
  add.addEventListener('click', () => window.ltw.addAccount());
  accts.appendChild(add);

  const reload = document.createElement('button');
  reload.className = 'tool';
  reload.title = 'Reload active account';
  reload.textContent = '↻';
  reload.addEventListener('click', () => window.ltw.reloadActive());
  accts.appendChild(reload);

  startupBtn = document.createElement('button');
  startupBtn.className = 'tool';
  startupBtn.innerHTML = ICONS.power;
  startupBtn.addEventListener('click', () => window.ltw.setAutostart(!autostartOn));
  accts.appendChild(startupBtn);
  reflectAutostart();

  if (activeId) setActive(activeId);
}

function reflectAutostart() {
  if (!startupBtn) return;
  startupBtn.classList.toggle('active', autostartOn);
  startupBtn.title = autostartOn ? 'Start on login: on' : 'Start on login: off';
}

function setActive(id) {
  activeId = id;
  for (const [aid, { btn }] of buttons) {
    btn.classList.toggle('active', aid === id);
  }
}

function setUnread(map) {
  for (const [id, { badge }] of buttons) {
    const n = map[id] || 0;
    if (n > 0) {
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.style.display = 'flex';
    } else {
      badge.style.display = 'none';
    }
  }
}

// --- window controls ---
const minBtn = document.getElementById('min');
const maxBtn = document.getElementById('max');
const closeBtn = document.getElementById('close');
minBtn.innerHTML = ICONS.min;
maxBtn.innerHTML = ICONS.max;
closeBtn.innerHTML = ICONS.close;
minBtn.addEventListener('click', () => window.ltw.minimize());
maxBtn.addEventListener('click', () => window.ltw.toggleMaximize());
closeBtn.addEventListener('click', () => window.ltw.close());

window.ltw.onMaximized((isMax) => {
  maxBtn.innerHTML = isMax ? ICONS.restore : ICONS.max;
  maxBtn.title = isMax ? 'Restore' : 'Maximize';
});
window.ltw.onAutostart((on) => {
  autostartOn = !!on;
  reflectAutostart();
});
window.ltw.onAccounts(render);
window.ltw.onActiveChanged(setActive);
window.ltw.onUnreadChanged(setUnread);
