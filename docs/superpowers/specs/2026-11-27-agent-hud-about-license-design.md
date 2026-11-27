# Agent HUD: the license in the app (About in the tray, a license page in the installer) (short design)

Status: approved · 27 November 2026 · from `main` 513649c

🕷️

```
╔═════════════╦══════════════════════════════════════════════╦═════════════╗
║ MARVEL      ║                                              ║  APPROVED   ║
║ COMICS      ║        A M A Z I N G   F A N T A S Y         ║   BY THE    ║
║ GROUP       ║                     #15                      ║ COMICS CODE ║
║ 12¢ · 1962  ║                                              ║  AUTHORITY  ║
╠═════════════╩══════════════════════════════════════════════╩═════════════╣
║                                                                          ║
║                         " S P I D E R - M A N "                          ║
║                                                                          ║
║                STAN LEE & STEVE DITKO  ◆  1962  ◆  TIER 2                ║
║                       a few files, one clear seam                        ║
╟──────────────────────────────────────────────────────────────────────────╢
║  WHY THIS ISSUE                                                          ║
║  The origin story: the app learns to say who made it and on what terms.  ║
║  Small and self-contained, like the one-shot that started it all; it     ║
║  just touches the tray, the installer and the packaging.                 ║
╟──────────────────────────────────────────────────────────────────────────╢
║  ROGUES GALLERY                                                          ║
║  ◆ CHAMELEON      LICENSE lives in resources/ when installed but         ║
║                   at the repo root in a dev run: two paths               ║
║  ◆ SCORPION       the installer's license page asks "I agree",           ║
║                   though the GPL needs no acceptance to use              ║
╚══════════════════════════════════════════════════════════════════════════╝
```

## Intent

Agent HUD is now GPL v3 (513649c). People who install it from the release never see the repo, so the user
agreed the app should show its license itself. That means a tray "About" item and a license page in the
installer.

## Today

- The tray menu ends with "Open side-question logs", "Start with Windows", a separator and "Quit". There is no
  About item.
- The NSIS installer is assisted (`oneClick: false`). electron-builder's `nsis.license` option adds a license
  page.
- `LICENSE` isn't shipped with the app: `build.files` is `src/**` and `package.json`, and `extraResources` holds
  only the two Codex bridge files.

## Design

1. **Tray: "About Agent HUD"**, just above "Quit". It opens a native message box, with no extra window. The HUD
   window never takes focus (the box belongs to no window, like the existing dialogs).
   - Title: `About Agent HUD`.
   - Message: `Agent HUD <version>` (from `app.getVersion()`).
   - Detail, exactly:
     `Copyright © 2026 christodoulos-bistas`, a newline,
     `Free software under the GNU General Public License v3. It comes with no warranty.`, a blank line, then
     `The source code is on GitHub.`
   - Buttons: `View license`, `Open on GitHub`, `OK` (default and cancel: `OK`).
     - `View license` opens the shipped `LICENSE` in the default text viewer (`shell.openPath`).
     - `Open on GitHub` opens `https://github.com/christodoulos-bistas/agent-hud`.
2. **Ship the license.** `extraResources` also copies `LICENSE` to `resources/LICENSE`. The app finds it at
   `process.resourcesPath/LICENSE` when packaged, and at the repo root in a dev run. If the file is missing,
   `View license` opens the GitHub license page instead.
3. **Installer license page.** Set `nsis.license: "LICENSE"`. The assisted installer then shows the GPL text
   before the install folder page. NSIS's standard page wording stays.
4. **Testable seam:** a pure `aboutBox(version)` in `wiring.js` returns `{ title, message, detail, buttons,
   defaultId, cancelId }`, and `aboutAction(index)` maps the clicked button to `'license' | 'github' | null`.

## Claude's calls (the user can override)

- **A native message box, not an HTML window.** It's simpler, keeps the HUD's no-focus rule, and is the same
  look as the first-run dialogs.
- **The installer keeps NSIS's standard "I agree" license page.** NSIS has no page that just shows text, and
  agreeing to a license is familiar to users. The GPL doesn't require it, but it does no harm.

## Testing

- **Unit:** `aboutBox` (exact strings, the version shown, buttons and ids) and `aboutAction`.
- **Package check:** `package.json` sets `nsis.license` to `LICENSE`, and `extraResources` ships `LICENSE`.
- **Source order:** the tray menu has `About Agent HUD` just before `Quit`.
- **Build check:** `npm run build:win` succeeds, and `dist/win-unpacked/resources/LICENSE` exists.
- **By hand:** install, see the license page, then use the tray About with both buttons.
