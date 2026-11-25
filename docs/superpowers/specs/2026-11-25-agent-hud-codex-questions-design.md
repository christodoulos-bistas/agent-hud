# Agent HUD: Codex questions on the choice card (short design)

Status: draft · 25 November 2026 · from `main` 82a23cc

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

## Intent

The user asked for Codex questions too. When a Codex chat stops to ask something, the HUD should show it as a
card and let them answer, as it does for Claude. Until now no hook was thought to reach these questions: the Codex
design of 17 November lists `request_user_input` as a non-goal. So a Codex chat waiting on a question just looks
busy. The user said a show-only card was still worth having if answering turned out to be impossible. Spike 16
showed that answering is possible. The user then chose to answer from the HUD, with a way back to Codex
(approach 1 below).

## Facts (Spike 16, 25 November 2026, Codex CLI 0.167.0-alpha.4.1, `codex exec`)

- **Codex's question tools.**
  - `request_user_input` asks 1–3 short multiple-choice questions. Codex offers it in Plan mode;
    `--enable default_mode_request_user_input` offers it in every mode.
  - `request_user_input_async` also exists.
  - None of the 61 Codex rollouts on this PC calls either one.
- **PreToolUse fires for `request_user_input`.** The payload carries `tool_name`, `tool_use_id` and
  `tool_input.questions[]`, each `{ id, header, question, options: [{ label, description }] }`. That matches
  Claude's AskUserQuestion shape apart from the `id` field and the missing `multiSelect`.
- **A deny whose reason carries the answer answers the question.** This reply made Codex answer `ANSWER=Blue`:
  `{ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason:
  "The user answered from Agent HUD: Blue" } }`. The chat records a call blocked by a hook, with the answer as
  its reason.
- **Claude's answer shape does not work.** `allow` with `updatedInput.answers` was ignored, and the tool ran
  unanswered.
- **With no answer from the hook, the tool runs as usual.** (`codex exec` then refuses it: "not supported in exec
  mode".)
- **Two timeouts stand in the way**, as they did for Stop in v1.9:
  - the bridge waits 5 s on every event except PermissionRequest and Stop (`timeoutFor`,
    resources/codex-bridge.cjs);
  - `ourHook` gives Codex PreToolUse 10 s (src/main/codex-hooks.js).
- **A changed timeout makes a new hook as far as Codex is concerned.** The HUD already handles this:
  `codexHooksStale` rewrites the hook in place on start, then auto-trust re-trusts it or the approve balloon
  appears.

## Approaches

1. **Answer from the HUD, with a way back to Codex (chosen).** The HUD holds the question as a `choice` card and
   sends the pick back as the deny with the answer. The card's existing open-window button lets the question
   through to Codex. The cost is one Codex trust prompt (or auto-trust) after the upgrade.
2. **Show only.** A card says Codex is asking and offers Open window. No config change and no trust prompt, but
   the user still answers in Codex. Rejected: Spike 16 showed answering works.
3. **A separate PreToolUse entry for `request_user_input`** with the long timeout. It still needs a trust prompt,
   and it adds a second HUD hook for the same event. Rejected for the same reason as the extra Stop entry in v1.9.

## Goals, non-goals, anti-goals

- **Goal:** a Codex question appears as a choice card on its row. The user answers it from the HUD or hands it
  back to Codex.
- **Non-goals:**
  - `request_user_input_async`: untested, and how to answer it is unknown;
  - a tidier chat record than the blocked call: Codex offers no other answer shape;
  - Codex plan notices.
- **Anti-goals:**
  - any tool other than the question waiting longer than today;
  - a Codex hook failing closed;
  - moving any entry in the shared `~/.codex/hooks.json`.

## Design

1. **Hook server** (src/main/hook-server.js, Codex branch).
   - A PreToolUse with `tool_name === "request_user_input"` is held as kind `choice`.
   - There is no `isInteractive` check, as for Codex permissions: the deny answers an exec run too.
2. **Encoder** (src/main/answers.js): `choiceAnswer(toolInput, picks, source)`.
   - Claude keeps today's `allow` + `updatedInput`.
   - Codex gets the deny. Its reason is `ANSWER_FRAME` followed by one line per answered question:
     `<header or question>: <pick>`.
   - `encodeAnswer` passes the item's source, as it does for replies.
3. **Bridge** (resources/codex-bridge.cjs): `timeoutFor(eventName, toolName)`.
   - PreToolUse on `request_user_input` gets 590000.
   - Every other PreToolUse keeps 5 s.
   - Every error path still prints nothing and exits 0.
4. **Codex hooks.json** (src/main/codex-hooks.js).
   - `ourHook` gives PreToolUse 600, like PermissionRequest and Stop. The other events keep 10.
   - Other tools are unaffected: the bridge answers them within 5 s, and the HUD answers at once any PreToolUse
     it isn't holding.
   - The start-up upgrade and re-trust need no new code.
5. **Card** (src/renderer/cards.js).
   - The existing choice card shows Codex questions as single choice (no `multiSelect`), with the "Something
     else…" box.
   - Its open-window button and its timer both release the hold, so the question then shows in Codex.
6. **Docs:** update the Codex lines in `CLAUDE.md` and the non-goal in the 17 November design. SPIKES.md already
   has Spike 16.

## Claude's calls (the user can override)

- **Answer wording:** `ANSWER_FRAME` = "The user answered your question in Agent HUD, the desktop app they use to
  answer their chats:\n\n", in the style of `REPLY_FRAME`.
- **Free text:** whatever the user types in "Something else…" goes back as the pick, as for Claude.
- **Version:** 0.2.4.

## Testing

- **Unit:**
  - the hook server holds a Codex PreToolUse on `request_user_input` as `choice`, and lets other Codex PreToolUse
    through at once;
  - `choiceAnswer` for each source (Codex: deny, the frame, one line per question);
  - `timeoutFor` for the question and for another tool;
  - `ourHook`'s PreToolUse timeout of 600, and `codexHooksStale` on an install with the old 10 s (positions kept);
  - the card shows a Codex question that has no `multiSelect`.
- **Live (`codex exec`):**
  - Use the Spike 15 / v1.9 set-up: a dev HUD, and
    `codex exec --enable default_mode_request_user_input` hooked through the real bridge.
  - Answer from the panel and check that Codex uses the answer.
  - Release once and check that the tool runs unanswered.
- **By hand:**
  - in the Codex app in Plan mode, a question brings up the card and the answer arrives;
  - after installing, check the trust prompt or auto-trust.

## Left to the builder

How the live check drives Codex, the test names, and the exact frame wording if the live run shows it reading
badly.
