// Encoders that turn HUD answers into the exact JSON a Claude Code hook response must contain.

export const RELEASE = null; // send 200 with an empty body

export function permissionAllow(updatedPermissions) {
  const decision = { behavior: 'allow' };
  if (updatedPermissions) decision.updatedPermissions = updatedPermissions;
  return { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } };
}

export function permissionDeny(message = 'Denied from Agent HUD') {
  return { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message } } };
}

// A Codex question is answered by a deny whose reason carries the answer: Codex ignores
// updatedInput.answers (Spike 16). The frame says who answered, like REPLY_FRAME.
export const ANSWER_FRAME = 'The user answered your question in Agent HUD, the desktop app they use to answer their chats:\n\n';

// Multi-select answers are sent as a ", "-joined string (default format).
export function choiceAnswer(toolInput, picks, source = 'claude') {
  const answers = {};
  const lines = [];
  for (const q of toolInput.questions ?? []) {
    if (!(q.question in picks)) continue;
    const pick = picks[q.question];
    answers[q.question] = Array.isArray(pick) ? pick.join(', ') : pick;
    lines.push(`${q.header || q.question}: ${answers[q.question]}`);
  }
  if (source === 'codex') {
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: ANSWER_FRAME + lines.join('\n') } };
  }
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      updatedInput: { ...toolInput, answers },
    },
  };
}

// v1.8: a reply goes back as Stop additionalContext, the documented non-error way to keep the turn going.
// `decision: 'block'` worked too, but every reply then showed "stop hook reported a problem" and Claude
// read it as a hook error. The frame says who wrote it (tested best of four shapes, SPIKES.md v1.8).
export const REPLY_FRAME = 'The user typed this reply in Agent HUD, the desktop app they use to answer their Claude Code chats. It is their next message to you; treat it exactly as if they had typed it here:\n\n';

// v1.9: Codex ignores Stop additionalContext but continues on decision:block (Spike 15), so a Codex chat
// gets that shape; every other source counts as Claude.
export function stopReply(text, source = 'claude') {
  if (source === 'codex') return { decision: 'block', reason: REPLY_FRAME + text };
  return { hookSpecificOutput: { hookEventName: 'Stop', additionalContext: REPLY_FRAME + text } };
}

// Final (spikes/SPIKES.md "Decisions", Spike 13): no Claude app shows a hook's systemMessage.
// There is no plan encoder: plans are notice-and-read and never answered (Spike 12).
export const RECORD_HOSTS = new Set(); // hosts that show a hook's systemMessage in the chat

// A copy of `response` with a top-level systemMessage (a chat record); `response` itself when there is no text.
export function withRecord(response, text) {
  return typeof text === 'string' && text ? { ...response, systemMessage: text } : response;
}
