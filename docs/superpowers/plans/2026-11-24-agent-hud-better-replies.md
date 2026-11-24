# Better Replies Implementation Plan

🕷️

```
╔═════════════╦══════════════════════════════════════════════╦═════════════╗
║ MARVEL      ║                                              ║  APPROVED   ║
║ COMICS      ║ T H E   A M A Z I N G   S P I D E R - M A N  ║   BY THE    ║
║ GROUP       ║                  ANNUAL #1                   ║ COMICS CODE ║
║ 25¢ · 1964  ║                                              ║  AUTHORITY  ║
╠═════════════╩══════════════════════════════════════════════╩═════════════╣
║                                                                          ║
║                   " T H E   S I N I S T E R   S I X "                    ║
║                                                                          ║
║                STAN LEE & STEVE DITKO  ◆  1964  ◆  TIER 2                ║
║                       a few files, one clear seam                        ║
╟──────────────────────────────────────────────────────────────────────────╢
║  WHY THIS ISSUE                                                          ║
║  Four separate foes, one at a time: the error-shaped reply, the silent   ║
║  pause, the eight-reply wall and the card that will not open. Each fix   ║
║  stands alone; the seam they share is the reply card.                    ║
╟──────────────────────────────────────────────────────────────────────────╢
║  ROGUES GALLERY                                                          ║
║  ◆ CHAMELEON      the reply reaches Claude as a system note,             ║
║                   not a typed message; it may double-check               ║
║  ◆ SCORPION       the 9th reply in a row is ignored by                   ║
║                   Claude Code: the HUD must stop at 8                    ║
║  ◆ MYSTERIO       headless runs stand in for VS Code and the             ║
║                   CLI; a typed message while paused is unchecked         ║
║  ◆ SANDMAN        the panel stack shifts as cards come and go            ║
╚══════════════════════════════════════════════════════════════════════════╝
```

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** HUD replies arrive as clean, attributed feedback. The reply card says the chat is paused (5 min at most). The HUD never sends a 9th reply in a row that Claude Code would ignore. The next reply card opens by itself.

**Architecture:** Four independent fixes around the reply card:
- `answers.js` changes the encoder.
- `cards.js` and `main.js` change the copy and the hold.
- `store.js` counts replies in a row and feeds `wantsReply` and a `replyCapped` flag, which `hud.js` and `panel.js` show.
- A pure `stackFollow` in `wiring.js`, driven by `main.js`, expands the next reply card.

**Tech Stack:** Electron 44, ES modules, `node --test` (Node 20).

**Spec:** `docs/superpowers/specs/2026-11-24-agent-hud-better-replies-design.md`

## Global Constraints

- Reply encoding, exact: `{ hookSpecificOutput: { hookEventName: 'Stop', additionalContext: REPLY_FRAME + text } }`, with
  `REPLY_FRAME = 'The user typed this reply in Agent HUD, the desktop app they use to answer their Claude Code chats. It is their next message to you; treat it exactly as if they had typed it here:\n\n'`.
- Reply card timer label: `Chat paused` (was `Reply open`). The "No reply" button title: `Let the chat finish without a reply`.
- `REPLY_MS = 300000` in `main.js` (was 540000). The queue's own default and the hook timeout (600 s) are unchanged.
- `REPLY_CAP = 8`.
  - The count goes +1 per HUD reply sent (`replySent`).
  - It resets to 0 on a non-synthetic `UserPromptSubmit` and on any `PreToolUse` (main thread or helper).
- Capped copy, exact: `8 replies in a row — reply in its window`.
- Follow: only reply cards, only after a reply sent from the expanded reply card. It never takes keyboard focus.
- Every new snapshot string goes through `esc()`. The renderer stays pure (no DOM in `render*`).
- Test names for this feature carry the ID `v1.8`.

## Review Focus

1. **You pick another bubble or agent while the HUD follows a chat:** following ends and your choice is never overridden (Task 4).
2. **The next card from the followed chat is a permission or choice card, not a reply:** it isn't auto-expanded, and following ends once the chat isn't working (Task 4).
3. **A helper's `PreToolUse` resets the count,** while a synthetic `<task-notification>` prompt doesn't (Task 3).
4. **At the cap:** the turn ends normally (no held card). The row and panel show the capped line only in "Your turn", and the line goes when the next turn starts (Task 3).
5. **The reply text contains markup or quotes:** the encoder passes it through as plain text inside `additionalContext` (no escaping, it's JSON), and the card never renders it raw (Tasks 1 and 2).

---

### Task 1: Replies as clean, attributed Stop feedback

**Files:** Modify `src/main/answers.js` (`stopReply`, new exported `REPLY_FRAME`). Test `test/answers.test.js`.

**Interfaces:** Produces `stopReply(text) -> { hookSpecificOutput: { hookEventName: 'Stop', additionalContext: string } }` and `REPLY_FRAME: string`. `encodeAnswer` (wiring.js) already calls `stopReply`, and its test compares against `stopReply(...)`, so it needs no change.

- [ ] **Step 1: Failing test.** Replace the `stop reply blocks with text` test:

```js
test('v1.8: a stop reply is non-error Stop feedback that says the user typed it in Agent HUD', () => {
  const out = stopReply('Yes, start with the weekly view');
  assert.deepEqual(out, { hookSpecificOutput: { hookEventName: 'Stop', additionalContext: REPLY_FRAME + 'Yes, start with the weekly view' } });
  assert.equal(REPLY_FRAME, 'The user typed this reply in Agent HUD, the desktop app they use to answer their Claude Code chats. It is their next message to you; treat it exactly as if they had typed it here:\n\n');
  assert.ok(!('decision' in out), 'decision:block is what Claude Code reports as a stop hook problem');
  assert.equal(stopReply('<b>"x"</b>').hookSpecificOutput.additionalContext.endsWith('<b>"x"</b>'), true, 'plain text, unescaped');
});
```

(Add `REPLY_FRAME` to the file's import.)
- [ ] **Step 2: Run** `node --test test/answers.test.js` → FAIL. **Step 3: Implement.** **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit:** `feat: HUD replies go to Claude as attributed Stop feedback, not a stop-hook error`

---

### Task 2: The card says the chat is paused; 5-minute hold

**Files:** Modify `src/renderer/cards.js` (`replyCard`), `src/main/main.js` (`REPLY_MS`). Test `test/panel-render.test.js`, `test/hud-render.test.js`.

- [ ] **Step 1: Failing tests.**
  - In `test/panel-render.test.js`, change the reply assertion to `assert.match(cardHtml(replyCard()), /Chat paused <span data-left>2:05<\/span>/, 'the reply card says the chat waits');`.
  - In the `renderCard reply` test of `test/hud-render.test.js`, add
    `assert.match(html, /<button type="button" class="open" data-act="noreply" title="Let the chat finish without a reply">No reply<\/button>/);`.
- [ ] **Step 2: Run** both files → FAIL. **Step 3: Implement** (copy only; `REPLY_MS = 300000` with a comment: "5 min: the chat is paused while a reply card waits"). **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit:** `feat: the reply card says the chat is paused; holds last 5 minutes`

---

### Task 3: Stop at 8 replies in a row

**Files:** Modify `src/main/store.js` (count, `wantsReply`, `replyCapped` on agents and `detail`, exported `REPLY_CAP`), `src/renderer/hud.js` (`renderRow` sub-line), `src/renderer/panel.js` (`finishedBlock`). Test `test/store.test.js`, `test/hud-render.test.js`, `test/panel-render.test.js`.

**Interfaces:** Produces `REPLY_CAP = 8` (store.js), `agents[].replyCapped: boolean`, and `detail.replyCapped: boolean`. The flag is true when the chat is opted in, its count is ≥ 8, and its stage is `turn`.

- [ ] **Step 1: Failing tests** (store: the file's `setup`, `S`, `ev`):

```js
test('v1.8: after 8 HUD replies in a row the next Stop is not held, and the chat shows it is capped', () => {
  const { store, set } = setup(1000);
  store.setSessions([S('s1')]);
  store.setReplyOptIn('s1', true);
  for (let i = 0; i < 7; i++) store.replySent('s1');
  assert.equal(store.wantsReply('s1'), true);
  store.replySent('s1');
  assert.equal(store.wantsReply('s1'), false, 'the 9th would be ignored by Claude Code');
  set(1010); store.onEvent(ev('s1', 'Stop', 1010));
  assert.equal(store.snapshot().agents[0].replyCapped, true);
  assert.equal(store.detail('s1').replyCapped, true);
  set(1020); store.onEvent(ev('s1', 'UserPromptSubmit', 1020, { raw: { prompt: '<task-notification>x</task-notification>' } }));
  assert.equal(store.wantsReply('s1'), false, 'a synthetic prompt is not the user');
  set(1030); store.onEvent(ev('s1', 'UserPromptSubmit', 1030, { raw: { prompt: 'typed in the chat' } }));
  assert.equal(store.wantsReply('s1'), true, 'a real prompt resets the run');
  assert.equal(store.snapshot().agents[0].replyCapped, false, 'not in turn any more');
});
test('v1.8: any tool call resets the run, a helper\'s too; opted out is never capped', () => {
  const { store } = setup(1000);
  store.setSessions([S('s1'), S('s2')]);
  store.setReplyOptIn('s1', true);
  for (let i = 0; i < 8; i++) { store.replySent('s1'); store.replySent('s2'); }
  store.onEvent(ev('s1', 'PreToolUse', 1005, { toolName: 'Read', raw: { agent_id: 'h1' } }));
  assert.equal(store.wantsReply('s1'), true);
  assert.equal(REPLY_CAP, 8);
  store.onEvent(ev('s2', 'Stop', 1010));
  assert.equal(store.snapshot().agents.find((a) => a.id === 's2').replyCapped, false);
});
```

(Import `REPLY_CAP`.) Render tests:

```js
test('v1.8: a capped "Your turn" row says to reply in its window instead of the recap', () => {
  const row = renderRow(agent({ id: 't', mood: 'done', stage: 'turn', replyCapped: true, recap: 'Done in 3s · no tool steps' }));
  assert.ok(row.includes('8 replies in a row — reply in its window'));
  assert.ok(!row.includes('Done in 3s'));
  assert.ok(!renderRow(agent({ id: 'w', mood: 'working', stage: 'working', replyCapped: true })).includes('8 replies in a row'));
});
```

Panel test, using the file's detail fixture style: a `turn` detail with `replyCapped: true` and no message or recap still renders the Finished block with `8 replies in a row — reply in its window`. A non-turn detail never shows it.
- [ ] **Step 2: Run** the three files → FAIL. **Step 3: Implement.** The count is a `Map` beside `optIn`, dropped where a forgotten session's state is dropped. `wantsReply` adds `&& run < REPLY_CAP`. The row line is `capped ?? recap ?? doing`, with capped only when `chipState(a).cls === 'turn' && !handed`. `finishedBlock` adds `<p class="recap">` with the capped copy (escaped like the rest) when `d.replyCapped`. **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit:** `feat: the HUD stops holding after 8 replies in a row and says to reply in the chat's window`

---

### Task 4: The next reply card opens by itself; live check

**Files:** Modify `src/main/wiring.js` (new `stackFollow`), `src/main/main.js` (`follow` state: set in `answerCard`, run in `pushNow`, cleared in `apply`), `spikes/SPIKES.md`. Test `test/wiring.test.js`, `test/main-order.test.js`.

**Interfaces:**
- Produces `stackFollow(state, cards, follow: string|null, agents) -> { state, follow }`:
  - `follow` null → unchanged.
  - A `reply` card of that session exists:
    - nothing expanded → `{ state: stackExpand(state, card.id, cards), follow: null }`;
    - something else expanded → `{ state, follow: null }`.
  - No such card → keep following while that agent's stage is `working` or `thinking`. Otherwise `follow: null`.
- Consumes `stackExpand` (existing).

- [ ] **Step 1: Failing tests** (`test/wiring.test.js`):

```js
test('v1.8: stackFollow expands the followed chat\'s next reply card, and only that', () => {
  const s0 = { ...STACK_INIT };
  const reply = { id: 'r2', kind: 'reply', sessionId: 's1' };
  const perm = { id: 'p1', kind: 'permission', sessionId: 's1' };
  const working = [{ id: 's1', stage: 'working' }];
  assert.deepEqual(stackFollow(s0, [], null, working), { state: s0, follow: null });
  const kept = stackFollow(s0, [], 's1', working);
  assert.equal(kept.follow, 's1', 'still working: keep following');
  const got = stackFollow(s0, [reply], 's1', [{ id: 's1', stage: 'needs' }]);
  assert.equal(got.state.expandedId, 'r2'); assert.equal(got.state.selected.id, 's1'); assert.equal(got.follow, null);
  const other = stackFollow({ ...s0, expandedId: 'x9' }, [reply, { id: 'x9', kind: 'permission', sessionId: 's2' }], 's1', working);
  assert.equal(other.state.expandedId, 'x9', 'never overrides what is open'); assert.equal(other.follow, null);
  const notReply = stackFollow(s0, [perm], 's1', [{ id: 's1', stage: 'needs' }]);
  assert.equal(notReply.state.expandedId, null); assert.equal(notReply.follow, null);
  assert.equal(stackFollow(s0, [], 's1', [{ id: 's1', stage: 'turn' }]).follow, null, 'the turn ended without a card');
  assert.equal(stackFollow(s0, [], 's1', []).follow, null, 'the chat went');
});
```

`test/main-order.test.js`:

```js
test('v1.8: a reply sent from the open card follows its chat; pushes run stackFollow; user choices end it', () => {
  const answer = src.slice(src.indexOf('function answerCard'), src.indexOf('\n}\n', src.indexOf('function answerCard')));
  assert.match(answer, /follow\s*=/);
  const push = src.slice(src.indexOf('const pushNow'), src.indexOf('const push = createThrottle'));
  assert.ok(push.indexOf('stackFollow(') > push.indexOf('stackUpdate('), 'after the stack update');
  const apply = src.slice(src.indexOf('function apply('), src.indexOf('\n}\n', src.indexOf('function apply(')));
  assert.match(apply, /follow\s*=\s*null/);
});
```

- [ ] **Step 2: Run** both files → FAIL. **Step 3: Implement.**
  - In `answerCard`, when a reply answer encodes and `pick.expandedId === item.id`, set `follow = item.sessionId`.
  - In `pushNow`, right after `stackUpdate`, run `({ state: pick, follow } = stackFollow(pick, snap.cards, follow, snap.agents))`.
  - In `apply(next)`, set `follow = null` (every user panel choice goes through it).
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Live check.** Use the isolated dev HUD with `--remote-debugging-port=9333`, as in v1.7, and back up and restore the spike settings. Write scripts with the Write tool, not bash heredocs, because heredocs collapse backslashes. Drive a stream-json Claude session in the spike project:
  - (a) Opt in, then reply via the expanded card. The stream shows no `stop-hook-error` notice, and Claude acts on the reply.
  - (b) The next reply card is expanded without a click.
  - (c) The card reads `Chat paused`.
  - (d) After 8 HUD replies in a row (each answered from the expanded card), the 9th Stop isn't held. The row reads the capped line, and the stream shows no `stop-hook-block-cap` notice.

  Add `## Live check - better replies (v1.8)` to `spikes/SPIKES.md` with a results table. Add a by-hand checklist for VS Code and the CLI: while a reply card waits, type in the chat. Is it queued until the card ends? Does Esc cancel the wait?
- [ ] **Step 6: Commit:** `feat: after a reply, the chat's next reply card opens by itself`
