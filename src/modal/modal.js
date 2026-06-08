'use strict';

const backdrop = document.getElementById('backdrop');
const card = document.getElementById('card');

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function close(id) {
  backdrop.classList.remove('show');
  window.modal.choose(id);
}

function renderChoose(cfg) {
  card.innerHTML = '';
  card.appendChild(el('div', 'title', cfg.title || 'Choose'));
  if (cfg.detail) card.appendChild(el('div', 'detail', cfg.detail));

  const opts = el('div', 'opts');
  for (const o of cfg.options || []) {
    const b = el('button', 'opt');
    const av = el('span', 'av', o.initials || '?');
    av.style.background = o.color || '#6264A7';
    b.appendChild(av);
    const meta = el('div', 'meta');
    meta.appendChild(el('span', 'lbl', o.label || ''));
    if (o.sublabel) meta.appendChild(el('span', 'sub', o.sublabel));
    b.appendChild(meta);
    b.addEventListener('click', () => close(o.id));
    opts.appendChild(b);
  }
  card.appendChild(opts);

  const row = el('div', 'row');
  const cancel = el('button', 'btn cancel', cfg.cancelLabel || 'Cancel');
  cancel.addEventListener('click', () => close('__cancel__'));
  row.appendChild(cancel);
  card.appendChild(row);
}

function renderConfirm(cfg) {
  card.innerHTML = '';
  card.appendChild(el('div', 'title', cfg.title || 'Are you sure?'));
  if (cfg.detail) card.appendChild(el('div', 'msg', cfg.detail));

  const row = el('div', 'row');
  const cancel = el('button', 'btn cancel', cfg.cancelLabel || 'Cancel');
  cancel.addEventListener('click', () => close('__cancel__'));
  const ok = el('button', `btn ${cfg.danger ? 'danger' : 'confirm'}`, cfg.confirmLabel || 'OK');
  ok.addEventListener('click', () => close('confirm'));
  row.appendChild(cancel);
  row.appendChild(ok);
  card.appendChild(row);
}

window.modal.onShow((cfg) => {
  if (cfg.kind === 'confirm') renderConfirm(cfg);
  else renderChoose(cfg);
  backdrop.classList.add('show');
});

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close('__cancel__'); });
backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close('__cancel__'); });
