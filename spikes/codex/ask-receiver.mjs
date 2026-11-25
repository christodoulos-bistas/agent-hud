// Spike 16 (throwaway): does a Codex question (request_user_input) reach a hook, and can a hook answer it?
// Logs every hook body in full to ask-events.jsonl on 127.0.0.1:47997.
// REPLY=none (default) answers nothing; REPLY=deny answers PreToolUse on request_user_input with a deny whose
// reason carries an answer; REPLY=update answers it with updatedInput (Claude's AskUserQuestion shape).
import http from 'node:http';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const LOG = join(dirname(fileURLToPath(import.meta.url)), 'ask-events.jsonl');
const MODE = process.env.REPLY || 'none';
http.createServer((req, res) => {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let ev = {};
    try { ev = JSON.parse(body); } catch { /* keep raw */ }
    let reply = '';
    const isAsk = /request_user_input/.test(String(ev.tool_name || ''));
    if (isAsk && ev.hook_event_name === 'PreToolUse') {
      if (MODE === 'deny') {
        reply = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
          permissionDecisionReason: 'The user answered from Agent HUD: Blue' } });
      } else if (MODE === 'update') {
        reply = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow',
          updatedInput: { ...(ev.tool_input || {}), answers: { color: 'Blue' } } } });
      }
    }
    appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), mode: MODE, event: ev.hook_event_name, tool: ev.tool_name, body: ev, reply: reply || null }) + '\n');
    res.writeHead(200, { 'content-type': 'application/json' }).end(reply);
  });
}).listen(47997, '127.0.0.1', () => console.log('ask receiver up, REPLY=' + MODE));
