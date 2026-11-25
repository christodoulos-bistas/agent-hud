# Codex questions on the choice card: Implementation Plan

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
║                     ROGER STERN  ◆  1982  ◆  TIER 2                      ║
║                       a few files, one clear seam                        ║
╟──────────────────────────────────────────────────────────────────────────╢
║  WHY THIS ISSUE                                                          ║
║  Two parts, catch the question and answer it, and one stubborn blocker:  ║
║  Codex ignores the answer shape Claude takes, so the answer has to go    ║
║  back as a blocked call carrying it.                                     ║
╟──────────────────────────────────────────────────────────────────────────╢
║  ROGUES GALLERY                                                          ║
║  ◆ GREEN GOBLIN   proved only in codex exec; the Codex app and the       ║
║                   extension are untested and could treat a held          ║
║                   PreToolUse differently                                 ║
║  ◆ CHAMELEON      the answer travels as a blocked tool call, so the      ║
║                   chat reads "blocked by hook" beside the answer         ║
║  ◆ SCORPION       PreToolUse 10 s -> 600 s resets Codex trust on         ║
║                   upgrade; unapproved, Codex skips the HUD hook          ║
║  ◆ THE SPOT       ~/.codex/hooks.json is shared with other tools:        ║
║                   positions must never move                              ║
╚══════════════════════════════════════════════════════════════════════════╝
```

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Codex `request_user_input` question becomes a choice card in the HUD. The user answers it from the
panel, or hands it back to Codex.

**Architecture:** The Codex PreToolUse hook already carries the question (Spike 16). The hook server holds it as
a `choice` card; the encoder answers Codex with a deny whose reason carries the answer. The bridge and the Codex
hook entry get the long timeout for this one case.

**Tech Stack:** Electron, plain ESM JavaScript (CommonJS `.cjs` for the bridge), `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-25-agent-hud-codex-questions-design.md` (facts: `spikes/SPIKES.md`
Spike 16).

## Global Constraints

- The Codex bridge never fails closed: every error path prints nothing and exits 0.
- Only `request_user_input` waits long. Every other Codex event keeps the bridge's 5 s; only PreToolUse's hook
  entry timeout changes (10 → 600).
- Never move an entry in the shared `~/.codex/hooks.json`: rewrites are in place, positions kept.
- A dev build never writes `~/.codex/hooks.json`.
- `ANSWER_FRAME` is exactly `'The user answered your question in Agent HUD, the desktop app they use to answer their chats:\n\n'`.
- A Codex answer line is `<header or question>: <pick>`, one per question, in the questions' order, joined by `\n`.
- Claude's choice answer (allow + `updatedInput.answers`) is unchanged.
- Version 0.2.4.

## Review Focus

1. A question payload with no `questions` array, or an empty one: no card can be answered, so it must not be
   held. Answer at once and let Codex show it. (Task 3)
2. Other Codex PreToolUse calls (`Bash`, `apply_patch`, MCP tools) after the 600 s change: still answered at once,
   never held, never slower. (Tasks 1 and 3)
3. `request_user_input_async` and Codex's `AskUserQuestion`-named calls: not held (the async tool is a non-goal).
   (Task 3)
4. A question with no `header`: its answer line uses the question text. (Task 4)
5. A card released by its timer or the open-window button: the hook gets an empty reply and Codex shows the
   question itself. (Task 3, through the existing `RELEASE` path)

---

### Task 1: The bridge waits long for a Codex question only

**Files:**
- Modify: `resources/codex-bridge.cjs:17-21` (`timeoutFor`) and `:83-85` (its call site)
- Test: `test/codex-bridge.test.js`

**Interfaces:**
- Produces: `timeoutFor(eventName: string|undefined, toolName?: string) → number`.

- [ ] **Step 1: Write the failing test** (beside the v1.9 `timeoutFor` test)

```js
test('codex questions: timeoutFor waits 590000 for a PreToolUse on request_user_input only', () => {
  assert.equal(timeoutFor('PreToolUse', 'request_user_input'), 590000);
  assert.equal(timeoutFor('PreToolUse', 'Bash'), 5000);
  assert.equal(timeoutFor('PreToolUse', 'request_user_input_async'), 5000);
  assert.equal(timeoutFor('PreToolUse'), 5000);
  assert.equal(timeoutFor('PostToolUse', 'request_user_input'), 5000);
  assert.equal(timeoutFor('Stop'), 590000);
});
```

- [ ] **Step 2: Run it.** `node --test test/codex-bridge.test.js`. Expected: FAIL on the first assertion (5000).
- [ ] **Step 3: Implement.** Add the second parameter. At the call site, parse `tool_name` from the same
  `JSON.parse(input)` that already reads `hook_event_name` (inside the existing try).
- [ ] **Step 4: Run it.** Expected: PASS, with the v1.9 test still green.
- [ ] **Step 5: Commit.** `git commit -m "feat: the Codex bridge waits for a question card"`

### Task 2: The Codex PreToolUse hook entry gets 600 s

**Files:**
- Modify: `src/main/codex-hooks.js:24` (`ourHook`)
- Test: `test/codex-hooks.test.js:47` and a new stale case beside the v1.9 `codexHooksStale` test (`:344`)

**Interfaces:**
- Produces: `ourHook(ev, command)` gives `timeout: 600` for `PermissionRequest`, `Stop` and `PreToolUse`, and 10 for
  every other event.

- [ ] **Step 1: Write the failing tests.**
  - At `:47`, the expected timeout becomes
    `['PermissionRequest', 'Stop', 'PreToolUse'].includes(ev) ? 600 : 10`.
  - New test `codex questions: an installed PreToolUse with the old 10 s is stale, and the rewrite keeps positions`.
    Copy the v1.9 Stop case, with `old.hooks.PreToolUse` set back to 10. Assert `codexHooksStale(old, OURS) === true`.
    After `installCodexHooks(old, OURS)`, the PreToolUse commands keep their positions, and
    `codexHooksStale(fixed.doc, OURS) === false`.
- [ ] **Step 2: Run it.** `node --test test/codex-hooks.test.js`. Expected: FAIL (PreToolUse is 10; not stale).
- [ ] **Step 3: Implement** the one-line change in `ourHook`. Update its comment: PreToolUse waits for a question
  card, and the bridge still answers every other tool within 5 s.
- [ ] **Step 4: Run it.** Expected: PASS. Then run `npm test`: any other test that pins a 10 s PreToolUse
  (for example in `test/wiring.test.js`) is updated to 600, and nothing else.
- [ ] **Step 5: Commit.** `git commit -m "feat: Codex PreToolUse hook waits up to 600 s (question cards)"`

### Task 3: The hook server holds a Codex question as a choice card

**Files:**
- Modify: `src/main/hook-server.js`, the `source === 'codex'` branch (~line 77)
- Test: `test/hook-server.test.js`, beside `v1.9: codex Stop is held as a reply only when opted in`

**Interfaces:**
- Consumes: the existing `setup`, `ev`, `CODEX` headers and `waitFor` helpers, and `RELEASE` from `answers.js`.
- Produces: a queue item `{ kind: 'choice', source: 'codex', payload: <the PreToolUse body> }` for a Codex
  PreToolUse whose `tool_name === 'request_user_input'` and whose `tool_input.questions` is a non-empty array.

- [ ] **Step 1: Write the failing test** `codex questions: a request_user_input PreToolUse is held as a choice; other Codex PreToolUse never are`.
  Use `setup({ isInteractive: () => false })`, so no interactivity check is needed.
  - Answered at once with an empty body and `h.maxHeld() === 0`:
    - PreToolUse `Bash`;
    - PreToolUse `apply_patch`;
    - PreToolUse `request_user_input_async` with one question;
    - PreToolUse `request_user_input` with `tool_input: {}`;
    - PreToolUse `request_user_input` with `questions: []`.
  - PreToolUse `request_user_input` with
    `{ questions: [{ id: 'color', header: 'Color', question: 'Which colour?', options: [{ label: 'Red', description: '' }, { label: 'Blue', description: '' }] }] }`
    is queued, with `item.kind === 'choice'` and `item.source === 'codex'`.
  - `h.queue.answer(item.id, RELEASE)` gives a 200 with an empty body (handed back to Codex).
  - Keep the existing `codex choices are never held` line for `AskUserQuestion` as it is.
- [ ] **Step 2: Run it.** `node --test test/hook-server.test.js`. Expected: FAIL (nothing queued).
- [ ] **Step 3: Implement.** In the Codex branch:
  `else if (event === 'PreToolUse' && toolName === 'request_user_input' && hasQuestions(body.tool_input)) kind = 'choice';`
  `hasQuestions` is a local predicate: a non-empty `questions` array. Update the branch comment ("No choice or
  reply cards") to say Codex questions are held, per Spike 16.
- [ ] **Step 4: Run it.** Expected: PASS, with the other hook-server tests green.
- [ ] **Step 5: Commit.** `git commit -m "feat: hold a Codex question as a choice card"`

### Task 4: Codex gets its answer as a deny that carries it

**Files:**
- Modify: `src/main/answers.js` (`choiceAnswer`, new `ANSWER_FRAME` export), `src/main/wiring.js:35-39` (the `choice`
  case passes `item.source`)
- Test: `test/answers.test.js`, `test/wiring.test.js`

**Interfaces:**
- Consumes: the queue item from Task 3 (`item.source === 'codex'`, `item.payload.tool_input.questions`).
- Produces:
  - `ANSWER_FRAME: string` (the exact text from Global Constraints);
  - `choiceAnswer(toolInput, picks, source = 'claude') → hook reply`. For `'codex'` it returns
    `{ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason } }`.
    Anything else returns today's allow shape.

- [ ] **Step 1: Write the failing tests.**

```js
test('codex questions: a Codex choice is a deny whose reason carries every answer, header first', () => {
  const ti = { questions: [
    { id: 'color', header: 'Color', question: 'Which colour?', options: [{ label: 'Red' }, { label: 'Blue' }] },
    { id: 'size', question: 'Which size?', options: [{ label: 'S' }, { label: 'L' }] },
  ] };
  assert.deepEqual(choiceAnswer(ti, { 'Which colour?': 'Blue', 'Which size?': 'a medium, please' }, 'codex'), {
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
      permissionDecisionReason: ANSWER_FRAME + 'Color: Blue\nWhich size?: a medium, please' } });
  assert.deepEqual(choiceAnswer(ti, { 'Which colour?': 'Blue' }), choiceAnswer(ti, { 'Which colour?': 'Blue' }, 'claude'), 'Claude unchanged');
  assert.equal(ANSWER_FRAME, 'The user answered your question in Agent HUD, the desktop app they use to answer their chats:\n\n');
});
```

  In `test/wiring.test.js`, next to `encodeAnswer: deny, choice and reply map to their encoders`, add: a choice item
  with `source: 'codex'` encodes to `choiceAnswer(TI, picks, 'codex')`.
- [ ] **Step 2: Run them.** `node --test test/answers.test.js test/wiring.test.js`. Expected: FAIL (no
  `ANSWER_FRAME` export; allow shape returned).
- [ ] **Step 3: Implement.**
  - The Codex lines follow `toolInput.questions` order, take only questions present in `picks`, and join a
    multi-pick with `', '`, as Claude does.
  - The wiring `choice` case calls `choiceAnswer(p.tool_input || {}, picks, item.source)`.
- [ ] **Step 4: Run them.** Expected: PASS. Then run `npm test`: all green.
- [ ] **Step 5: Commit.** `git commit -m "feat: answer a Codex question with a deny that carries the answer"`

### Task 5: The card, the docs and the version

**Files:**
- Test: `test/cards.test.js`
- Modify:
  - `docs/superpowers/specs/2026-11-17-agent-hud-codex-design.md` (§3 non-goal);
  - `CLAUDE.md` (the Codex lines at `:31` and the timeouts at `:73`; the file is untracked, so edit it but don't
    commit it);
  - `package.json` and `package-lock.json` (version `0.2.4`).

**Interfaces:**
- Consumes: the existing `renderCard` / `picksFrom` in `src/renderer/cards.js`.

- [ ] **Step 1: Write the pin test** `codex questions: a Codex question renders as single choice and its picks key by question text`.
  - `renderCard({ id: 'q1', kind: 'choice', source: 'codex', display: 'a', payload: { session_id: 's', tool_input: { questions: [{ id: 'color', header: 'Color', question: 'Which colour?', options: [{ label: 'Red', description: 'Choose red.' }, { label: 'Blue', description: '' }] }] } } })`
    contains `role="radio"` twice, no `role="checkbox"`, and the `Something else…` box.
  - `picksFrom(questions, { 0: { opts: [1] } })` deep-equals `{ 'Which colour?': 'Blue' }`.
  - This pins behaviour that already exists, so it may pass at once. If it does, record that in the task report
    instead of forcing a red.
- [ ] **Step 2: Run it.** `node --test test/cards.test.js`. Expected: PASS (or a failure that shows a real gap: fix
  it in `cards.js`).
- [ ] **Step 3: Docs.**
  - In the 17 November design §3, add after the `request_user_input` non-goal: `Superseded 2026-11-25 (Spike 16): Codex questions reach PreToolUse; see 2026-11-25-agent-hud-codex-questions-design.md.`
  - In `CLAUDE.md`, say that Codex questions are held as choice cards and answered with a deny (Spike 16), and
    that the bridge waits 590 s for PermissionRequest, Stop and a PreToolUse on `request_user_input`, with 5 s for
    everything else.
- [ ] **Step 4: Version.** `npm version 0.2.4 --no-git-tag-version`, then `npm test`: all green.
- [ ] **Step 5: Commit** (no `CLAUDE.md`): `git commit -m "chore: version 0.2.4 (Codex questions on the choice card)"`

### Task 6: Live check against a real Codex

**Files:**
- Modify: `spikes/SPIKES.md` (append "Live check - Codex questions (v0.2.4)")

- [ ] **Step 1: Set up** as in the v1.9 live check (`spikes/SPIKES.md` "Live check - Codex replies"):
  - an isolated dev HUD with a temp userData and its own port;
  - a `.cmd` that points `APPDATA` at a temp `agent-hud\config.json` holding the dev port and secret, and runs the
    real `resources/codex-bridge.cjs`;
  - `codex exec --enable default_mode_request_user_input --dangerously-bypass-hook-trust`, with `-c hooks.PreToolUse`
    and `-c hooks.Stop` overrides pointing at that `.cmd` (timeout 600). Nothing is written to `~/.codex`.
  - The prompt is Spike 16's (`spikes/codex/ask.mjs`).
- [ ] **Step 2: Answer.** The card appears on the Codex row. Pick **Blue** in the panel. Expected: Codex's final
  line is `ANSWER=Blue`. Take a screenshot of the card.
- [ ] **Step 3: Release.** Run again and press the card's open-window button. Expected: the tool runs unanswered,
  and exec says "not supported in exec mode" / `ANSWER=NONE`.
- [ ] **Step 4: Record** both results, the Codex version, and what was not checked (the Codex app in Plan mode and
  the trust prompt are by hand, for the user). Commit: `git commit -m "docs: live check for Codex questions"`
