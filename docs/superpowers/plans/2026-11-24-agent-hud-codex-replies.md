# Codex Replies and the Full Reply Message Implementation Plan

🕷️

```
╔═════════════╦══════════════════════════════════════════════╦═════════════╗
║ MARVEL      ║                                              ║  APPROVED   ║
║ COMICS      ║     A M A Z I N G   S P I D E R - M A N      ║   BY THE    ║
║ GROUP       ║                  #229 - 230                  ║ COMICS CODE ║
║ 60¢ · 1982  ║                                              ║  AUTHORITY  ║
╠═════════════╩══════════════════════════════════════════════╩═════════════╣
║                                                                          ║
║      " N O T H I N G  C A N  S T O P  T H E  J U G G E R N A U T "       ║
║                                                                          ║
║                     ROGER STERN  ◆  1982  ◆  TIER 3                      ║
║                      multi-module, needs sequencing                      ║
╟──────────────────────────────────────────────────────────────────────────╢
║  WHY THIS ISSUE                                                          ║
║  A two-parter: the full message on the reply card, then replies for      ║
║  Codex. The stubborn blocker is Codex itself: its own answer format, a   ║
║  bridge that waits 5 s, and hook trust that a timeout change resets.     ║
╟──────────────────────────────────────────────────────────────────────────╢
║  ROGUES GALLERY                                                          ║
║  ◆ GREEN GOBLIN   the Stop hook timeout change resets Codex              ║
║                   trust; unapproved, Codex skips the HUD's Stop          ║
║  ◆ CHAMELEON      the Codex app and extension may run Stop               ║
║                   hooks unlike the CLI (only the CLI tested)             ║
║  ◆ THE SPOT       ~/.codex/hooks.json is shared with other               ║
║                   tools: positions must never move                       ║
║  ◆ SCORPION       Codex's own continuation cap is unknown                ║
╚══════════════════════════════════════════════════════════════════════════╝
```

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:**
- The reply card shows the whole last message in a bounded box with a thin scrollbar.
- "Wait for my reply" works for Codex chats, answered in Codex's own format.

**Architecture:**
- `cards.js`/`cards.css` render the full quote.
- `answers.js` picks the answer shape by source.
- `hook-server.js` holds opted-in Codex Stops.
- The Codex bridge and the HUD's `~/.codex/hooks.json` entry give Stop a reply-length timeout. Start-up upgrades existing installs in place and re-trusts them.
- `hud.js` shows the toggle on Codex rows.

**Tech Stack:** Electron 44, ES modules (the bridge is CommonJS `.cjs`), `node --test` (Node 20).

**Spec:** `docs/superpowers/specs/2026-11-24-agent-hud-codex-replies-design.md`

## Global Constraints

- **Quote cap:** reuse `PLAN_MAX` (20000) from cards.js. Longer text is cut and ends with `…`.
- **Quote box:** `max-height` in `em` (about 8 lines), `overflow-y: auto`, `scrollbar-width: thin`.
- **Codex reply answer:** `{ decision: 'block', reason: REPLY_FRAME + text }`. The Claude reply answer is unchanged (v1.8 `additionalContext`).
- **Bridge:** `timeoutFor('Stop') === 590000`, `timeoutFor('PermissionRequest') === 590000`, 5000 for everything else. Fail-open stays: every error path prints nothing and exits 0.
- **`~/.codex/hooks.json`:** the HUD's hook timeout is 600 for `PermissionRequest` and `Stop`, 10 for the rest. Positions never move.
- **Codex holds:** a Codex `Stop` with no running background task, from a chat that's opted in and under the cap, is held as `reply`. Codex never consults `isInteractive`.
- **Never** let a dev or test run write `~/.codex/hooks.json` (`AGENT_HUD_CODEX_HOOKS_PATH` unset in dev).
- Test names for this feature carry the ID `v1.9`.

## Review Focus

1. **Upgrading an existing install whose Stop hook has `timeout: 10`:**
   - start-up rewrites only the HUD's entries, in place;
   - foreign hooks (pixel-agents, impeccable) and every position stay as they were;
   - it then re-trusts (auto) or shows the approve balloon once, not every start (Task 3).
2. **The HUD is closed while Codex hits Stop:** the bridge fails to connect in about 2 s, prints nothing and exits 0. Codex is never held for 590 s (Task 3).
3. **A Codex Stop when the chat isn't opted in:** answered at once with an empty body, so no slowdown (Task 3).
4. **A reply-card quote with markup, or 20,000+ characters:** escaped, capped, never breaking the card layout (Task 1).
5. **A Codex row's toggle while the chat is in a turn, and the cap:** behaves exactly like Claude's (store logic is shared) (Task 4).

---

### Task 1: The full message on the reply card

**Files:** Modify `src/renderer/cards.js` (`replyCard`), `src/renderer/cards.css` (`.said`). Test `test/hud-render.test.js`.

- [ ] **Step 1: Failing tests.** Replace the test `renderCard reply shows the first 200 chars of last_assistant_message` with:

```js
test('v1.9: the reply card quotes the whole last message (capped at PLAN_MAX), escaped', () => {
  const long = 'All nine screens are exported. '.repeat(40); // 1240 chars
  const html = renderCard(reply(long));
  assert.ok(html.includes(long.trimEnd()), 'not cut at 200 any more');
  assert.ok(html.includes('class="ans parch'));
  assert.ok(html.includes('placeholder="Reply…"'));
  assert.ok(html.includes('No reply'));
  const huge = renderCard(reply('x'.repeat(PLAN_MAX + 50)));
  assert.ok(huge.includes('x'.repeat(PLAN_MAX) + '…'));
  assert.ok(!huge.includes('x'.repeat(PLAN_MAX + 1)));
  assert.ok(!renderCard(reply(XSS)).includes('<img'));
});
test('v1.9: the quote box is bounded and scrolls with a thin scrollbar', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../src/renderer/cards.css', import.meta.url), 'utf8');
  const said = /\.said\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(said, /max-height:\s*[\d.]+em/);
  assert.match(said, /overflow-y:\s*auto/);
  assert.match(said, /scrollbar-width:\s*thin/);
});
```

(Import `PLAN_MAX` from cards.js if the file doesn't already.)
- [ ] **Step 2: Run** `node --test test/hud-render.test.js` → FAIL. **Step 3: Implement.** Keep the `“…”` quote marks. Give the box a little right padding so the text clears the scrollbar, and a quiet parchment thumb colour (`scrollbar-color`). **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit:** `feat: the reply card shows the whole last message in a scrolling box`

---

### Task 2: Answer each app in its own format

**Files:** Modify `src/main/answers.js` (`stopReply(text, source)`), `src/main/wiring.js` (`encodeAnswer` reply case passes `item.source`). Test `test/answers.test.js`, `test/wiring.test.js`.

**Interfaces:** Produces `stopReply(text, source = 'claude')`:
- `source === 'codex'` → `{ decision: 'block', reason: REPLY_FRAME + text }`;
- otherwise → the v1.8 shape.

- [ ] **Step 1: Failing tests.**

```js
// answers.test.js
test('v1.9: a Codex reply uses decision:block (Codex ignores additionalContext; Spike 15), framed the same', () => {
  assert.deepEqual(stopReply('go on', 'codex'), { decision: 'block', reason: REPLY_FRAME + 'go on' });
  assert.deepEqual(stopReply('go on'), stopReply('go on', 'claude'));
  assert.ok('hookSpecificOutput' in stopReply('go on', 'anything-else'), 'anything not codex counts as Claude');
});
// wiring.test.js (use the file's `reply` item fixture)
test('v1.9: encodeAnswer answers a Codex reply card in Codex\'s format', () => {
  const cx = { ...reply, source: 'codex' };
  assert.deepEqual(encodeAnswer(cx, { kind: 'reply', text: 'carry on' }), stopReply('carry on', 'codex'));
  assert.deepEqual(encodeAnswer(reply, { kind: 'reply', text: 'carry on' }), stopReply('carry on'));
});
```

- [ ] **Step 2: Run** both files → FAIL. **Step 3: Implement.** **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit:** `feat: replies to Codex chats use Codex's continue format`

---

### Task 3: Codex Stops can be held: hook server, bridge, hooks.json, upgrade

**Files:** Modify `src/main/hook-server.js` (Codex branch), `resources/codex-bridge.cjs` (`timeoutFor`), `src/main/codex-hooks.js` (`ourHook`, new exported `codexHooksStale(doc, command)`), `src/main/main.js` (`upgradeCodexHooks` uses `codexHooksStale`). Test `test/hook-server.test.js`, `test/codex-bridge.test.js`, `test/codex-hooks.test.js`.

**Interfaces:**
- Produces `codexHooksStale(doc, command) -> boolean`. It's true when the doc holds the legacy command, or any HUD hook (current or legacy command) whose fields differ from what `installCodexHooks` would write. A doc with no HUD hooks is never stale (nothing to upgrade). The existing `hasLegacyCodexHooks` stays exported.

- [ ] **Step 1: Failing tests.**
  - **`hook-server.test.js`:** rewrite the test `v2: codex AskUserQuestion and codex Stop with reply opt-in are not held`. A Codex AskUserQuestion is still not held. A Codex `Stop` with `replyOptIn: () => true` *is* held as `kind: 'reply'` with `source: 'codex'`. With `replyOptIn: () => false` it's answered at once with an empty body. With `background_tasks: [{ status: 'running' }]` it isn't held. Rename it `v1.9: codex Stop is held as a reply only when opted in; codex AskUserQuestion never`.
  - **`codex-bridge.test.js`:** change the timeout test to `v1.9: timeoutFor: 590000 for PermissionRequest and Stop, 5000 for others`, asserting `timeoutFor('Stop') === 590000`.
  - **`codex-hooks.test.js`:**
    - in `install appends ours last…`, the expected timeout becomes `ev === 'PermissionRequest' || ev === 'Stop' ? 600 : 10`;
    - add the test below.

```js
test('v1.9: codexHooksStale: an old Stop timeout or the legacy command is stale; current, foreign-only or empty is not', () => {
  const cur = installCodexHooks(foreignDoc(), OURS).doc;
  assert.equal(codexHooksStale(cur, OURS), false);
  const old = clone(cur);
  for (const g of old.hooks.Stop) for (const h of g.hooks) if (h.command === OURS) h.timeout = 10;
  assert.equal(codexHooksStale(old, OURS), true);
  const fixed = installCodexHooks(old, OURS);
  assert.deepEqual(fixed.doc.hooks.Stop.map((g) => g.hooks.map((h) => h.command)), cur.hooks.Stop.map((g) => g.hooks.map((h) => h.command)), 'positions kept');
  assert.equal(codexHooksStale(fixed.doc, OURS), false);
  assert.equal(codexHooksStale(foreignDoc(), OURS), false, 'not installed: nothing to upgrade');
  assert.equal(codexHooksStale({}, OURS), false);
  assert.equal(codexHooksStale(legacyDoc(), NEW), true);
});
```

(Use the file's own `foreignDoc`, `clone`, `legacyDoc`, `NEW` helpers. Add `codexHooksStale` to the import.)
- [ ] **Step 2: Run** the three files → FAIL. **Step 3: Implement.**
  - In the hook server's Codex branch, add `else if (event === 'Stop' && !bgRunning && replyOptIn(sessionId)) kind = 'reply';`.
  - `timeoutFor`: 590000 for PermissionRequest and Stop.
  - `ourHook`: 600 for PermissionRequest and Stop.
  - `codexHooksStale` reuses `installCodexHooks` on HUD-present docs: present ∧ `changed`, or legacy.
  - In `upgradeCodexHooks`, replace the `hasLegacyCodexHooks` guard with `codexHooksStale`, and keep its re-trust/balloon flow. Update its comment.
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit:** `feat: Codex Stops can be held for a reply (bridge and hook timeouts; hooks upgrade in place on start)`

---

### Task 4: The toggle on Codex rows; docs; live check

**Files:** Modify `src/renderer/hud.js` (`renderRow`: the wait button for Codex too), `CLAUDE.md`, `spikes/SPIKES.md`. Test `test/hud-render.test.js`.

- [ ] **Step 1: Failing test.** In `Codex row: tag before the class…`, change `assert.ok(!cx.includes('data-act="wait"'))` to `assert.ok(cx.includes('data-act="wait"'), 'v1.9: Codex rows can wait for a reply too')`, and rename the test to `v1.9 Codex row: tag before the class, Codex sprite and familiars, a wait button; Claude row has no tag`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement:** remove the Codex exclusion around the wait button. **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Docs.**
  - `CLAUDE.md`: "Codex rows have no 'wait for my reply' toggle and no side-question `?` or dot" becomes "Codex rows have no side-question `?` or dot". "590 s for `PermissionRequest`, 5 s for every other event" becomes "590 s for `PermissionRequest` and `Stop`, 5 s for every other event".
  - `spikes/SPIKES.md`: add `## Spike 15 - Codex Stop continuation (2026-11-24, Codex 0.167.0-alpha.4.1)` with the block/context results and the trust-hash fact from the spec. Add `## Live check - Codex replies and the full message (v1.9)`.
- [ ] **Step 6: Live check.**
  - **Setup:**
    - Run the dev HUD (temp userData, port 47911, `--remote-debugging-port=9333`), backing up and restoring the spike settings.
    - Write a temp `APPDATA\agent-hud\config.json` with the dev HUD's port and secret (read from the temp userData `config.json`).
    - Run `codex exec` in a scratch folder with `-c hooks.<Event>=...` overrides for SessionStart, UserPromptSubmit and Stop. They point at a `.cmd` that sets that `APPDATA` and runs `node <repo>\resources\codex-bridge.cjs`.
    - Nothing touches `~/.codex`. Write scripts with the Write tool, not heredocs.
  - **Check:**
    - the Codex row appears;
    - opting it in via CDP before the Stop gives a held reply card;
    - a panel reply makes Codex carry on with it (stdout shows the reply's word);
    - the quote box scrolls on a long message (screenshot).
  - Record the results in the SPIKES.md section. Add a by-hand checklist: interactive Codex CLI, Codex in VS Code and the Codex app, each answering "shows Running hooks while the card waits / carries on after a reply", plus "after installing 0.2.x: trust prompt or auto-trust".
- [ ] **Step 7: Commit:** `feat: Codex rows can wait for a reply`
