# About and License Implementation Plan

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

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The tray has "About Agent HUD" (version, copyright, GPL v3, View license, Open on GitHub), and the installer shows the license.

**Architecture:** Pure `aboutBox`/`aboutAction` in `wiring.js`; `main.js` adds the tray item and shows a native message box; `package.json` ships `LICENSE` as an extra resource and sets `nsis.license`.

**Tech Stack:** Electron 44, ES modules, `node --test` (Node 20).

**Spec:** `docs/superpowers/specs/2026-11-27-agent-hud-about-license-design.md`

## Global Constraints

- Copy, exact:
  - title `About Agent HUD`;
  - message `Agent HUD <version>`;
  - detail `Copyright © 2026 christodoulos-bistas\nFree software under the GNU General Public License v3. It comes with no warranty.\n\nThe source code is on GitHub.`;
  - buttons `['View license', 'Open on GitHub', 'OK']`, with `defaultId` and `cancelId` 2.
- Repo URL `https://github.com/christodoulos-bistas/agent-hud`; license fallback URL `https://github.com/christodoulos-bistas/agent-hud/blob/main/LICENSE`.
- The HUD never takes focus: the message box has no parent window.
- Commits: author `christodoulos-bistas <200654822+christodoulos-bistas@users.noreply.github.com>`, no co-author line.
- Test names carry the ID `v1.10`.

## Review Focus

1. **`LICENSE` missing from the install folder** (a damaged install): "View license" opens the GitHub license page and never throws out of the tray click (Task 2).
2. **A dev run** (`npm run dev`): "View license" finds the repo-root `LICENSE` (Task 2).
3. **The box is dismissed with Esc or the window's ✕:** nothing opens (`cancelId` 2 → `aboutAction` null) (Task 1).

---

### Task 1: The About box content, and shipping the license

**Files:** Modify `src/main/wiring.js` (new `aboutBox`, `aboutAction`, `ABOUT_URLS`), `package.json` (`build.extraResources`, `build.nsis.license`). Test `test/wiring.test.js`.

**Interfaces:** Produces:
- `aboutBox(version: string) -> { title, message, detail, buttons, defaultId, cancelId }`;
- `aboutAction(index: number) -> 'license' | 'github' | null`;
- `ABOUT_URLS = { repo, license }`.

- [ ] **Step 1: Failing tests**

```js
test('v1.10: the About box says version, copyright and GPL v3, with View license / Open on GitHub / OK', () => {
  const b = aboutBox('1.2.5');
  assert.equal(b.title, 'About Agent HUD');
  assert.equal(b.message, 'Agent HUD 1.2.5');
  assert.equal(b.detail, 'Copyright © 2026 christodoulos-bistas\nFree software under the GNU General Public License v3. It comes with no warranty.\n\nThe source code is on GitHub.');
  assert.deepEqual(b.buttons, ['View license', 'Open on GitHub', 'OK']);
  assert.equal(b.defaultId, 2); assert.equal(b.cancelId, 2);
  assert.deepEqual([0, 1, 2, -1, undefined].map(aboutAction), ['license', 'github', null, null, null]);
  assert.equal(ABOUT_URLS.repo, 'https://github.com/christodoulos-bistas/agent-hud');
  assert.equal(ABOUT_URLS.license, 'https://github.com/christodoulos-bistas/agent-hud/blob/main/LICENSE');
});
test('v1.10: the installer shows the license and the app ships it', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pkg.build.nsis.license, 'LICENSE');
  assert.ok(pkg.build.extraResources.some((r) => (typeof r === 'string' ? r === 'LICENSE' : r.from === 'LICENSE')), 'LICENSE goes to resources/');
  assert.ok(fs.existsSync(path.join(import.meta.dirname, '..', 'LICENSE')));
});
```

- [ ] **Step 2: Run** `node --test test/wiring.test.js` → FAIL. **Step 3: Implement.** For the extra resource use `{ "from": "LICENSE", "to": "LICENSE" }`. **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit:** `feat: About box content and the license shipped with the app and shown by the installer`

---

### Task 2: The tray item

**Files:** Modify `src/main/main.js` (tray menu, new `showAbout()`). Test `test/main-order.test.js`.

**Interfaces:** Consumes `aboutBox`, `aboutAction`, `ABOUT_URLS` (Task 1).

- [ ] **Step 1: Failing test** (the file's source-order style):

```js
test('v1.10: the tray has "About Agent HUD" just before Quit, and About never throws', () => {
  const about = src.indexOf("label: 'About Agent HUD'");
  assert.ok(about > 0 && about < src.indexOf("label: 'Quit'"), 'About sits before Quit');
  const fn = src.slice(src.indexOf('function showAbout'), src.indexOf('\n}\n', src.indexOf('function showAbout')));
  assert.match(fn, /aboutBox\(app\.getVersion\(\)\)/);
  assert.match(fn, /ABOUT_URLS\.license/, 'falls back to the GitHub license page');
});
```

- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.**
  - `showAbout()` is guarded (a throw only logs). It calls `dialog.showMessageBox(aboutBox(app.getVersion()))` with no parent window.
  - On `'license'`: open `path.join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'LICENSE')` with `shell.openPath` if it exists, else `shell.openExternal(ABOUT_URLS.license)`.
  - On `'github'`: `shell.openExternal(ABOUT_URLS.repo)`.
  - Add `{ label: 'About Agent HUD', click: () => showAbout() }` just before the separator that precedes Quit.
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Build check:** `npm run build:win` (with `ELECTRON_RUN_AS_NODE` unset) succeeds, and `dist/win-unpacked/resources/LICENSE` exists, with its first line `GNU GENERAL PUBLIC LICENSE`. A dev-run look at the box is optional, since the dialog is native.
- [ ] **Step 6: Commit:** `feat: About Agent HUD in the tray`
