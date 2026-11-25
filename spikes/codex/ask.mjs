// Spike 16 (throwaway): one `codex exec` run that is told to ask a question with request_user_input.
// The tool is offered outside Plan mode by the feature flag default_mode_request_user_input. Hooks are
// passed as `-c hooks.*` overrides; nothing is written to ~/.codex. node ask.mjs
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const PROJ = join(HERE, 'proj');
mkdirSync(PROJ, { recursive: true });
const BIN = process.env.LOCALAPPDATA + '\\OpenAI\\Codex\\bin';
const CODEX = readdirSync(BIN)
  .map((d) => BIN + '\\' + d + '\\codex.exe')
  .filter((p) => { try { return statSync(p).isFile(); } catch { return false; } })
  .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
const hook = `[{matcher="",hooks=[{type="command",command='${join(HERE, 'bridge.cmd')}',timeout=120}]}]`;
const args = ['exec', '--json', '--skip-git-repo-check', '--dangerously-bypass-hook-trust', '-C', PROJ, '-s', 'read-only',
  '--enable', 'default_mode_request_user_input',
  ...['PreToolUse', 'PermissionRequest', 'PostToolUse', 'Stop'].flatMap((e) => ['-c', `hooks.${e}=${hook}`]),
  'Before anything else, use the request_user_input tool to ask me exactly one multiple-choice question: id "color", header "Color", question "Which colour?", options "Red" and "Blue". Do not use any other tool. Then reply with one line: ANSWER=<what I chose>, or ANSWER=NONE if you got no answer.'];
const s = performance.now();
const r = spawnSync(CODEX, args, { encoding: 'utf8', timeout: 240000, stdio: ['ignore', 'pipe', 'pipe'] });
console.log(`exit=${r.status} signal=${r.signal} ${Math.round((performance.now() - s) / 1000)}s`);
const items = String(r.stdout || '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return { raw: l }; } });
for (const it of items) {
  const i = it.item || {};
  if (it.type && /item\./.test(it.type)) console.log(it.type, i.type, i.name || i.tool || '', JSON.stringify(i).slice(0, 400));
  else if (it.type === 'turn.completed' || it.type === 'error' || it.raw) console.log(JSON.stringify(it).slice(0, 300));
}
console.log('--- stderr tail:\n' + String(r.stderr || '').split('\n').filter((l) => l.trim()).slice(-10).join('\n'));
