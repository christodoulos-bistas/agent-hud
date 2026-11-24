# Agent HUD: the full message on the reply card, and "wait for my reply" for Codex (short design)

Status: approved · 24 November 2026 · from `main` 48a70ac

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

## Intent

While testing v1.8 the user asked for two things: "wait for my reply" for Codex too, and a long message on the
reply card that expands, with a thin scrollbar. They agreed to both. Codex needs a change to a project rule, and
they approved it: the Codex bridge now waits up to 590 s on Stop as well as on PermissionRequest. They also
accepted that Codex will ask once to trust the HUD's Stop hook again after the upgrade.

## Facts (24 November 2026, Codex CLI 0.167.0-alpha.4.1, `codex exec`, Stop hook passed as a `-c` override)

- **`decision: block` + `reason`:** Codex continues. It answered "PINEAPPLE", and a second Stop came with
  `stop_hook_active: true`. This is the same as Claude.
- **`hookSpecificOutput.additionalContext`:** Codex ignores it and ends on "ONE". So each app needs its own
  answer shape.
- **The Codex Stop payload** has these keys: `session_id`, `turn_id`, `transcript_path`, `cwd`,
  `hook_event_name`, `model`, `permission_mode`, `stop_hook_active`, `last_assistant_message`.
- **Two timeouts stand in the way today:**
  - the bridge waits 5 s on every event except PermissionRequest (`timeoutFor`, resources/codex-bridge.cjs);
  - the HUD's entry in `~/.codex/hooks.json` gives Stop 10 s (`ourHook`, codex-hooks.js).
- **Codex trusts each hook by a `trusted_hash`** (`hooks.state.'<file>:stop:<g>:<h>'` in config.toml). Changing
  the Stop hook's timeout makes it a new, untrusted hook.
- **The HUD already upgrades its Codex hooks on start** (`upgradeCodexHooks`, for the legacy command). It
  re-trusts them when `codexAutoTrust` is on, and otherwise shows the "approve in Codex" balloon.
- **The reply card** cuts `last_assistant_message` at 200 characters (`replyCard`, cards.js).

## Approaches

The user approved what I proposed: do both, the message box first. Rejected:

- For Codex, a separate extra Stop hook entry with a long timeout. It still needs a new trust, and it would add a
  second HUD hook per Stop.
- For the message, an "expand" toggle. A bounded scroll box shows everything without another control.

## Design

### A. The full message on the reply card

- The quote (`.said`) shows the whole `last_assistant_message`, up to 20,000 characters (the same as the plan
  cap `PLAN_MAX`). Anything longer ends with "…".
- The quote box is at most about 8 lines tall (`max-height` in `em`) and scrolls with a thin scrollbar:
  `scrollbar-width: thin` plus a quiet thumb colour from the parchment palette. Short messages look exactly
  as they do today.
- Everything else on the card is unchanged.

### B. "Wait for my reply" for Codex

1. **Encoder.** `stopReply(text, source)`:
   - Codex → `{ decision: 'block', reason: REPLY_FRAME + text }`;
   - anything else (Claude) → the v1.8 `additionalContext` shape.
   - `encodeAnswer` passes the item's source.
2. **Hook server.** A Codex Stop with no running background task, from a chat that's opted in and under the
   cap, is held as a `reply` card. This is the same `replyOptIn` check as Claude. Codex skips `isInteractive`,
   as it already does for its permissions.
3. **Bridge.** `timeoutFor('Stop')` becomes 590000, the same as PermissionRequest. Every other event keeps
   5 s. Every error path still prints nothing and exits 0 (fail-open).
4. **Codex hooks.json.** `ourHook` gives Stop a timeout of 600, as PermissionRequest has; the rest keep 10.
   - On start, `upgradeCodexHooks` also rewrites when any HUD hook's timeout differs from what `ourHook`
     wants. The entry is updated in place and positions never move.
   - Afterwards it re-trusts when `codexAutoTrust` is on, or shows the existing approve balloon.
5. **Row.** Codex rows get the "wait for my reply" toggle. The store's opt-in, the 8-in-a-row cap, "Chat
   paused", and the next-card follow apply as they do for Claude.
6. **Docs.** Update the `CLAUDE.md` lines "Codex rows have no 'wait for my reply' toggle" and "590 s for
   `PermissionRequest`, 5 s for every other event". Add Spike 15 (Codex Stop continuation) to SPIKES.md.

## Claude's calls (the user can override)

- **Codex cap.** Codex uses the same cap of 8 in a row. Its own limit is unknown, and 8 is safe.
- **Copy.** The same `REPLY_FRAME` wording for Codex.
- **Quote height.** About 8 lines.

## Testing

- **Unit:**
  - `stopReply` for each source, and `encodeAnswer` for a Codex reply;
  - the hook server holds a Codex Stop only when opted in;
  - `timeoutFor('Stop')`;
  - `ourHook`'s Stop timeout, and the stale-timeout upgrade predicate (positions kept);
  - a Codex row has the toggle;
  - the quote isn't cut at 200 characters, is capped at 20,000, and is escaped;
  - the CSS sets a max height, overflow auto and a thin scrollbar.
- **Live (Codex):**
  - Run the dev HUD and point `codex exec` at it with a `-c hooks.Stop` override. The override uses the real
    bridge with `APPDATA` pointed at a temp `agent-hud\config.json` that holds the dev port and secret.
  - Opt the Codex row in, reply from the panel, and check that Codex carries on with the reply.
- **Live (quote):** a long reply-card message scrolls inside the card. Take a screenshot.
- **By hand:**
  - interactive Codex in a terminal shows "Running hooks" while the card waits;
  - after installing, check the Codex trust prompt or auto-trust.

## Left to the builder

The stale-timeout predicate's name, the exact max height and colours, and how the live check drives Codex.
