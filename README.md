# Teams (Linux) — multi-account wrapper

A lightweight **Electron** wrapper around Microsoft Teams web that gives Linux
the thing Microsoft never shipped here: **multiple Teams accounts in one app,
with a one-click account switcher** — built right into the titlebar.

> Unofficial project — not affiliated with, endorsed by, or sponsored by
> Microsoft. "Microsoft Teams" is a trademark of Microsoft Corporation; it's
> used here only to describe what this wrapper connects to.

Microsoft discontinued the native Teams client for Linux in 2022; everything on
Linux is the Teams *web* app. This project wraps it in Chromium (via Electron —
the same engine family the new Teams uses through Edge WebView2) so Teams serves
its **full** feature set: calls, meetings, screen share, and notifications.

## Why Electron and not Tauri

Teams feature-gates non-Chromium engines (the reason it's degraded in Firefox).
Tauri on Linux uses **WebKitGTK**, which would hit that same gating. Electron
bundles **Chromium**, guaranteeing the engine Teams expects. Bigger binary,
correct behaviour.

## Features

- **Top-bar account switcher** — the custom titlebar *is* the switcher: one
  avatar per account, click to switch. Add accounts with **+**; right-click an
  avatar to remove it. Frameless window with its own min/maximize/close
  controls (no Electron menu bar).
- **Auto-detected identity** — once you sign in, the avatar relabels itself with
  your real Microsoft display name + email (read from Teams' MSAL session cache).
  Accounts that share a name are told apart by their email domain on the chip.
- **System tray** — closing the window hides it to the tray (it keeps running for
  notifications); quit from the tray menu. The tray also toggles **Start on login**
  and **Start hidden in tray**.
- **"Default Teams app" deep links** — registers the `msteams:` URL scheme, so
  clicking **Join** in an Outlook/calendar alert opens the meeting *here*. A
  themed chooser asks which account to join as, then loads the meeting's
  pre-join screen on that account. (See [Default Teams app](#default-teams-app-deep-links).)
- **Fully isolated sessions** — each account has its own cookies/storage
  (`persist:<id>` partition); logins never collide.
- **Auth-aware link handling** — Microsoft SSO/Office popups stay in-app; real
  external links open in your default browser.
- **Screen-share picker** — choose any screen or window (multi-monitor friendly).
- **Camera / mic / notifications** granted automatically.
- **Unread badges** per account + an app badge count.
- **Edge user-agent** so Teams serves the full desktop web experience.

## Configure your accounts

You don't have to edit anything — hit **+** in the top bar to add an account and
sign in. The app generates a stable `id`, picks a colour, and persists it. To
pre-seed accounts (or set custom names/colours), edit [`accounts.json`](./accounts.json):

```json
{
  "accounts": [
    { "id": "work",   "name": "Work Inc",   "color": "#6264A7" },
    { "id": "client", "name": "Client X",   "color": "#0F7B6C" },
    { "id": "side",   "name": "Side Co",    "color": "#C4314B" }
  ]
}
```

- `id` — stable key for the isolated session. **Don't change it** once you've
  logged in, or that account's session is lost.
- `name` — tooltip + avatar initials. If left as the generic `Account N`, it's
  replaced automatically with your detected Microsoft display name after sign-in;
  set a custom name to keep your own label.
- `color` — avatar background.

On first run a user-editable copy is also written to the app's `userData` dir;
that copy wins if present.

## Run (development)

```bash
npm install
npm start
```

Sign into each account once — sessions persist between launches.

## Install

Grab the latest build from the [Releases](https://github.com/jariahh/linux-teams-wrapper/releases) page:

- **AppImage** (recommended) — `chmod +x linux-teams-wrapper-*.AppImage && ./linux-teams-wrapper-*.AppImage`.
  This build **auto-updates**: it checks GitHub on launch (and every 6 h),
  downloads new versions in the background, and applies them on next restart.
  You can also trigger a check from the tray menu.
- **.deb** — `sudo apt install ./linux-teams-wrapper_*.deb`. Convenient for
  apt-managed systems, but it does **not** self-update (re-download to upgrade).

## Default Teams app (deep links)

Make "Join" links from Outlook/calendar alerts open in this app. The app handles
the `msteams:` URL scheme; the browser's Teams launcher invokes it, and the OS
hands it to us. Ensure your `.desktop` launcher declares the scheme and is set as
the default handler:

```ini
# ~/.local/share/applications/teams-linux-wrapper.desktop
Exec="/path/to/Teams-Linux.AppImage" %u
MimeType=x-scheme-handler/msteams;
```

```bash
update-desktop-database ~/.local/share/applications
xdg-mime default teams-linux-wrapper.desktop x-scheme-handler/msteams
# verify:
xdg-mime query default x-scheme-handler/msteams   # -> teams-linux-wrapper.desktop
```

When a meeting link arrives, a chooser asks **which account** to join as (meeting
links aren't account-specific), then that account loads the meeting's pre-join
screen. Notes: the reliable form is the `https://teams.microsoft.com/l/meetup-join/…`
/ `…/meet/…` link translated to the web join route — the app does this internally.

## Build a distributable

```bash
npm run dist        # AppImage + .deb in dist/
```

The app icon at `assets/icon.png` is generated by `npm run make-icon` (a rounded
purple tile with a "T"); replace that file with your own to rebrand.

### Releasing (and how auto-update works)

Releases are built and published by GitHub Actions
([`.github/workflows/release.yml`](./.github/workflows/release.yml)) whenever a
`v*` tag is pushed. The job builds the AppImage + .deb and publishes them to a
GitHub Release along with `latest-linux.yml` — the feed installed AppImages poll
via [`electron-updater`](https://www.electron.build/auto-update). No secrets or
code-signing needed; it uses the repo's built-in `GITHUB_TOKEN`.

To cut a release, bump the version (this commits and creates the tag), then push it:

```bash
npm version patch       # 0.1.0 -> 0.1.1, commits + tags v0.1.1
git push --follow-tags
```

Auto-update kicks in for the *next* release after one is installed from a
published build. **Full details — CI steps, client update behaviour, version
rules, and troubleshooting — are in [`docs/RELEASING.md`](./docs/RELEASING.md).**

## Notes / limitations

- **Screen sharing on Wayland** needs PipeWire + xdg-desktop-portal. On X11
  (current setup) it works out of the box.
- Unread counts are parsed from the page title, so they track Teams' own
  taskbar badge behaviour.
- The tray icon uses the StatusNotifier/AppIndicator protocol. KDE and most
  desktops show it out of the box; **GNOME** needs the *AppIndicator and
  KStatusNotifier Support* extension. Without a visible tray, use **Start on
  login** but leave **Start hidden** off so the window always appears.

## License

[MIT](./LICENSE) © Jariah Holsapple
