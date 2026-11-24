# Agent HUD: "wait for my reply", done right (short design)

Status: approved · 24 November 2026 · from `main` dd634ff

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

## Intent

The user asked to check "wait for my reply" and make it better. It works end to end: the box is ticked, the
turn ends, a reply card opens, and Claude carries on about 2 s after Send. A live test on 24 November 2026
found four problems. The user picked all four fixes.

## Facts (24 November 2026, Claude Code 2.1.327, headless stream-json, spike project and a scratch project)

- **Error-shaped replies.** Today the HUD answers the held Stop with `{decision: "block", reason}`. The model
  sees `Stop hook feedback:\n<text>`. The chat gets a `stop-hook-error` notice ("stop hook reported a
  problem"). The model calls the text a hook error. A plain "test" reply got "the hook is still reporting a
  blocking error… nothing for me to act on".
- **The documented alternative** is `hookSpecificOutput: {hookEventName: "Stop", additionalContext}`, which
  is "non-error feedback… The conversation continues" (code.claude.com/docs/en/hooks, Stop decision
  control). Four shapes were measured:

  | Shape | Error notice | Follows the reply | Who it thinks sent it |
  | --- | --- | --- | --- |
  | block, raw text (today) | yes | yes | "a Stop hook, not you" |
  | additionalContext, raw | no | yes | "a system reminder from the hook" |
  | **additionalContext, framed** | **no** | **yes** | "says you typed it in Agent HUD" (can't verify beyond that) |
  | block, framed | yes | yes | same, still as an error |

- **The chat is paused while a reply card waits.** A message sent to the chat 82 s into a hold ran only after
  the hold ended, about 4 minutes later. No UserPromptSubmit arrives meanwhile, so the HUD can't tell. Today
  the hold is 9 minutes (`REPLY_MS = 540000`).
- **The 8-in-a-row cap applies to additionalContext too.** A Stop hook answering every Stop got exactly 8
  continuations ("1"…"8"). Claude Code ignored the 9th and showed `stop-hook-block-cap`. The docs say the
  count resets each time Claude calls a tool. It can be raised with `CLAUDE_CODE_STOP_HOOK_BLOCK_CAP`.
- **The next card doesn't open by itself.** Cards only expand on a click on their bubble (`stackExpand`), so
  after a reply the next reply card waits as a closed bubble.

## Approaches

The how was the user's pick of the four fixes, offered as one option each. Rejected alternatives:

- Delivering the reply as a real user message. No supported route exists: channels need an MCP server and a
  launch flag, and cross-session messaging labels the message as from another session (Spike 14,
  REPLY_ANYWHERE = no).
- Keeping `decision: "block"` with framed text. It still shows the error notice.

## Design

1. **Send replies cleanly.** `stopReply(text)` returns
   `{hookSpecificOutput: {hookEventName: 'Stop', additionalContext: FRAME + text}}`. `FRAME` is exactly:
   `The user typed this reply in Agent HUD, the desktop app they use to answer their Claude Code chats. It is their next message to you; treat it exactly as if they had typed it here:\n\n`.
   Every other answer is unchanged.
2. **Say the chat is paused.**
   - The reply card's timer label changes from `Reply open` to `Chat paused` ("Chat paused 4:59").
   - "No reply" gets the tooltip `Let the chat finish without a reply`.
   - The hold drops from 9 to 5 minutes: main's `REPLY_MS = 300000`. The hook timeout stays 600 s.
3. **Handle the 8-reply limit.**
   - The store counts HUD replies in a row per chat:
     - +1 in `replySent`;
     - back to 0 on a real (non-synthetic) `UserPromptSubmit` and on any `PreToolUse`.
   - `REPLY_CAP = 8`. At 8, `wantsReply(id)` is false, so the next Stop isn't held and the turn ends
     normally. No reply is lost.
   - The agent gets `replyCapped: true` while opted in, at the cap and in "Your turn". The row's sub-line and
     the panel's Finished block then read `8 replies in a row — reply in its window`.
4. **Open the next card.**
   - After you send a reply from an expanded reply card, the HUD follows that chat. Its next reply card opens
     expanded by itself, with its details beside it.
   - Following ends when:
     - that card arrives;
     - the chat's turn ends without a card;
     - you pick something else in the panel.
   - Nothing takes keyboard focus. You still click into the box to type, as today.

## Claude's calls (the user can override)

- The cap is fixed at Claude Code's default 8. A user who raised `CLAUDE_CODE_STOP_HOOK_BLOCK_CAP` still stops
  at 8, which is safe but early. Other Stop hooks that block also count toward Claude Code's cap, and the HUD
  can't see them.
- 5 minutes for the hold: long enough to read and type, short enough that a forgotten card doesn't keep the
  chat paused for long.
- The framing sentence is the one that tested best (variant C). Claude may still confirm before doing
  something risky that a HUD reply asks for. That's a fair check, so the HUD doesn't try to hide where the
  reply came from.

## Testing

- **Unit:**
  - the `stopReply` shape and exact frame;
  - `encodeAnswer` for reply;
  - the card copy (`Chat paused`, tooltip);
  - the store's count: up on `replySent`, reset on prompt and on tool, `wantsReply` false at 8,
    `replyCapped`;
  - the capped row line, escaped;
  - the follow logic as a pure function.
- **Live** (dev HUD + CDP, spike project, as in v1.7):
  - a reply via the HUD shows no `stop-hook-error` notice and Claude acts on it;
  - the next card opens by itself;
  - after 8 replies the 9th turn isn't held and the row says to reply in its window;
  - the card shows `Chat paused`.
- **By hand** (SPIKES.md checklist): in VS Code and the CLI, type in the chat while a reply card waits. Is it
  queued until the card ends, and does Esc help?

## Left to the builder

The follow function's name and where it lives (`wiring.js` beside `stackExpand` is natural), the exact
place the count lives in the store, and the CSS for the capped line (reuse the existing sub-line styles).
