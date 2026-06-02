'use strict';

let accounts = [];
let activeId = null;
let unread = {};
let autostartOn = false;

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
  chev:
    '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5 L6 7.5 L9 4.5"/></svg>',
};

function initials(name) {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// --- DOM ---
const accountBtn = document.getElementById('accountBtn');
const acctAvatar = document.getElementById('acctAvatar');
const acctInitials = document.getElementById('acctInitials');
const acctLabel = document.getElementById('acctLabel');
const acctBadge = document.getElementById('acctBadge');
document.getElementById('acctChev').innerHTML = ICONS.chev;

function renderActive() {
  const acc = accounts.find((a) => a.id === activeId) || accounts[0] || null;
  if (acc) {
    const name = acc.displayName || acc.name;
    acctAvatar.style.setProperty('--c', acc.color || '#6264A7');
    acctInitials.textContent = initials(name);
    acctLabel.textContent = name;
  } else {
    acctAvatar.style.setProperty('--c', '#3a3a42');
    acctInitials.textContent = '+';
    acctLabel.textContent = 'No accounts';
  }

  // Badge = total unread across all accounts (the menu breaks it down).
  let total = 0;
  for (const id of Object.keys(unread)) total += unread[id] || 0;
  if (total > 0) {
    acctBadge.textContent = total > 99 ? '99+' : String(total);
    acctBadge.style.display = 'flex';
  } else {
    acctBadge.style.display = 'none';
  }
}

accountBtn.addEventListener('click', () => {
  const r = accountBtn.getBoundingClientRect();
  window.ltw.openAccountMenu({ x: r.left, y: r.bottom });
});

// --- tools ---
const reload = document.getElementById('reload');
reload.addEventListener('click', () => window.ltw.reloadActive());

const startupBtn = document.getElementById('startup');
startupBtn.innerHTML = ICONS.power;
startupBtn.addEventListener('click', () => window.ltw.setAutostart(!autostartOn));
function reflectAutostart() {
  startupBtn.classList.toggle('active', autostartOn);
  startupBtn.title = autostartOn ? 'Start on login: on' : 'Start on login: off';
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

// --- main -> renderer ---
window.ltw.onAccounts((list) => { accounts = list || []; renderActive(); });
window.ltw.onActiveChanged((id) => { activeId = id; renderActive(); });
window.ltw.onUnreadChanged((map) => { unread = map || {}; renderActive(); });
window.ltw.onMaximized((isMax) => {
  maxBtn.innerHTML = isMax ? ICONS.restore : ICONS.max;
  maxBtn.title = isMax ? 'Restore' : 'Maximize';
});
window.ltw.onAutostart((on) => { autostartOn = !!on; reflectAutostart(); });
