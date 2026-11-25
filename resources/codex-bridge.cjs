// Codex hook bridge: Codex runs this as a command hook (via codex-hook.cmd, using the HUD's own exe as Node).
// It reads the hook's JSON from stdin, POSTs it to the HUD's local hook server, and prints the reply on stdout.
// Every failure path prints nothing and exits 0, so Codex falls back to its own behaviour (fail open).
// CommonJS on purpose, hence .cjs: the repo's package.json is "type":"module".
const http = require('http');
const fs = require('fs');
const path = require('path');

function readConfig(file) {
  try {
    const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!cfg || !Number.isInteger(cfg.port) || typeof cfg.secret !== 'string' || !cfg.secret) return null;
    return { port: cfg.port, secret: cfg.secret };
  } catch { return null; }
}

// Permission prompts and a Stop held for "wait for my reply" (v1.9) wait for a human; every other event
// must stay snappy. A Stop the HUD isn't holding is answered at once, so the long cap costs nothing.
// A Codex question (request_user_input, Spike 16) waits for its choice card too; every other tool keeps 5 s.
function timeoutFor(eventName, toolName) {
  if (eventName === 'PermissionRequest' || eventName === 'Stop') return 590000;
  return eventName === 'PreToolUse' && toolName === 'request_user_input' ? 590000 : 5000;
}

function forward(stdinText, { port, secret, timeoutMs, connectMs = 2000 }) {
  return new Promise((resolve) => {
    let done = false;
    let req = null;
    const timers = [];
    const finish = (value) => {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout);
      if (req) req.destroy();
      resolve(value);
    };
    try {
      req = http.request({
        host: '127.0.0.1', port, path: '/agent-hud/hook', method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(stdinText),
          'x-agent-hud': secret || '',
          'x-agent-hud-source': 'codex',
        },
      }, (res) => {
        let out = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { out += c; });
        res.on('end', () => finish(res.statusCode === 200 ? out : ''));
        res.on('error', () => finish(''));
        res.on('aborted', () => finish(''));
        res.on('close', () => finish(''));
      });
      req.on('error', () => finish(''));
      req.on('socket', (socket) => {
        if (socket.connecting) {
          const t = setTimeout(() => finish(''), connectMs);
          timers.push(t);
          socket.once('connect', () => clearTimeout(t));
        }
      });
      timers.push(setTimeout(() => finish(''), timeoutMs));
      req.end(stdinText);
    } catch { finish(''); }
  });
}

function readStdin() {
  return new Promise((resolve) => {
    let body = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { body += c; });
    process.stdin.on('end', () => resolve(body));
    process.stdin.on('error', () => resolve(body));
  });
}

// Reading stdin and the config come before forward()'s own timers. Codex now gives PreToolUse 600 s (a question
// card), so this phase gets its own cap, under the 10 s every other tool had: past it, answer nothing and exit 0.
// AGENT_HUD_BRIDGE_PRE_MS shortens it for tests only.
const PRE_MS = Number(process.env.AGENT_HUD_BRIDGE_PRE_MS) || 8000;

async function main() {
  let out = '';
  const watchdog = setTimeout(() => process.exit(0), PRE_MS);
  try {
    const input = await readStdin();
    const cfg = readConfig(path.join(process.env.APPDATA || '', 'agent-hud', 'config.json'));
    if (cfg) {
      let eventName;
      let toolName;
      try { ({ hook_event_name: eventName, tool_name: toolName } = JSON.parse(input)); } catch { /* unparsable: default timeout */ }
      clearTimeout(watchdog); // forward() bounds itself from here
      out = await forward(input, { ...cfg, timeoutMs: timeoutFor(eventName, toolName) });
    }
  } catch { out = ''; }
  clearTimeout(watchdog);
  if (out) process.stdout.write(out, () => process.exit(0));
  else process.exit(0);
}

module.exports = { readConfig, timeoutFor, forward };
if (require.main === module) main();
