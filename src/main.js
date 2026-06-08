'use strict';

const path = require('node:path');
const fs = require('node:fs');
const {
  app,
  BaseWindow,
  BrowserWindow,
  WebContentsView,
  Menu,
  Tray,
  nativeImage,
  ipcMain,
  shell,
  session,
  desktopCapturer,
} = require('electron');

const ICON_PATH = path.join(__dirname, '..', 'assets', 'icon.png');

// ---------------------------------------------------------------------------
// Config / constants
// ---------------------------------------------------------------------------
// Teams web's new consolidated home on Microsoft's *.cloud.microsoft domain.
// (The old https://teams.microsoft.com/v2/ still works and redirects here.)
const TEAMS_URL = 'https://teams.cloud.microsoft/';
const TOPBAR_HEIGHT = 46;

// Avatar colours handed out to newly-added accounts, cycled by position.
const COLORS = [
  '#6264A7', '#0F7B6C', '#C4314B', '#0078D4',
  '#8A2BE2', '#D83B01', '#107C10', '#5C2D91',
];

// A modern Edge user-agent so Teams serves the full desktop web experience.
// The default Electron UA gets feature-gated / nagged ("unsupported browser")
// by Microsoft — pretending to be Edge avoids that.
const EDGE_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/148.0.0.0 Safari/537.36 Edg/148.0.0.0';

// Hosts that must open *inside* the app (auth / SSO / Office popups).
// Anything else that tries to open a new window is treated as an external link
// and handed to the user's default browser.
const IN_APP_HOST_RX =
  /(^|\.)(login\.microsoftonline\.com|login\.microsoft\.com|login\.live\.com|microsoftonline\.com|aadcdn\.msftauth\.net|msauth\.net|teams\.microsoft\.com|teams\.live\.com|cloud\.microsoft|sharepoint\.com|office\.com|office365\.com|microsoft365\.com)$/i;

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------
function userConfigPath() {
  return path.join(app.getPath('userData'), 'accounts.json');
}

function defaultAccounts() {
  // Start with a single account; the user adds more from the top bar's "+".
  return [{ id: 'account-1', name: 'Account 1', color: COLORS[0], url: TEAMS_URL }];
}

function readAccountsFile(file) {
  try {
    if (!fs.existsSync(file)) return null;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(data.accounts) && data.accounts.length) return data.accounts;
  } catch (err) {
    console.error(`Failed reading ${file}:`, err.message);
  }
  return null;
}

function loadAccounts() {
  // 1) user-editable copy in userData, 2) bundled accounts.json, 3) defaults.
  const fromUser = readAccountsFile(userConfigPath());
  if (fromUser) return normalize(fromUser);

  const bundled = path.join(__dirname, '..', 'accounts.json');
  const fromBundle = readAccountsFile(bundled);
  if (fromBundle) {
    // Seed a user-editable copy for next time.
    try {
      fs.writeFileSync(userConfigPath(), JSON.stringify({ accounts: fromBundle }, null, 2));
    } catch (_) { /* non-fatal */ }
    return normalize(fromBundle);
  }
  return normalize(defaultAccounts());
}

function normalize(accounts) {
  return accounts.map((a, i) => ({
    id: a.id || `account-${i + 1}`,
    name: a.name || `Account ${i + 1}`,
    color: a.color || COLORS[i % COLORS.length],
    url: a.url || TEAMS_URL,
    email: a.email || '',          // signed-in UPN, auto-detected
    displayName: a.displayName || '', // signed-in display name, auto-detected
  }));
}

// Persist the current account list to the user-editable copy in userData.
function saveAccounts() {
  try {
    const data = accounts.map((a) => {
      const o = { id: a.id, name: a.name, color: a.color, url: a.url };
      if (a.email) o.email = a.email;
      if (a.displayName) o.displayName = a.displayName;
      return o;
    });
    fs.writeFileSync(userConfigPath(), JSON.stringify({ accounts: data }, null, 2));
  } catch (err) {
    console.error('Failed saving accounts:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Settings + autostart
// Linux has no app.setLoginItemSettings support, so we manage an XDG autostart
// .desktop entry in ~/.config/autostart ourselves.
// ---------------------------------------------------------------------------
let settings = {};

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  try {
    if (fs.existsSync(settingsPath())) return JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
  } catch (err) {
    console.error('Failed reading settings:', err.message);
  }
  return {};
}

function saveSettings() {
  try {
    fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2));
  } catch (err) {
    console.error('Failed saving settings:', err.message);
  }
}

function autostartFile() {
  return path.join(app.getPath('home'), '.config', 'autostart', 'teams-linux-wrapper.desktop');
}

function autostartExec() {
  if (process.env.APPIMAGE) return `"${process.env.APPIMAGE}"`;
  const exe = app.getPath('exe');
  // In dev, `exe` is the Electron binary, so it needs the app path as an arg.
  if (!app.isPackaged) return `"${exe}" "${app.getAppPath()}"`;
  return `"${exe}"`;
}

// Reconcile the on-disk autostart entry with settings.autostart.
function applyAutostart() {
  const file = autostartFile();
  try {
    if (settings.autostart) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file,
        '[Desktop Entry]\n' +
        'Type=Application\n' +
        'Name=Teams (Linux)\n' +
        'Comment=Multi-account Microsoft Teams\n' +
        `Exec=${autostartExec()}\n` +
        'Terminal=false\n' +
        'X-GNOME-Autostart-enabled=true\n'
      );
    } else if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  } catch (err) {
    console.error('Failed updating autostart:', err.message);
  }
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let win = null;            // BaseWindow
let topbar = null;         // WebContentsView (the titlebar: switcher + window controls)
let tray = null;           // system tray icon
let isQuitting = false;    // true => let the window actually close (vs hide to tray)
let updater = null;        // electron-updater autoUpdater (packaged builds only)
let updateReady = false;   // a new version has downloaded and is pending restart
let overlay = null;        // WebContentsView for in-app modals (chooser/confirm)
let overlayReady = false;  // modal page finished loading
let modalVisible = false;
let modalResolve = null;   // resolver for the in-flight showModal() promise
const views = new Map();   // id -> { account, view, unread, timer }
let activeId = null;
let accounts = [];         // persisted source of truth (see loadAccounts)

function initials(name) {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// Themed in-app modal overlay (replaces the native dialogs). Returns a Promise
// that resolves to the chosen option id, or '__cancel__'.
function showModal(config) {
  return new Promise((resolve) => {
    if (!overlay || !win) { resolve('__cancel__'); return; }
    modalResolve = resolve;
    modalVisible = true;
    // Re-stack to the top (accounts added later sit above the overlay otherwise).
    win.contentView.removeChildView(overlay);
    win.contentView.addChildView(overlay);
    overlay.setVisible(true);
    layout();
    const send = () => {
      overlay.webContents.send('modal:show', config);
      overlay.webContents.focus();
    };
    if (overlayReady) send();
    else overlay.webContents.once('did-finish-load', send);
  });
}

ipcMain.on('modal:choose', (_e, id) => {
  modalVisible = false;
  if (overlay) overlay.setVisible(false);
  const r = modalResolve;
  modalResolve = null;
  if (r) r(id);
});

// ---------------------------------------------------------------------------
// Screen-share picker (Teams calls navigator.mediaDevices.getDisplayMedia)
// ---------------------------------------------------------------------------
async function pickDisplaySource(parent) {
  let sources;
  try {
    sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 200 },
      fetchWindowIcons: true,
    });
  } catch (err) {
    console.error('desktopCapturer failed:', err);
    return null;
  }

  return new Promise((resolve) => {
    const picker = new BrowserWindow({
      parent,
      modal: true,
      width: 780,
      height: 580,
      title: 'Choose what to share',
      autoHideMenuBar: true,
      backgroundColor: '#202020',
      webPreferences: {
        preload: path.join(__dirname, 'picker', 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    let settled = false;
    const finish = (id) => {
      if (settled) return;
      settled = true;
      ipcMain.removeListener('picker:choose', onChoose);
      ipcMain.removeListener('picker:cancel', onCancel);
      if (!picker.isDestroyed()) picker.close();
      resolve(id ? sources.find((s) => s.id === id) || null : null);
    };
    const onChoose = (_e, id) => finish(id);
    const onCancel = () => finish(null);

    ipcMain.on('picker:choose', onChoose);
    ipcMain.on('picker:cancel', onCancel);
    picker.on('closed', () => finish(null));

    picker.loadFile(path.join(__dirname, 'picker', 'index.html'));
    picker.webContents.on('did-finish-load', () => {
      picker.webContents.send(
        'picker:sources',
        sources.map((s) => ({
          id: s.id,
          name: s.name,
          thumbnail: s.thumbnail.toDataURL(),
          appIcon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null,
          kind: s.id.startsWith('screen') ? 'screen' : 'window',
        }))
      );
    });
  });
}

// ---------------------------------------------------------------------------
// Per-account session configuration
// ---------------------------------------------------------------------------
const ALLOWED_PERMISSIONS = new Set([
  'notifications',
  'media',                     // camera + microphone
  'display-capture',           // screen sharing
  'fullscreen',
  'clipboard-read',
  'clipboard-sanitized-write',
  'pointerLock',
  'background-sync',
]);

const configuredSessions = new Set();

function configureSession(ses) {
  if (configuredSessions.has(ses)) return;
  configuredSessions.add(ses);

  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission));
  });
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));

  // Route screen-share requests through our multi-monitor picker.
  ses.setDisplayMediaRequestHandler(
    (_request, callback) => {
      pickDisplaySource(win).then((source) => {
        if (source) callback({ video: source });
        else callback({}); // cancelled -> deny gracefully
      });
    },
    { useSystemPicker: false }
  );
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------
function layout() {
  if (!win) return;
  const { width, height } = win.getContentBounds();
  if (topbar) topbar.setBounds({ x: 0, y: 0, width, height: TOPBAR_HEIGHT });
  if (overlay && modalVisible) overlay.setBounds({ x: 0, y: 0, width, height });
  for (const [id, entry] of views) {
    const active = id === activeId;
    entry.view.setVisible(active);
    if (active) {
      entry.view.setBounds({
        x: 0,
        y: TOPBAR_HEIGHT,
        width,
        height: Math.max(0, height - TOPBAR_HEIGHT),
      });
    }
  }
}

function setActive(id) {
  if (!views.has(id)) return;
  activeId = id;
  layout();
  views.get(id).view.webContents.focus();
  if (topbar) topbar.webContents.send('active-changed', id);
}

// Push the account list (incl. detected identity) to the top bar.
function sendAccounts() {
  if (!topbar) return;
  topbar.webContents.send(
    'accounts',
    accounts.map((a) => ({
      id: a.id,
      name: a.name,
      color: a.color,
      displayName: a.displayName || '',
      email: a.email || '',
    }))
  );
}

// ---------------------------------------------------------------------------
// Unread badge handling (Teams sets a title like "(3) | Microsoft Teams")
// ---------------------------------------------------------------------------
function parseUnread(title) {
  const m = /\((\d+)\)/.exec(title || '');
  return m ? parseInt(m[1], 10) : 0;
}

function refreshBadges() {
  let total = 0;
  const payload = {};
  for (const [id, entry] of views) {
    total += entry.unread || 0;
    payload[id] = entry.unread || 0;
  }
  try { app.setBadgeCount(total); } catch (_) { /* unsupported DE */ }
  if (topbar) topbar.webContents.send('unread-changed', payload);
}

// ---------------------------------------------------------------------------
// Signed-in identity detection
// Teams web authenticates via MSAL, which caches the account (display name +
// UPN) in the partition's localStorage. We read it back to label the switcher.
// ---------------------------------------------------------------------------
const DETECT_JS = `(() => {
  const scan = (store) => {
    const out = [];
    try {
      for (let i = 0; i < store.length; i++) {
        const v = store.getItem(store.key(i));
        if (!v || v.charCodeAt(0) !== 123) continue; // quick '{' check
        try {
          const o = JSON.parse(v);
          if (o && o.username && (o.authorityType || o.homeAccountId)) {
            out.push({ email: String(o.username), name: String(o.name || '') });
          }
        } catch (_) {}
      }
    } catch (_) {}
    return out;
  };
  const found = scan(window.localStorage).concat(scan(window.sessionStorage));
  return found[0] || null;
})();`;

async function detectIdentity(entry) {
  if (!entry) return;
  const wc = entry.view.webContents;
  if (wc.isDestroyed()) return;
  let info;
  try {
    info = await wc.executeJavaScript(DETECT_JS, true);
  } catch (_) {
    return; // page not ready yet
  }
  if (!info || !info.email) return;

  const acc = entry.account;
  const displayName = info.name || info.email;
  if (acc.email === info.email && acc.displayName === displayName) return; // unchanged

  acc.email = info.email;
  acc.displayName = displayName;
  // Adopt the real name only while the label is still the generic default.
  if (/^Account \d+$/.test(acc.name)) acc.name = displayName;

  saveAccounts();
  sendAccounts();
  refreshBadges();
}

// ---------------------------------------------------------------------------
// Build an account web view
// ---------------------------------------------------------------------------
function createAccountView(account) {
  const partition = `persist:${account.id}`;
  const ses = session.fromPartition(partition);
  configureSession(ses);

  const view = new WebContentsView({
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });

  const wc = view.webContents;
  wc.setUserAgent(EDGE_UA);

  // Keep auth/SSO/Office popups inside the app; everything else -> browser.
  wc.setWindowOpenHandler(({ url }) => {
    let u;
    try { u = new URL(url); } catch { return { action: 'deny' }; }
    if (IN_APP_HOST_RX.test(u.hostname)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          webPreferences: { partition, contextIsolation: true },
        },
      };
    }
    if (u.protocol === 'http:' || u.protocol === 'https:') shell.openExternal(url);
    return { action: 'deny' };
  });

  wc.on('page-title-updated', (_e, title) => {
    const entry = views.get(account.id);
    if (!entry) return;
    entry.unread = parseUnread(title);
    refreshBadges();
  });

  const entry = { account, view, unread: 0, timer: null };
  views.set(account.id, entry);
  win.contentView.addChildView(view);

  // Detect the signed-in identity once loaded, then keep watching: sign-in
  // completes asynchronously and the user can change account in-page.
  wc.on('did-finish-load', () => detectIdentity(entry));
  entry.timer = setInterval(() => detectIdentity(entry), 6000);
  wc.on('destroyed', () => { if (entry.timer) clearInterval(entry.timer); });

  wc.loadURL(account.url || TEAMS_URL);
}

// ---------------------------------------------------------------------------
// Tray + window visibility
// ---------------------------------------------------------------------------
function appIcon() {
  const img = nativeImage.createFromPath(ICON_PATH);
  return img.isEmpty() ? null : img;
}

function showWindow() {
  if (!win) return;
  win.show();
  win.focus();
}

function toggleWindow() {
  if (!win) return;
  if (win.isVisible()) win.hide();
  else showWindow();
}

function updateTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show Teams', click: showWindow },
    { label: 'Hide', click: () => win && win.hide() },
    { type: 'separator' },
    {
      label: 'Start on login',
      type: 'checkbox',
      checked: !!settings.autostart,
      click: (item) => {
        settings.autostart = item.checked;
        applyAutostart();
        saveSettings();
        if (topbar) topbar.webContents.send('autostart', settings.autostart);
      },
    },
    {
      label: 'Start hidden in tray',
      type: 'checkbox',
      checked: !!settings.startHidden,
      click: (item) => {
        settings.startHidden = item.checked;
        saveSettings();
      },
    },
    { type: 'separator' },
    ...(updater
      ? [
          updateReady
            ? { label: 'Restart to update', click: () => { isQuitting = true; updater.quitAndInstall(); } }
            : { label: 'Check for updates', click: () => updater.checkForUpdates().catch(() => {}) },
          { type: 'separator' },
        ]
      : []),
    { label: 'Quit', click: () => { isQuitting = true; app.quit(); } },
  ]));
}

// Auto-update (Linux: electron-updater, AppImage only). No-op in dev.
function initUpdater() {
  if (!app.isPackaged) return;
  try {
    ({ autoUpdater: updater } = require('electron-updater'));
  } catch (err) {
    console.error('electron-updater unavailable:', err.message);
    updater = null;
    return;
  }
  updater.autoDownload = true;
  updater.on('update-downloaded', () => {
    updateReady = true;
    updateTrayMenu();
  });
  updater.on('error', (err) => console.error('updater error:', err && err.message));
  updater.checkForUpdates().catch(() => {});
  // Re-check every 6 hours while running.
  setInterval(() => updater.checkForUpdates().catch(() => {}), 6 * 60 * 60 * 1000);
  updateTrayMenu();
}

function buildTray() {
  if (tray) return;
  const icon = appIcon();
  tray = new Tray(icon ? icon.resize({ width: 22, height: 22 }) : nativeImage.createEmpty());
  tray.setToolTip('Teams (Linux)');
  tray.on('click', toggleWindow); // honoured by some Linux DEs; menu is the reliable path
  updateTrayMenu();
}

// ---------------------------------------------------------------------------
// App bootstrap
// ---------------------------------------------------------------------------
function createWindow() {
  const icon = appIcon();
  win = new BaseWindow({
    width: 1400,
    height: 900,
    minWidth: 820,
    minHeight: 600,
    title: 'Teams (Linux)',
    backgroundColor: '#1f1f1f',
    frame: false, // our top bar is the titlebar (switcher + window controls)
    show: !settings.startHidden, // start in the tray when requested
    ...(icon ? { icon } : {}),
  });

  // Closing hides to the tray; real quit goes through the tray's Quit item.
  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });

  topbar = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'topbar', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.contentView.addChildView(topbar);
  topbar.webContents.loadFile(path.join(__dirname, 'topbar', 'index.html'));

  topbar.webContents.on('did-finish-load', () => {
    sendAccounts();
    refreshBadges();
    topbar.webContents.send('maximized', win.isMaximized());
    topbar.webContents.send('autostart', !!settings.autostart);
    if (activeId) topbar.webContents.send('active-changed', activeId);
  });

  accounts = loadAccounts();
  for (const account of accounts) createAccountView(account);
  if (accounts.length) setActive(accounts[0].id);

  // Full-window overlay for themed modals; sits on top, hidden until needed.
  overlay = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'modal', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  overlay.setBackgroundColor('#00000000'); // transparent so the backdrop dims the app
  win.contentView.addChildView(overlay);
  overlay.webContents.on('did-finish-load', () => { overlayReady = true; });
  overlay.webContents.loadFile(path.join(__dirname, 'modal', 'index.html'));
  overlay.setVisible(false);

  // Re-layout on every window size change. Maximize/unmaximize/fullscreen don't
  // reliably emit 'resize' on Linux WMs, so bind them explicitly; the deferred
  // pass catches WMs that report final bounds a frame late.
  const onBoundsChange = () => {
    layout();
    setTimeout(layout, 30);
    if (topbar) topbar.webContents.send('maximized', win.isMaximized());
  };
  win.on('resize', layout);
  win.on('maximize', onBoundsChange);
  win.on('unmaximize', onBoundsChange);
  win.on('restore', onBoundsChange);
  win.on('enter-full-screen', onBoundsChange);
  win.on('leave-full-screen', onBoundsChange);

  buildTray();

  layout();
}

// IPC from the top bar
ipcMain.on('open-account-menu', (_e, pos) => popupAccountMenu(pos));
ipcMain.on('reload-active', () => {
  const entry = views.get(activeId);
  if (entry) entry.view.webContents.reload();
});
ipcMain.on('window:minimize', () => win && win.minimize());
ipcMain.on('window:toggle-maximize', () => {
  if (!win) return;
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
});
ipcMain.on('window:close', () => win && win.close());
ipcMain.on('set-autostart', (_e, on) => {
  settings.autostart = !!on;
  applyAutostart();
  saveSettings();
  updateTrayMenu();
  if (topbar) topbar.webContents.send('autostart', settings.autostart);
});

function addAccount() {
  const account = {
    id: `account-${Date.now()}`,
    name: `Account ${accounts.length + 1}`,
    color: COLORS[accounts.length % COLORS.length],
    url: TEAMS_URL,
    email: '',
    displayName: '',
  };
  accounts.push(account);
  createAccountView(account);
  saveAccounts();
  sendAccounts();
  setActive(account.id);
}

function removeAccount(id) {
  const entry = views.get(id);
  if (!entry) return;
  if (entry.timer) clearInterval(entry.timer);
  win.contentView.removeChildView(entry.view);
  try { entry.view.webContents.close(); } catch (_) { /* already gone */ }
  views.delete(id);
  accounts = accounts.filter((a) => a.id !== id);
  if (activeId === id) {
    activeId = null;
    if (accounts.length) setActive(accounts[0].id);
    else layout();
  }
  saveAccounts();
  sendAccounts();
  refreshBadges();
}

// The account switcher dropdown, popped under the top-bar button.
function popupAccountMenu(pos) {
  const items = accounts.map((a) => {
    const entry = views.get(a.id);
    const unread = entry ? entry.unread || 0 : 0;
    const org = a.email ? (a.email.split('@')[1] || '').split('.')[0] : '';
    const name = a.displayName || a.name;
    let label = name;
    if (org && org !== name) label += `  ·  ${org}`;
    if (unread) label += `   (${unread > 99 ? '99+' : unread})`;
    return { label, type: 'radio', checked: a.id === activeId, click: () => setActive(a.id) };
  });

  items.push({ type: 'separator' });
  items.push({ label: 'Add account', click: addAccount });
  if (accounts.length) {
    items.push({
      label: 'Remove account',
      submenu: accounts.map((a) => ({
        label: a.displayName || a.name,
        click: () => confirmRemoveAccount(a.id),
      })),
    });
  }

  const menu = Menu.buildFromTemplate(items);
  const opts = { window: win };
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
    opts.x = Math.round(pos.x);
    opts.y = Math.round(pos.y);
  }
  menu.popup(opts);
}

async function confirmRemoveAccount(id) {
  const a = accounts.find((x) => x.id === id);
  if (!a) return;
  const choice = await showModal({
    kind: 'confirm',
    title: `Remove "${a.displayName || a.name}"?`,
    detail: 'This removes the account from the switcher. The saved login session stays on disk.',
    confirmLabel: 'Remove',
    danger: true,
    cancelLabel: 'Cancel',
  });
  if (choice === 'confirm') removeAccount(id);
}

// ---------------------------------------------------------------------------
// Meeting deep links ("default Teams app")
// A "Join" in a calendar/Outlook alert reaches us via the msteams: scheme
// (the browser's Teams launcher page invokes it). We translate the meeting
// path to the web client's join route and open it on a chosen account.
// ---------------------------------------------------------------------------
const MEETING_PATH_RX = /^\/(l\/meetup-join|meet|l\/meeting)\b/i;

function meetingJoinUrl(raw) {
  if (!raw) return null;
  const m = /^(?:msteams|https?):(?:\/\/)?(.*)$/i.exec(String(raw).trim());
  if (!m) return null;
  let rest = m[1].replace(/^teams\.(?:microsoft|live)\.com/i, '');
  if (!rest.startsWith('/')) rest = '/' + rest;
  if (!MEETING_PATH_RX.test(rest)) return null; // only meeting links for now
  return 'https://teams.microsoft.com/v2/?meetingjoin=true#' + rest;
}

function deepLinkFromArgv(argv) {
  return (argv || []).find((a) =>
    /^msteams:/i.test(a) ||
    /^https?:\/\/teams\.(?:microsoft|live)\.com\/(?:l\/meetup-join|meet|l\/meeting)\b/i.test(a)
  ) || null;
}

function joinOnAccount(id, joinUrl) {
  const entry = views.get(id);
  if (!entry) return;
  setActive(id);
  if (win) { win.show(); win.focus(); }
  const wc = entry.view.webContents;
  const go = () => wc.loadURL(joinUrl).catch(() => {});
  // Don't navigate mid-load (cold start) — that leaves a white view. Wait for
  // the current load to settle, then route to the meeting.
  if (wc.isLoadingMainFrame()) wc.once('did-stop-loading', () => setTimeout(go, 400));
  else go();
}

async function handleDeepLink(raw) {
  const joinUrl = meetingJoinUrl(raw);
  if (!joinUrl) return;
  if (win) { win.show(); win.focus(); }
  if (accounts.length === 0) return;
  if (accounts.length === 1) { joinOnAccount(accounts[0].id, joinUrl); return; }

  // Always ask which account to join as (themed modal).
  const options = accounts.map((a) => ({
    id: a.id,
    label: a.displayName || a.name,
    sublabel: a.email || '',
    color: a.color || '#6264A7',
    initials: initials(a.displayName || a.name),
  }));
  const choice = await showModal({
    kind: 'choose',
    title: 'Join this Teams meeting as',
    detail: 'Choose which account should open the meeting.',
    options,
    cancelLabel: 'Cancel',
  });
  if (choice && choice !== '__cancel__' && views.has(choice)) joinOnAccount(choice, joinUrl);
}

// Single-instance lock: relaunching focuses the existing window.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (win) {
      if (!win.isVisible()) win.show();
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    const link = deepLinkFromArgv(argv);
    if (link) handleDeepLink(link);
  });

  app.on('before-quit', () => { isQuitting = true; });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null); // no Electron file menu / accelerators
    app.setAsDefaultProtocolClient('msteams'); // be the "Join in Teams" handler
    settings = loadSettings();
    if (typeof settings.autostart !== 'boolean') settings.autostart = true; // on by default
    if (typeof settings.startHidden !== 'boolean') settings.startHidden = false;
    applyAutostart();
    saveSettings();
    createWindow();
    const coldLink = deepLinkFromArgv(process.argv);
    if (coldLink) handleDeepLink(coldLink);
    initUpdater();
    app.on('activate', () => {
      if (BaseWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
