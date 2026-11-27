import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';

// main.js has no unit harness (Electron): pin the start() order that the hooks-follow-the-HUD design relies on.
const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'main', 'main.js'), 'utf8');
const startBody = src.slice(src.indexOf('async function start()'), src.indexOf('\n}\n', src.indexOf('async function start()')));

test('start() restores the Claude hooks before any first-run dialog can block it', () => {
  const sync = startBody.indexOf("syncHooks('start')");
  const first = startBody.indexOf('await firstRun()');
  assert.ok(sync > 0 && first > 0, 'both calls are in start()');
  assert.ok(sync < first, 'syncHooks(\'start\') must run before await firstRun() (a pending Codex offer must not keep Claude hooks out)');
});

test('v1.7: every push marks the chat whose details are open as seen, before the snapshot is sent', () => {
  const body = src.slice(src.indexOf('const pushNow'), src.indexOf('const push = createThrottle'));
  const seen = body.indexOf('store.markSeen(');
  assert.ok(seen > 0, 'pushNow calls store.markSeen');
  assert.ok(seen < body.indexOf("webContents.send('snapshot'"), 'before the snapshot goes out');
});

test('v1.8: a reply sent from the open card follows its chat; pushes run stackFollow; user choices end it', () => {
  const answer = src.slice(src.indexOf('function answerCard'), src.indexOf('\n}\n', src.indexOf('function answerCard')));
  assert.match(answer, /follow\s*=/);
  const push = src.slice(src.indexOf('const pushNow'), src.indexOf('const push = createThrottle'));
  assert.ok(push.indexOf('stackFollow(') > push.indexOf('stackUpdate('), 'after the stack update');
  const apply = src.slice(src.indexOf('function apply('), src.indexOf('\n}\n', src.indexOf('function apply(')));
  assert.match(apply, /follow\s*=\s*null/);
});

test('v1.8 final review: typing or switching tabs in the panel ends the follow', () => {
  for (const ch of ["'panel:setInteractive'", "'panel:setTab'", "'panel:askSide'"]) {
    const at = src.indexOf(`fromPanel(${ch}`);
    assert.ok(at > 0, `${ch} handler exists`);
    const body = src.slice(at, src.indexOf('\n', src.indexOf(');', at)) + 1);
    assert.match(body, /follow\s*=\s*null/, `${ch} clears follow`);
  }
});

test('v1.9 final review: the Codex hook upgrade marks rewritten events untrusted before re-trusting', () => {
  const body = src.slice(src.indexOf('function upgradeCodexHooks'), src.indexOf('\n}\n', src.indexOf('function upgradeCodexHooks')));
  const mark = body.indexOf('markRewritten(');
  assert.ok(mark > 0, 'upgradeCodexHooks calls markRewritten');
  assert.ok(mark < body.indexOf('trustCodex('), 'before the auto-trust');
  const answer = src.slice(src.indexOf('function answerCard'), src.indexOf('\n}\n', src.indexOf('function answerCard')));
  assert.match(answer, /codexSessions\.replied\(/, 'a Codex reply marks the chat busy');
});

test('codex questions final review M2: answering a Codex question closes its step as done', () => {
  const answer = src.slice(src.indexOf('function answerCard'), src.indexOf('\n}\n', src.indexOf('function answerCard')));
  assert.match(answer, /item\.kind === 'choice' && item\.source === 'codex'\) store\.questionAnswered\(item\)/);
});

test('v1.10: the tray has "About Agent HUD" just before Quit, and About never throws', () => {
  const about = src.indexOf("label: 'About Agent HUD'");
  assert.ok(about > 0 && about < src.indexOf("label: 'Quit'"), 'About sits before Quit');
  const fn = src.slice(src.indexOf('function showAbout'), src.indexOf('\n}\n', src.indexOf('function showAbout')));
  assert.match(fn, /aboutBox\(app\.getVersion\(\)\)/);
  assert.match(fn, /ABOUT_URLS\.license/, 'falls back to the GitHub license page');
});
