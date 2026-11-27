import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { encodeAnswer, dockBounds, placeBounds, anchorFrom, anchorPoint, snapBounds, panelBounds, panelTarget, STACK_INIT, stackUpdate, stackExpand, stackHide, stackShow, userSelect, stackVisible, panelShows, createThrottle, createInteractiveCheck, loadConfig, soundFileOk, readSoundFile, settingsTarget, codexTarget, codexOfferDue, codexTrustDue, codexStatus, codexStatusLabel, removeHooksCli, guarded, releaseFocusOf, closeApplies, devOverrides, planFileOk, hooksWanted, hookSync, forgetHooks, stackFollow, selectionGone, aboutBox, aboutAction, ABOUT_URLS, licenseFile } from '../src/main/wiring.js';
import { installHooks, uninstallHooks } from '../src/main/settings-hooks.js';
import { installCodexHooksFile, removeCodexHooksFile, codexHookCommand } from '../src/main/codex-hooks.js';
import { permissionAllow, permissionDeny, choiceAnswer, stopReply } from '../src/main/answers.js';
import { recordText, recordAllowed } from '../src/main/records.js';

const SUGG = [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'npm test' }], behavior: 'allow', destination: 'localSettings' }];
const perm = { id: 'p', sessionId: 's1', kind: 'permission', payload: { tool_name: 'Bash', permission_suggestions: SUGG } };
const TI = { questions: [{ question: 'Which?', options: [{ label: 'A' }, { label: 'B' }] }] };
const choice = { id: 'c', sessionId: 's1', kind: 'choice', payload: { tool_input: TI } };
const reply = { id: 'r', sessionId: 's1', kind: 'reply', payload: {} };

test('encodeAnswer: allow without always -> plain allow', () => {
  assert.deepEqual(encodeAnswer(perm, { kind: 'allow', always: false }), permissionAllow());
});
test('encodeAnswer: allow with always forwards the addRules suggestions (R22)', () => {
  assert.deepEqual(encodeAnswer(perm, { kind: 'allow', always: true }), permissionAllow(SUGG));
});
test('I6: allow with always forwards only addRules suggestions; none -> plain allow (spec 6.2, R22)', () => {
  const MODE = { type: 'setMode', mode: 'acceptEdits', destination: 'session' };
  const DIRS = { type: 'addDirectories', directories: ['C:/x'], destination: 'session' };
  const mixed = { ...perm, payload: { ...perm.payload, permission_suggestions: [MODE, ...SUGG, DIRS] } };
  assert.deepEqual(encodeAnswer(mixed, { kind: 'allow', always: true }), permissionAllow(SUGG));
  const none = { ...perm, payload: { ...perm.payload, permission_suggestions: [MODE, DIRS] } };
  assert.deepEqual(encodeAnswer(none, { kind: 'allow', always: true }), permissionAllow());
  const missing = { ...perm, payload: { tool_name: 'Bash' } };
  assert.deepEqual(encodeAnswer(missing, { kind: 'allow', always: true }), permissionAllow());
});
test('encodeAnswer: deny, choice and reply map to their encoders', () => {
  assert.deepEqual(encodeAnswer(perm, { kind: 'deny' }), permissionDeny());
  assert.deepEqual(encodeAnswer(choice, { kind: 'choice', picks: { 'Which?': 'B' } }), choiceAnswer(TI, { 'Which?': 'B' }));
  assert.deepEqual(encodeAnswer({ ...choice, source: 'codex' }, { kind: 'choice', picks: { 'Which?': 'B' } }), choiceAnswer(TI, { 'Which?': 'B' }, 'codex'), 'codex questions: a Codex choice gets the Codex shape');
  assert.deepEqual(encodeAnswer(reply, { kind: 'reply', text: 'carry on' }), stopReply('carry on'));
});
test('encodeAnswer: answers that do not fit the item kind, or are malformed, are refused (null)', () => {
  assert.equal(encodeAnswer(choice, { kind: 'allow', always: false }), null);
  assert.equal(encodeAnswer(perm, { kind: 'reply', text: 'x' }), null);
  assert.equal(encodeAnswer(reply, { kind: 'reply', text: '   ' }), null);
  assert.equal(encodeAnswer(choice, { kind: 'choice', picks: null }), null);
  assert.equal(encodeAnswer(perm, null), null);
  assert.equal(encodeAnswer(null, { kind: 'deny' }), null);
});

test('dockBounds: bottom-right of the work area with a 16 px margin', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(dockBounds(wa, 272, 300), { x: 1920 - 272 - 16, y: 1040 - 300 - 16, width: 272, height: 300 });
});
test('dockBounds: height capped at 60% of the work-area height; offset work areas respected', () => {
  const wa = { x: 100, y: 50, width: 1000, height: 1000 };
  assert.deepEqual(dockBounds(wa, 72, 5000), { x: 100 + 1000 - 72 - 16, y: 50 + 1000 - 600 - 16, width: 72, height: 600 });
  assert.equal(dockBounds(wa, 272, 0).height, 1);
  assert.equal(dockBounds(wa, 272, 120.4).height, 121);
});

test('panelBounds: HUD in the right half → panel on the left, 8 px gap, arrow at the row', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  const hud = { x: 1632, y: 600, width: 272, height: 400 };
  assert.deepEqual(panelBounds(hud, wa, { height: 300, rowY: 100 }),
    { x: 1632 - 8 - 340, y: 660, width: 340, height: 300, side: 'left', arrowY: 40 });
});
test('panelBounds: HUD in the left half → panel on the right', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  const hud = { x: 16, y: 100, width: 272, height: 400 };
  assert.deepEqual(panelBounds(hud, wa, { height: 200, rowY: 60 }),
    { x: 16 + 272 + 8, y: 120, width: 340, height: 200, side: 'right', arrowY: 40 });
});
test("panelBounds: preferred side doesn't fit → other side; neither fits → side with more room, clamped inside the work area", () => {
  // The preferred side always has at least as much room as the other (room left − room right is twice
  // the HUD centre's offset from the work area's middle), so when it doesn't fit, the other doesn't
  // either and the "more room" rule decides: the panel may then overlap the HUD, clamped inside.
  const wa = { x: 0, y: 0, width: 800, height: 1000 };
  assert.deepEqual(panelBounds({ x: 400, y: 300, width: 272, height: 300 }, wa, { height: 200, rowY: 40 }),
    { x: 52, y: 300, width: 340, height: 200, side: 'left', arrowY: 40 }, 'fits on the preferred side');
  const left = panelBounds({ x: 300, y: 300, width: 272, height: 300 }, wa, { height: 200, rowY: 40 });
  assert.equal(left.side, 'left'); assert.equal(left.x, 0, '300 px of room on the left, 228 on the right');
  const right = panelBounds({ x: 220, y: 300, width: 272, height: 300 }, wa, { height: 200, rowY: 40 });
  assert.equal(right.side, 'right'); assert.equal(right.x, 800 - 340, '308 px of room on the right, 220 on the left');
  const second = panelBounds({ x: 2150, y: 300, width: 272, height: 300 }, { x: 1920, y: 0, width: 700, height: 1000 }, { height: 200, rowY: 40 });
  assert.equal(second.side, 'left'); assert.equal(second.x, 1920, 'an offset work area clamps to its own left edge');
});
test('panelBounds: height capped at 60% of the work area; y clamped inside it; arrowY between 16 and height-16', () => {
  const wa = { x: 0, y: 40, width: 1920, height: 1000 };
  const low = panelBounds({ x: 1632, y: 640, width: 272, height: 384 }, wa, { height: 5000, rowY: 350 });
  assert.equal(low.height, 600);
  assert.equal(low.y, 40 + 1000 - 600, 'pushed up so the bottom stays inside');
  assert.equal(low.arrowY, 640 + 350 - low.y);
  const top = panelBounds({ x: 1632, y: 40, width: 272, height: 384 }, wa, { height: 300, rowY: 10 });
  assert.equal(top.y, 40, 'never above the work area');
  assert.equal(top.arrowY, 16, 'row above the panel top: arrow pinned 16 px down');
  const bottom = panelBounds({ x: 1632, y: 640, width: 272, height: 384 }, wa, { height: 200, rowY: 390 });
  assert.equal(bottom.y, 40 + 1000 - 200);
  assert.equal(bottom.arrowY, 200 - 16, 'row below the panel bottom: arrow pinned 16 px up');
});
test('panelTarget: null when collapsed, hidden, or the agent is not in the snapshot (Review Focus 4); the id otherwise', () => {
  const snap = { agents: [{ id: 's1' }, { id: 's2' }] };
  assert.equal(panelTarget('s1', snap, { collapsed: false, visible: true }), 's1');
  assert.equal(panelTarget('s1', snap, { collapsed: true, visible: true }), null);
  assert.equal(panelTarget('s1', snap, { collapsed: false, visible: false }), null);
  assert.equal(panelTarget('gone', snap, { collapsed: false, visible: true }), null);
  assert.equal(panelTarget(null, snap, { collapsed: false, visible: true }), null);
  assert.equal(panelTarget('s1', null, { collapsed: false, visible: true }), null);
});

test('panelTarget: collapsed + hasCard → id; collapsed without card → null; hidden → null (Review Focus 4)', () => {
  const snap = { agents: [{ id: 's1' }, { id: 's2' }] };
  assert.equal(panelTarget('s1', snap, { collapsed: true, visible: true, hasCard: true }), 's1', 'the asking agent opens beside the collapsed face');
  assert.equal(panelTarget('s1', snap, { collapsed: true, visible: true, hasCard: false }), null);
  assert.equal(panelTarget('s1', snap, { collapsed: true, visible: false, hasCard: true }), null, 'a hidden HUD never has a panel');
  assert.equal(panelTarget('s1', snap, { collapsed: false, visible: false, hasCard: true }), null);
  assert.equal(panelTarget('gone', snap, { collapsed: true, visible: true, hasCard: true }), null, 'still only agents in the snapshot');
  assert.equal(panelTarget('s1', snap, { collapsed: false, visible: true, hasCard: true }), 's1');
});

test('panelBounds: a selection without a known row (rowY null) sits level with the HUD top, like no rowY', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  const hud = { x: 1632, y: 600, width: 272, height: 400 };
  assert.deepEqual(panelBounds(hud, wa, { height: 300, rowY: null }), panelBounds(hud, wa, { height: 300 }));
  assert.equal(panelBounds(hud, wa, { height: 300, rowY: null }).y, 600);
});

const C = (id, sessionId) => ({ id, sessionId, kind: 'permission', display: sessionId, cls: 'x', source: 'claude', line: '', expiresAt: 1, canOpen: true });
const SNAP = { agents: [{ id: 's1' }, { id: 's2' }, { id: 's9' }] };
const HUD = { collapsed: false, visible: true, tuckOpen: false };

test('stack: STACK_INIT is empty', () => {
  assert.deepEqual(STACK_INIT, { selected: null, auto: false, before: null, expandedId: null, hidden: false, seen: [] });
});

const deepFreeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); } return o; };

test('stack functions never mutate their input state (deep-frozen hidden and expanded-auto states)', () => {
  const cards = [C('a', 's1'), C('b', 's2')];
  const hidden = deepFreeze({ ...STACK_INIT, selected: { id: 's9', rowY: 1 }, hidden: true, seen: ['a'] });
  const expanded = deepFreeze({ selected: { id: 's1', rowY: null }, auto: true, before: { id: 's9', rowY: 1 }, expandedId: 'a', hidden: false, seen: [] });
  const keep = JSON.stringify([hidden, expanded]);
  assert.equal(stackUpdate(hidden, cards).hidden, false, 'unseen card b unhides');
  assert.equal(stackUpdate(hidden, [C('a', 's1')]).hidden, true);
  assert.deepEqual(stackUpdate(expanded, [C('b', 's2')]).selected, { id: 's9', rowY: 1 }, 'vanished expanded card restores before');
  assert.equal(stackUpdate(expanded, [C('b', 's2')]).expandedId, null);
  assert.equal(stackExpand(expanded, 'b', cards).expandedId, 'b');
  assert.equal(stackExpand(expanded, 'a', cards).expandedId, null);
  assert.equal(stackExpand(hidden, 'a', cards).auto, true);
  assert.equal(stackHide(expanded, cards).hidden, true);
  assert.equal(stackShow(hidden).hidden, false);
  assert.equal(userSelect(expanded, { id: 's2', rowY: 0 }, cards).expandedId, null);
  assert.equal(userSelect(hidden, { id: 's1', rowY: 0 }, cards).hidden, false);
  assert.equal(JSON.stringify([hidden, expanded]), keep);
});

test('(a) two cards arrive: stack visible, nothing selected', () => {
  const cards = [C('a', 's1'), C('b', 's2')];
  const s = stackUpdate(STACK_INIT, cards);
  assert.equal(stackVisible(s, cards), true);
  assert.equal(s.selected, null);
});

test('stackExpand: unknown id changes nothing; same id collapses', () => {
  const cards = [C('a', 's1')];
  assert.deepEqual(stackExpand(STACK_INIT, 'zz', cards), STACK_INIT);
  const e = stackExpand(STACK_INIT, 'a', cards);
  assert.deepEqual(e, { ...STACK_INIT, selected: { id: 's1', rowY: null }, auto: true, expandedId: 'a' });
  assert.deepEqual(stackExpand(e, 'a', cards), STACK_INIT, 'collapsing restores before (null)');
  const keep = stackExpand({ ...STACK_INIT, selected: { id: 's1', rowY: 50 } }, 'a', cards);
  assert.deepEqual(keep.selected, { id: 's1', rowY: 50 }, 'same agent keeps rowY');
});

test("(b) expand over the user's s9 details; answering the card restores s9", () => {
  const s9 = { id: 's9', rowY: 70 };
  const cards = [C('a', 's1')];
  let s = stackExpand({ ...STACK_INIT, selected: s9 }, 'a', cards);
  assert.deepEqual(s.selected, { id: 's1', rowY: null });
  assert.deepEqual(s.before, s9);
  s = stackUpdate(s, []);
  assert.deepEqual(s.selected, s9);
  assert.equal(s.expandedId, null);
  assert.equal(s.auto, false);
});

test('(c) expand A then B: expandedId is B, before is still the original selection', () => {
  const s9 = { id: 's9', rowY: 70 };
  const cards = [C('a', 's1'), C('b', 's2')];
  let s = stackExpand({ ...STACK_INIT, selected: s9 }, 'a', cards);
  s = stackExpand(s, 'b', cards);
  assert.equal(s.expandedId, 'b');
  assert.deepEqual(s.before, s9);
  assert.deepEqual(s.selected, { id: 's2', rowY: null });
});

test('stackUpdate: a vanished expanded card clears it; a non-auto selection is kept', () => {
  const sel = { id: 's2', rowY: 3 };
  const s = stackUpdate({ ...STACK_INIT, selected: sel, expandedId: 'gone' }, [C('a', 's1')]);
  assert.equal(s.expandedId, null);
  assert.deepEqual(s.selected, sel);
});

test('(d) stackHide hides; same cards stay hidden; a new card shows the stack again', () => {
  const ab = [C('a', 's1'), C('b', 's2')];
  const h = stackHide(stackExpand(STACK_INIT, 'a', ab), ab);
  assert.deepEqual(h, { ...STACK_INIT, hidden: true, seen: ['a', 'b'] });
  assert.equal(stackVisible(h, ab), false);
  assert.equal(stackUpdate(h, ab).hidden, true);
  const abc = [...ab, C('c', 's3')];
  const more = stackUpdate(h, abc);
  assert.equal(more.hidden, false);
  assert.deepEqual(more.seen, []);
  assert.equal(stackVisible(more, abc), true);
  assert.deepEqual(stackHide(STACK_INIT, []), STACK_INIT, 'no cards: nothing to hide');
  assert.equal(stackUpdate(h, []).hidden, false, 'no cards at all clears hidden');
  assert.deepEqual(stackShow(h), { ...h, hidden: false, seen: [] });
});

test('(e) hidden + userSelect: waiting row shows the stack; non-waiting row stays hidden with details', () => {
  const ab = [C('a', 's1')];
  const h = stackHide(STACK_INIT, ab);
  const w = userSelect(h, { id: 's1', rowY: 5 }, ab);
  assert.equal(w.hidden, false);
  assert.deepEqual(w.seen, []);
  const n = userSelect(h, { id: 's9', rowY: 5 }, ab);
  assert.equal(n.hidden, true);
  assert.deepEqual(panelShows(n, { ...SNAP, cards: ab }, { ...HUD }), { stack: false, detailId: 's9' });
});

test('userSelect: replaces auto/before; collapses a card of another session, keeps one of the same', () => {
  const cards = [C('a', 's1')];
  const e = stackExpand({ ...STACK_INIT, selected: { id: 's9', rowY: 1 } }, 'a', cards);
  assert.deepEqual(userSelect(e, { id: 's2', rowY: 9 }, cards), { ...STACK_INIT, selected: { id: 's2', rowY: 9 } });
  const same = userSelect(e, { id: 's1', rowY: 9 }, cards);
  assert.equal(same.expandedId, 'a');
  assert.equal(same.auto, false);
  assert.equal(same.before, null);
  assert.equal(userSelect(e, null, cards).expandedId, null);
  assert.equal(userSelect(STACK_INIT, { id: 's1', rowY: 0 }).selected.id, 's1', 'cards defaults to []');
});

test("(f) collapsed HUD: detailId only for the expanded card's agent; hidden HUD shows nothing", () => {
  const cards = [C('a', 's1'), C('b', 's2')];
  const col = { ...HUD, collapsed: true };
  const e = stackExpand(STACK_INIT, 'a', cards);
  assert.deepEqual(panelShows(e, { ...SNAP, cards }, { ...col }), { stack: true, detailId: 's1' });
  const other = userSelect(STACK_INIT, { id: 's2', rowY: 1 }, cards);
  assert.deepEqual(panelShows(other, { ...SNAP, cards }, { ...col }), { stack: true, detailId: null });
  assert.deepEqual(panelShows(other, { ...SNAP, cards }, { ...HUD, visible: false }), { stack: false, detailId: null });
  assert.deepEqual(panelShows(other, { ...SNAP, cards }, { ...HUD }), { stack: true, detailId: 's2' });
  assert.deepEqual(panelShows(STACK_INIT, { ...SNAP, cards }, { ...HUD }), { stack: true, detailId: null });
});

test('panelShows reads cards from the snapshot: the brief signature shows the stack', () => {
  const cards = [C('a', 's1')];
  assert.equal(panelShows(STACK_INIT, { ...SNAP, cards }, { collapsed: false, visible: true, tuckOpen: false }).stack, true);
  assert.equal(panelShows(STACK_INIT, SNAP, { collapsed: false, visible: true, tuckOpen: false }).stack, false, 'no cards, no stack');
});

test('Green Goblin: every state with cards that is not hidden shows the stack while visible', () => {
  const cards = [C('a', 's1'), C('b', 's2')];
  const hid = stackHide(STACK_INIT, cards);
  const states = [stackUpdate(STACK_INIT, cards), stackExpand(STACK_INIT, 'a', cards),
    stackExpand(stackExpand(STACK_INIT, 'a', cards), 'b', cards), userSelect(STACK_INIT, { id: 's9', rowY: 1 }, cards),
    userSelect(hid, { id: 's1', rowY: 1 }, cards), stackShow(hid), stackUpdate(hid, [...cards, C('c', 's3')])];
  for (const s of states) for (const collapsed of [false, true]) for (const tuckOpen of [false, true]) {
    assert.equal(s.hidden, false);
    assert.equal(panelShows(s, { ...SNAP, cards }, { collapsed, visible: true, tuckOpen }).stack, true);
  }
});

function fakeClock() {
  let t = 0; const timers = [];
  return {
    now: () => t,
    setTimer: (fn, ms) => { timers.push({ fn, at: t + ms }); return timers.length; },
    advance(ms) {
      t += ms;
      for (const x of timers) if (!x.done && x.at <= t) { x.done = true; x.fn(); }
    },
  };
}
test('move: anchorFrom keeps the edges nearest the window centre', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(anchorFrom({ x: 1500, y: 700, width: 272, height: 300 }, wa), { h: 'right', v: 'bottom', x: 1772, y: 1000 });
  assert.deepEqual(anchorFrom({ x: 40, y: 30, width: 272, height: 300 }, wa), { h: 'left', v: 'top', x: 40, y: 30 });
  assert.deepEqual(anchorFrom({ x: 1600, y: 20, width: 272, height: 200 }, wa), { h: 'right', v: 'top', x: 1872, y: 20 });
});
test('move: placeBounds without an anchor is the default bottom-right dock', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(placeBounds(wa, 272, 300, undefined), dockBounds(wa, 272, 300));
  assert.deepEqual(placeBounds(wa, 272, 300, { h: 'sideways', v: 'top', x: 1, y: 1 }), dockBounds(wa, 272, 300));
});
test('move: a bottom-right anchor grows upward and collapses toward the right edge', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  const a = { h: 'right', v: 'bottom', x: 1772, y: 1000 };
  assert.deepEqual(placeBounds(wa, 272, 300, a), { x: 1500, y: 700, width: 272, height: 300 });
  assert.deepEqual(placeBounds(wa, 272, 500, a), { x: 1500, y: 500, width: 272, height: 500 });
  assert.deepEqual(placeBounds(wa, 72, 300, a), { x: 1700, y: 700, width: 72, height: 300 });
});
test('move: a top-left anchor grows downward; height still capped at 60% of the work area', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1000 };
  const a = { h: 'left', v: 'top', x: 40, y: 30 };
  assert.deepEqual(placeBounds(wa, 272, 300, a), { x: 40, y: 30, width: 272, height: 300 });
  assert.deepEqual(placeBounds(wa, 272, 5000, a), { x: 40, y: 30, width: 272, height: 600 });
});
test('move: the HUD is kept fully inside the work area (dragged off-screen or display shrank)', () => {
  const wa = { x: 1920, y: 0, width: 1280, height: 1000 };
  assert.deepEqual(placeBounds(wa, 272, 300, { h: 'left', v: 'top', x: 3300, y: -50 }), { x: 1920 + 1280 - 272, y: 0, width: 272, height: 300 });
  assert.deepEqual(placeBounds(wa, 272, 300, { h: 'right', v: 'bottom', x: 100, y: 5000 }), { x: 1920, y: 700, width: 272, height: 300 });
});
test('move: anchorPoint lies just inside the anchored corner, so a shared monitor edge picks the right display', () => {
  assert.deepEqual(anchorPoint({ h: 'right', v: 'bottom', x: 1920, y: 1040 }), { x: 1919, y: 1039 });
  assert.deepEqual(anchorPoint({ h: 'left', v: 'top', x: 1920, y: 0 }), { x: 1920, y: 0 });
});

test('snap: dropped within 24 px of an edge -> lined up 16 px in from it', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(snapBounds({ x: 10, y: 400, width: 272, height: 300 }, wa), { x: 16, y: 400, width: 272, height: 300 });
  assert.deepEqual(snapBounds({ x: 30, y: 400, width: 272, height: 300 }, wa), { x: 30, y: 400, width: 272, height: 300 }, '30 px away: left alone');
  assert.deepEqual(snapBounds({ x: 1920 - 272 - 5, y: 400, width: 272, height: 300 }, wa), { x: 1920 - 272 - 16, y: 400, width: 272, height: 300 });
  assert.deepEqual(snapBounds({ x: 800, y: 1040 - 300 - 20, width: 272, height: 300 }, wa), { x: 800, y: 1040 - 300 - 16, width: 272, height: 300 });
});
test('snap: near two edges -> into that corner; past the edge counts as near', () => {
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(snapBounds({ x: 3, y: -40, width: 272, height: 300 }, wa), { x: 16, y: 16, width: 272, height: 300 });
  assert.deepEqual(snapBounds({ x: 1920 - 272 + 50, y: 1040 - 300 - 2, width: 272, height: 300 }, wa), { x: 1920 - 272 - 16, y: 1040 - 300 - 16, width: 272, height: 300 });
});
test('snap: works on a second monitor with an offset work area', () => {
  const wa = { x: 1920, y: 0, width: 1280, height: 1000 };
  assert.deepEqual(snapBounds({ x: 1925, y: 990 - 300, width: 272, height: 300 }, wa), { x: 1936, y: 1000 - 300 - 16, width: 272, height: 300 });
  assert.deepEqual(snapBounds({ x: 2400, y: 500, width: 272, height: 300 }, wa), { x: 2400, y: 500, width: 272, height: 300 });
});

test('createThrottle: first call runs at once, a burst collapses into one trailing call', () => {
  const c = fakeClock(); let n = 0;
  const push = createThrottle(() => { n++; }, 100, c);
  push(); assert.equal(n, 1);
  c.advance(10); push(); push(); push(); assert.equal(n, 1);
  c.advance(89); assert.equal(n, 1);
  c.advance(1); assert.equal(n, 2);
  c.advance(500); assert.equal(n, 2);
  push(); assert.equal(n, 3);
});
test('createThrottle: a call during the window is never lost', () => {
  const c = fakeClock(); let n = 0;
  const push = createThrottle(() => { n++; }, 100, c);
  push(); c.advance(99); push(); c.advance(1); assert.equal(n, 2);
});

test('I10: removeHooksCli removes the HUD hooks from the target file and never throws', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hud-rm-'));
  try {
    const file = path.join(dir, 'settings.json');
    const user = { model: 'm', hooks: { Stop: [{ matcher: '', hooks: [{ type: 'command', command: 'echo hi' }] }] } };
    fs.writeFileSync(file, JSON.stringify(user, null, 2) + '\n');
    assert.equal(installHooks(file, { port: 47821, secret: 'k' }).ok, true);
    const r = removeHooksCli({ target: { path: file, blocked: false }, uninstall: uninstallHooks });
    assert.equal(r.ok, true);
    assert.match(r.message, /removed/);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), user);
    assert.match(removeHooksCli({ target: { path: file, blocked: false }, uninstall: uninstallHooks }).message, /no hooks to remove/);
    const bad = removeHooksCli({ target: { path: file, blocked: false }, uninstall: () => { throw new Error('locked'); } });
    assert.equal(bad.ok, false); assert.match(bad.message, /locked/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('I10: removeHooksCli on a blocked dev build touches nothing', () => {
  let calls = 0;
  const r = removeHooksCli({ target: { path: null, blocked: true }, uninstall: () => { calls++; return { ok: true }; } });
  assert.equal(calls, 0); assert.equal(r.ok, false); assert.match(r.message, /AGENT_HUD_SETTINGS_PATH/);
});

test('I9b: createThrottle does not freeze when the clock steps backwards', () => {
  let t = 1_000_000; const timers = [];
  const clock = {
    now: () => t,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
  };
  let n = 0;
  const push = createThrottle(() => { n++; }, 100, clock);
  push(); assert.equal(n, 1);
  t = 1000; // the wall clock jumps back ~16 minutes
  push(); assert.equal(n, 1);
  assert.equal(timers.length, 1);
  assert.ok(timers[0].ms <= 100, `trailing call waits at most one window, not ${timers[0].ms} ms`);
  timers[0].fn(); assert.equal(n, 2);
  t += 100; push(); assert.equal(n, 3, 'and runs normally afterwards');
});

test('isInteractive: known sessions decide from kind without re-reading', () => {
  let reads = 0;
  const check = createInteractiveCheck({
    current: () => [{ sessionId: 'a', kind: 'interactive' }, { sessionId: 'b', kind: 'sdk-cli' }],
    reread: () => { reads++; return []; },
  });
  assert.equal(check('a'), true); assert.equal(check('b'), false); assert.equal(reads, 0);
});
test('isInteractive: a missing id re-reads the session files once, then decides; still unknown -> false', () => {
  let reads = 0;
  const check = createInteractiveCheck({
    current: () => [],
    reread: () => { reads++; return [{ sessionId: 'n', kind: 'interactive' }]; },
  });
  assert.equal(check('n'), true); assert.equal(reads, 1);
  assert.equal(check('ghost'), false); assert.equal(reads, 2);
});
test('isInteractive: a throwing re-read counts as unknown (false)', () => {
  const check = createInteractiveCheck({ current: () => [], reread: () => { throw new Error('io'); } });
  assert.equal(check('x'), false);
});

test('loadConfig: creates config.json with port 47821 and a 32-hex secret, then keeps it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hud-cfg-'));
  try {
    const file = path.join(dir, 'sub', 'config.json');
    const a = loadConfig(file);
    assert.equal(a.port, 47821);
    assert.match(a.secret, /^[0-9a-f]{32}$/);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), a);
    const b = loadConfig(file);
    assert.deepEqual(b, a);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('loadConfig: keeps a custom port and extra keys; repairs a missing secret; survives a corrupt file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hud-cfg-'));
  try {
    const file = path.join(dir, 'config.json');
    fs.writeFileSync(file, JSON.stringify({ port: 50000, offeredHooks: true }));
    const a = loadConfig(file);
    assert.equal(a.port, 50000); assert.equal(a.offeredHooks, true); assert.match(a.secret, /^[0-9a-f]{32}$/);
    fs.writeFileSync(file, '{not json');
    const b = loadConfig(file);
    assert.equal(b.port, 47821); assert.match(b.secret, /^[0-9a-f]{32}$/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('I1: settingsTarget: a dev build without AGENT_HUD_SETTINGS_PATH is blocked and never names the global file', () => {
  const home = 'C:/Users/u';
  assert.deepEqual(settingsTarget({ isPackaged: false, envPath: undefined, home }), { path: null, blocked: true });
  assert.deepEqual(settingsTarget({ isPackaged: false, envPath: '', home }), { path: null, blocked: true });
  assert.deepEqual(settingsTarget({ isPackaged: false, envPath: 'C:/spike/s.json', home }), { path: 'C:/spike/s.json', blocked: false });
});
test('I1: settingsTarget: the packaged app uses ~/.claude/settings.json unless the env override is set', () => {
  const home = 'C:/Users/u';
  assert.deepEqual(settingsTarget({ isPackaged: true, envPath: undefined, home }), { path: path.join(home, '.claude', 'settings.json'), blocked: false });
  assert.deepEqual(settingsTarget({ isPackaged: true, envPath: 'C:/x.json', home }), { path: 'C:/x.json', blocked: false });
});

test('I4: guarded runs the function, and a throw is logged with its label instead of escaping', () => {
  const logged = [];
  const log = (label, err) => logged.push([label, err.message]);
  assert.equal(guarded('add', (a, b) => a + b, log)(2, 3), 5);
  const boom = guarded('stage tick', () => { throw new Error('bad view'); }, log);
  assert.doesNotThrow(() => boom());
  assert.equal(boom(), undefined);
  assert.deepEqual(logged[0], ['stage tick', 'bad view']);
  const worse = guarded('push', () => { throw new Error('x'); }, () => { throw new Error('log broke'); });
  assert.doesNotThrow(() => worse(), 'a throwing logger never escapes either');
});

// A fake BrowserWindow for releaseFocusOf: records the calls that can move the foreground.
const fakeWin = ({ focusable = false, focused = false, destroyed = false, onTop = false } = {}) => {
  const calls = [];
  return {
    calls,
    isDestroyed: () => destroyed,
    isFocusable: () => focusable,
    isFocused: () => focused,
    isAlwaysOnTop: () => onTop,
    setAlwaysOnTop: (on) => { calls.push(['setAlwaysOnTop', on]); onTop = !!on; },
    setFocusable: (on) => { calls.push(['setFocusable', on]); focusable = !!on; },
    blur: () => { calls.push(['blur']); focused = false; },
  };
};

// Hands-on check 3 (2026-11-17): after typing an answer, the foreground went to the taskbar. Windows
// deactivates to the next visible window in z-order, and for an always-on-top window that is another
// always-on-top one (taskbar, HUD). Spike 7 (spikes/focus-giveback.mjs): leaving the topmost band for
// the hand-back gives the focus to the window the user typed from, every run.
test('hands-on 3: releaseFocusOf leaves the always-on-top band while giving the focus back, then returns to it', () => {
  const panel = fakeWin({ focusable: true, focused: true, onTop: true });
  releaseFocusOf(panel);
  assert.deepEqual(panel.calls, [['setAlwaysOnTop', false], ['setFocusable', false], ['blur'], ['setAlwaysOnTop', true]]);
  assert.equal(panel.isAlwaysOnTop(), true, 'still on top afterwards');
  const clickedAway = fakeWin({ focusable: true, focused: false, onTop: true });
  releaseFocusOf(clickedAway);
  assert.deepEqual(clickedAway.calls, [['setFocusable', false]], 'no focus to give back: the z-order is left alone');
});

test('v1.2 I1: releaseFocusOf leaves a window that never became focusable alone (no SetFocusable deactivate)', () => {
  const never = fakeWin();
  releaseFocusOf(never);
  assert.deepEqual(never.calls, [], 'the panel hidden after Allow/Deny/✕ never had the focus: nothing to give back');
  const typed = fakeWin({ focusable: true, focused: true });
  releaseFocusOf(typed);
  assert.deepEqual(typed.calls, [['setFocusable', false], ['blur']], 'typing then sending: non-focusable again, focus given back');
  const clickedAway = fakeWin({ focusable: true, focused: false });
  releaseFocusOf(clickedAway);
  assert.deepEqual(clickedAway.calls, [['setFocusable', false]], 'focusable but no longer focused: no blur');
  const gone = fakeWin({ focusable: true, focused: true, destroyed: true });
  releaseFocusOf(gone);
  assert.deepEqual(gone.calls, []);
  assert.doesNotThrow(() => releaseFocusOf(null));
});

test('v1.2 M2: a ✕ closes the panel only when it names the agent still selected (an auto-switch can land mid-click)', () => {
  assert.equal(closeApplies('s1', 's1'), true);
  assert.equal(closeApplies('s1', 's2'), false, 'a question switched the panel to s2: the ✕ meant for s1 does not close it');
  assert.equal(closeApplies(null, 's2'), false);
  assert.equal(closeApplies(undefined, 's2'), false);
  assert.equal(closeApplies('s1', null), false, 'nothing selected: nothing to close');
  assert.equal(closeApplies(7, '7'), true);
});

test('v1.3: a tucked chat is a panel target only while the tucked list is open', () => {
  const snap = { agents: [{ id: 'a' }], tucked: [{ id: 't' }] };
  const hud = { collapsed: false, visible: true, hasCard: false };
  assert.equal(panelTarget('t', snap, { ...hud, tuckOpen: true }), 't');
  assert.equal(panelTarget('t', snap, { ...hud, tuckOpen: false }), null, 'folding the list closes its panel');
  assert.equal(panelTarget('a', snap, { ...hud, tuckOpen: false }), 'a');
  assert.equal(panelTarget('gone', snap, { ...hud, tuckOpen: true }), null, 'a ✕-hidden chat with the list folded, or one that left');
});

test('Task 10: codexTarget: the env path wins; packaged needs ~/.codex; a dev build is blocked', () => {
  const home = 'C://Users//x';
  const yes = () => true, no = () => false;
  assert.deepEqual(codexTarget({ isPackaged: false, envPath: 'C:/t/hooks.json', home, exists: no }), { path: 'C:/t/hooks.json', blocked: false });
  assert.deepEqual(codexTarget({ isPackaged: true, envPath: 'C:/t/hooks.json', home, exists: no }), { path: 'C:/t/hooks.json', blocked: false });
  assert.deepEqual(codexTarget({ isPackaged: true, envPath: undefined, home, exists: yes }), { path: path.join(home, '.codex', 'hooks.json'), blocked: false });
  assert.deepEqual(codexTarget({ isPackaged: true, envPath: '', home, exists: no }), { path: null, blocked: true });
  assert.deepEqual(codexTarget({ isPackaged: false, envPath: undefined, home, exists: yes }), { path: null, blocked: true });
  const seen = [];
  codexTarget({ isPackaged: true, home, exists: (p) => { seen.push(p); return true; } });
  assert.deepEqual(seen, [path.join(home, '.codex')]);
});
test('Task 10: codexOfferDue is true only when never offered, not blocked and not installed', () => {
  const ok = { path: 'C:/h.json', blocked: false };
  assert.equal(codexOfferDue({ cfg: {}, target: ok, installed: false }), true);
  assert.equal(codexOfferDue({ cfg: { offeredCodexHooks: true }, target: ok, installed: false }), false);
  assert.equal(codexOfferDue({ cfg: {}, target: { path: null, blocked: true }, installed: false }), false);
  assert.equal(codexOfferDue({ cfg: {}, target: ok, installed: true }), false);
});
test('Task 10: removeHooksCli with a Codex target removes from both and reports both', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hud-rm2-'));
  try {
    const claude = path.join(dir, 'settings.json'), codex = path.join(dir, 'hooks.json');
    fs.writeFileSync(claude, '{}\n');
    assert.equal(installHooks(claude, { port: 47821, secret: 'k' }).ok, true);
    const command = codexHookCommand('C://x//resources');
    assert.equal(installCodexHooksFile(codex, command).ok, true);
    const r = removeHooksCli({
      target: { path: claude, blocked: false }, uninstall: uninstallHooks,
      codex: { target: { path: codex, blocked: false }, uninstall: (f) => removeCodexHooksFile(f, command) },
    });
    assert.equal(r.ok, true);
    assert.equal(r.messages.length, 2);
    assert.match(r.messages[0], /hooks removed from .*settings\.json/);
    assert.match(r.messages[1], /Codex.*removed from .*hooks\.json/);
    assert.match(r.message, /settings\.json[\s\S]*hooks\.json/);
    assert.equal(JSON.parse(fs.readFileSync(codex, 'utf8')).hooks, undefined);
    const blocked = removeHooksCli({ target: { path: claude, blocked: false }, uninstall: uninstallHooks, codex: { target: { path: null, blocked: true }, uninstall: () => { throw new Error('no'); } } });
    assert.match(blocked.messages[1], /Codex hooks not changed/);
    assert.equal(removeHooksCli({ target: { path: claude, blocked: false }, uninstall: uninstallHooks }).messages.length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Task 10 fix: codexStatus: missing config.toml -> approve; unreadable -> no approval line; approved -> installed', () => {
  const hooksPath = 'C:/h/.codex/hooks.json';
  const positions = [{ event: 'Stop', group: 0, hook: 0 }];
  const label = (o) => codexStatusLabel(codexStatus({ positions, hooksPath, ...o }));
  assert.equal(label({ configCode: 'ENOENT' }), 'Codex hooks: approve in Codex Settings → Hooks');
  assert.equal(label({ configCode: 'EACCES' }), 'Codex hooks: installed');
  assert.equal(label({ configText: '' }), 'Codex hooks: approve in Codex Settings → Hooks');
  assert.equal(label({ configText: "[hooks.state.'C:/h/.codex/hooks.json:stop:0:0']\ntrusted_hash = 'x'\n" }), 'Codex hooks: installed');
  assert.equal(codexStatusLabel(codexStatus({ positions: [], hooksPath, configCode: 'ENOENT' })), 'Codex hooks: not installed');
});

test('codexStatus returns the approval memory and keeps it across calls', () => {
  const hooksPath = 'C:/h/.codex/hooks.json';
  const positions = [{ event: 'Stop', group: 0, hook: 0 }];
  const text = "[hooks.state.'C:/h/.codex/hooks.json:stop:0:0']\ntrusted_hash = 'x'\n";
  const a = codexStatus({ positions, hooksPath, configText: text, memory: {} });
  assert.deepEqual(a.missing, []);
  assert.deepEqual(a.memory, { Stop: { pos: '0:0', hash: 'x', pending: false } });
  const moved = codexStatus({ positions: [{ event: 'Stop', group: 1, hook: 0 }], hooksPath, configText: "[hooks.state.'C:/h/.codex/hooks.json:stop:1:0']\ntrusted_hash = 'old'\n", memory: a.memory });
  assert.deepEqual(moved.missing, ['Stop']);
  assert.equal(codexStatus({ positions, hooksPath, configCode: 'EACCES', memory: a.memory }).memory, a.memory);
});

test('codexTrustDue is true only with consent, a usable target and unapproved hooks', () => {
  const ok = { path: 'C:/h.json', blocked: false };
  assert.equal(codexTrustDue({ cfg: {}, target: ok, missing: ['Stop'] }), false);
  assert.equal(codexTrustDue({ cfg: { codexAutoTrust: true }, target: { path: null, blocked: true }, missing: ['Stop'] }), false);
  assert.equal(codexTrustDue({ cfg: { codexAutoTrust: true }, target: ok, missing: [] }), false);
  assert.equal(codexTrustDue({ cfg: { codexAutoTrust: true }, target: ok, missing: ['Stop'] }), true);
  assert.equal(codexTrustDue({ cfg: null, target: ok, missing: ['Stop'] }), false);
});

test('recordText per kind', () => {
  const bash = { kind: 'permission', payload: { tool_name: 'Bash', tool_input: { command: 'npm test' } } };
  assert.equal(recordText(bash, { kind: 'allow' }), 'Agent HUD · Allowed: npm test');
  assert.equal(recordText(bash, { kind: 'allow', always: true }), 'Agent HUD · Always allowed here: npm test');
  assert.equal(recordText(bash, { kind: 'deny' }), 'Agent HUD · Denied: npm test');
  const edit = { kind: 'permission', payload: { tool_name: 'Edit', tool_input: { file_path: 'C:/p/src/a.ts' } } };
  assert.equal(recordText(edit, { kind: 'allow' }), 'Agent HUD · Allowed: Edit a.ts');
  const ch = { kind: 'choice', payload: { tool_input: { questions: [{ question: 'Which DB?' }, { question: 'Port?' }] } } };
  assert.equal(recordText(ch, { kind: 'choice', picks: { 'Which DB?': 'Postgres', 'Port?': ['5432', '5433'] } }), 'Agent HUD · Answered: Which DB? → Postgres; Port? → 5432, 5433');
  assert.equal(recordText({ kind: 'reply', payload: {} }, { kind: 'reply', text: 'x'.repeat(200) }), `Agent HUD · You replied: ${'x'.repeat(80)}…`);
  assert.ok(recordText(bash, { kind: 'allow', always: true }).length <= 160);
  const long = { kind: 'permission', payload: { tool_name: 'Bash', tool_input: { command: 'y'.repeat(400) } } };
  assert.ok(recordText(long, { kind: 'allow' }).length <= 160);
  assert.equal(recordText({ kind: 'permission', payload: { tool_name: 'WebFetch', tool_input: {} } }, { kind: 'allow' }), 'Agent HUD · Allowed: WebFetch');
});

test('encodeAnswer: record flag adds systemMessage, never changes the decision', () => {
  assert.deepEqual(encodeAnswer(perm, { kind: 'deny' }), permissionDeny());
  assert.deepEqual(encodeAnswer(perm, { kind: 'deny' }, { record: false }), permissionDeny());
  const rec = encodeAnswer(perm, { kind: 'deny' }, { record: true });
  assert.equal(rec.systemMessage, 'Agent HUD · Denied: Bash');
  assert.deepEqual(rec.hookSpecificOutput, permissionDeny().hookSpecificOutput);
  assert.equal(encodeAnswer(perm, { kind: 'bogus' }, { record: true }), null);
  assert.equal(encodeAnswer(reply, { kind: 'reply', text: ' ' }, { record: true }), null);
});

test('encodeAnswer: a plan is never answered, whatever the response (notice-and-read)', () => {
  const plan = { id: 'plan:s1:1', sessionId: 's1', kind: 'plan', payload: { tool_input: { plan: '# p', planFilePath: 'x.md' } } };
  for (const r of [{ kind: 'plan', approve: 'acceptEdits' }, { kind: 'plan', approve: 'default' }, { kind: 'plan', keep: true, feedback: 'more' }, { kind: 'allow' }, { kind: 'deny' }]) {
    assert.equal(encodeAnswer(plan, r), null, JSON.stringify(r));
    assert.equal(encodeAnswer(plan, r, { record: true }), null, JSON.stringify(r));
  }
});

test('recordAllowed follows RECORD_HOSTS by entrypoint, Codex by source', () => {
  const hosts = new Set(['claude-vscode', 'codex']);
  assert.equal(recordAllowed({ entrypoint: 'claude-vscode' }, hosts), true);
  assert.equal(recordAllowed({ entrypoint: 'claude-desktop' }, hosts), false);
  assert.equal(recordAllowed({ source: 'codex', entrypoint: 'codex' }, hosts), true);
  assert.equal(recordAllowed({ source: 'codex' }, new Set(['claude-vscode'])), false);
  assert.equal(recordAllowed({}, hosts), false);
  assert.equal(recordAllowed(undefined, hosts), false);
  assert.equal(recordAllowed(null, hosts), false);
  assert.equal(recordAllowed({ entrypoint: 'claude-vscode' }, new Set()), false);
  assert.equal(recordAllowed({ entrypoint: 'x' }), false); // default RECORD_HOSTS
});

test('recordText: Windows paths shorten to the basename', () => {
  const edit = { kind: 'permission', payload: { tool_name: 'Edit', tool_input: { file_path: 'C:\\p\\src\\a.ts' } } };
  assert.equal(recordText(edit, { kind: 'allow' }), 'Agent HUD · Allowed: Edit a.ts');
});
test('recordText: a plan has no chat record', () => {
  const plan = { kind: 'plan', payload: {} };
  for (const r of [{ kind: 'plan', approve: 'acceptEdits' }, { kind: 'plan', approve: 'default' }, { kind: 'plan', keep: true, feedback: 'x' }]) assert.equal(recordText(plan, r), null);
});
test('recordText: malformed choice questions never throw', () => {
  for (const questions of ['x', null, [null, 5, { question: 'Q?' }]]) {
    const item = { kind: 'choice', payload: { tool_input: { questions } } };
    assert.doesNotThrow(() => recordText(item, { kind: 'choice', picks: { 'Q?': 'a' } }));
  }
  assert.equal(recordText({ kind: 'choice', payload: { tool_input: { questions: 'x' } } }, { kind: 'choice', picks: { a: 'b' } }), null);
});
test('recordText: an over-long record is exactly 160 characters ending in an ellipsis', () => {
  const long = { kind: 'permission', payload: { tool_name: 'Bash', tool_input: { command: 'y'.repeat(400) } } };
  const t = recordText(long, { kind: 'allow' });
  assert.equal(t.length, 160);
  assert.ok(t.endsWith('…'));
});

test('soundFileOk: wav/mp3/ogg by extension (any case), others and big files refused', () => {
  assert.deepEqual(soundFileOk('a.WAV', 10), { ok: true, mime: 'audio/wav' });
  assert.deepEqual(soundFileOk('a.mp3', 10), { ok: true, mime: 'audio/mpeg' });
  assert.deepEqual(soundFileOk('a.ogg', 10), { ok: true, mime: 'audio/ogg' });
  assert.deepEqual(soundFileOk('a.flac', 10), { ok: false, reason: 'type' });
  assert.deepEqual(soundFileOk('a.wav', 2 * 1024 * 1024), { ok: true, mime: 'audio/wav' });
  assert.deepEqual(soundFileOk('a.wav', 2 * 1024 * 1024 + 1), { ok: false, reason: 'size' });
});

test('readSoundFile: stats first, reads good files, null on any failure and never throws', () => {
  let read = false;
  assert.equal(readSoundFile('a.wav', { stat: () => { throw new Error('x'); }, readFile: () => { read = true; } }), null);
  assert.equal(read, false);
  assert.equal(readSoundFile('a.flac', { stat: () => ({ size: 1 }), readFile: () => { read = true; } }), null);
  assert.equal(readSoundFile('a.wav', { stat: () => ({ size: 3 * 1024 * 1024 }), readFile: () => { read = true; } }), null);
  assert.equal(read, false);
  assert.equal(readSoundFile('a.wav', { stat: () => ({ size: 1 }), readFile: () => { throw new Error('x'); } }), null);
  const r = readSoundFile('a.mp3', { stat: () => ({ size: 3 }), readFile: () => Buffer.from([1, 2, 3]) });
  assert.equal(r.mime, 'audio/mpeg');
  assert.deepEqual([...r.bytes], [1, 2, 3]);
});

test('loadConfig: old configs get the sounds default; saved sounds are kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hudcfg-'));
  const f = path.join(dir, 'config.json');
  assert.deepEqual(loadConfig(f).sounds, { muted: false, needs: null, finished: null });
  fs.writeFileSync(f, JSON.stringify({ port: 47821, secret: 'a'.repeat(32), sounds: { muted: true, needs: 'C:/x.wav' } }));
  assert.deepEqual(loadConfig(f).sounds, { muted: true, needs: 'C:/x.wav', finished: null });
  fs.writeFileSync(f, JSON.stringify({ port: 47821, secret: 'a'.repeat(32), sounds: 5 }));
  assert.deepEqual(loadConfig(f).sounds, { muted: false, needs: null, finished: null });
});

test('R3: devOverrides: a dev build takes its userData dir and port from AGENT_HUD_USER_DATA / AGENT_HUD_PORT', () => {
  const env = { AGENT_HUD_USER_DATA: 'C:/tmp/hud-dev', AGENT_HUD_PORT: '47899' };
  assert.deepEqual(devOverrides({ isPackaged: false, env }), { userData: path.resolve('C:/tmp/hud-dev'), port: 47899 });
  assert.deepEqual(devOverrides({ isPackaged: false, env: {} }), { userData: null, port: null }, 'unset: the defaults');
  assert.deepEqual(devOverrides({ isPackaged: false, env: { AGENT_HUD_USER_DATA: '  ', AGENT_HUD_PORT: '' } }), { userData: null, port: null });
});

test('R3: devOverrides: a packaged build ignores both variables', () => {
  assert.deepEqual(devOverrides({ isPackaged: true, env: { AGENT_HUD_USER_DATA: 'C:/tmp/x', AGENT_HUD_PORT: '47899' } }), { userData: null, port: null });
});

test('R3: devOverrides: a port that is not a whole number in 1..65535 is ignored', () => {
  for (const p of ['0', '65536', '-1', '47899.5', 'abc', '4e4', ' 47899x']) {
    assert.equal(devOverrides({ isPackaged: false, env: { AGENT_HUD_PORT: p } }).port, null, p);
  }
  assert.equal(devOverrides({ isPackaged: false, env: { AGENT_HUD_PORT: ' 1 ' } }).port, 1);
  assert.equal(devOverrides({ isPackaged: false, env: { AGENT_HUD_PORT: '65535' } }).port, 65535);
});

// "Read plan" opens only Claude's own plan files: a .md inside <home>/.claude/plans.
test('planFileOk: Windows paths inside <home>\\.claude\\plans', () => {
  const home = 'C:\\Users\\u';
  assert.equal(planFileOk('C:\\Users\\u\\.claude\\plans\\shiny-plan.md', home), true);
  assert.equal(planFileOk('C:\\Users\\u\\.claude\\plans\\sub\\deep.md', home), true, 'a sub-folder is still inside');
  assert.equal(planFileOk('C:/Users/u/.claude/plans/shiny-plan.md', home), true, 'forward slashes');
  assert.equal(planFileOk('C:/Users/u/.claude/plans/shiny-plan.md', 'C:/Users/u'), true, 'forward slashes in home too');
  assert.equal(planFileOk('c:\\users\\U\\.Claude\\PLANS\\Shiny.MD', home), true, 'case-insensitive on Windows');
  assert.equal(planFileOk('C:\\Users\\u\\.claude\\plans\\..plan.md', home), true, 'a name starting with .. is no escape');
});

test('planFileOk: rejects escapes, other folders, non-.md, relative paths and odd input', () => {
  const home = 'C:\\Users\\u';
  for (const p of [
    'C:\\Users\\u\\.claude\\plans\\..\\settings.md', // .. escape
    'C:\\Users\\u\\.claude\\plans\\..\\..\\x.md',
    'C:/Users/u/.claude/plans/../../Desktop/x.md',
    'C:\\Users\\u\\.claude\\x.md', // other folder
    'C:\\Users\\u\\.claude\\plans-old\\x.md', // a sibling that shares the prefix
    'D:\\Users\\u\\.claude\\plans\\x.md', // other drive
    'C:\\Users\\other\\.claude\\plans\\x.md',
    'C:\\Users\\u\\.claude\\plans\\x.txt', // not .md
    'C:\\Users\\u\\.claude\\plans\\x.md.exe',
    'C:\\Users\\u\\.claude\\plans\\x:evil.md', // an NTFS alternate data stream
    'C:\\Users\\u\\.claude\\plans\\a.md::$DATA.md',
    'C:/Users/u/.claude/plans/a.md:s.md',
    'C:\\Users\\u\\.claude\\plans\\x.cmd',
    'C:\\Users\\u\\.claude\\plans', // the plans folder itself
    'C:\\Users\\u\\.claude\\plans\\',
    'C:\\Users\\u\\.claude\\plans\\.', // resolves to the folder itself
    '.claude\\plans\\x.md', // relative
    'plans/x.md',
    '\\Users\\u\\.claude\\plans\\x.md', // no drive
    '', null, undefined, 42, {},
  ]) assert.equal(planFileOk(p, home), false, String(p));
  assert.equal(planFileOk('C:\\Users\\u\\.claude\\plans\\x.md', ''), false, 'no home');
  assert.equal(planFileOk('C:\\Users\\u\\.claude\\plans\\x.md', null), false);
});

test('planFileOk: POSIX paths (case-sensitive)', () => {
  const home = '/home/u';
  assert.equal(planFileOk('/home/u/.claude/plans/p.md', home), true);
  assert.equal(planFileOk('/home/u/.claude/plans/p.MD', home), true, '.md matched case-insensitively');
  assert.equal(planFileOk('/home/u/.claude/plans/../p.md', home), false);
  assert.equal(planFileOk('/home/u/.claude/PLANS/p.md', home), false, 'POSIX compares case-sensitively');
  assert.equal(planFileOk('/home/u/.claude/plans', home), false);
  assert.equal(planFileOk('home/u/.claude/plans/p.md', home), false);
  assert.equal(planFileOk('C:\\Users\\u\\.claude\\plans\\p.md', home), false, 'a Windows path is not under a POSIX home');
});

test('hooksWanted: a saved boolean wins; missing migrates from what is installed now', () => {
  assert.deepEqual(hooksWanted({ claudeHooksWanted: false }, true), { wanted: false, migrate: false });
  assert.deepEqual(hooksWanted({ claudeHooksWanted: true }, false), { wanted: true, migrate: false });
  assert.deepEqual(hooksWanted({}, true), { wanted: true, migrate: true });
  assert.deepEqual(hooksWanted({ claudeHooksWanted: 'yes' }, false), { wanted: false, migrate: true });
});

test('hookSync: install on start and remove on quit only when wanted and not blocked', () => {
  assert.equal(hookSync({ phase: 'start', wanted: true, blocked: false }), 'install');
  assert.equal(hookSync({ phase: 'quit', wanted: true, blocked: false }), 'remove');
  assert.equal(hookSync({ phase: 'start', wanted: false, blocked: false }), null);
  assert.equal(hookSync({ phase: 'quit', wanted: false, blocked: false }), null);
  assert.equal(hookSync({ phase: 'start', wanted: true, blocked: true }), null);
  assert.equal(hookSync({ phase: 'other', wanted: true, blocked: false }), null);
});

test('forgetHooks: not wanted and offer again, input untouched', () => {
  const c = { port: 1, offeredHooks: true, claudeHooksWanted: true };
  assert.deepEqual(forgetHooks(c), { port: 1, offeredHooks: false, claudeHooksWanted: false });
  assert.equal(c.claudeHooksWanted, true);
});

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
  // The Stop reaches the store a moment before its reply card is queued (hook-server: onEvent, then route),
  // and a push can run in between (SPIKES.md v1.8, reply 6): an opted-in chat under the cap keeps the follow.
  const T = 5_000_000;
  const between = stackFollow(s0, [], 's1', [{ id: 's1', stage: 'turn', stageSince: T - 300, replyOptIn: true, replyCapped: false }], T);
  assert.equal(between.follow, 's1', 'its reply card is about to be queued');
  assert.equal(stackFollow(between.state, [reply], between.follow, [{ id: 's1', stage: 'needs', replyOptIn: true }], T).state.expandedId, 'r2');
  assert.equal(stackFollow(s0, [], 's1', [{ id: 's1', stage: 'turn', stageSince: T - 300, replyOptIn: true, replyCapped: true }], T).follow, null, 'capped: no card will come');
  // Final review I1: only a moment's grace. A turn that ended without a card (HUD hidden, Esc) ends the follow.
  assert.equal(stackFollow(s0, [], 's1', [{ id: 's1', stage: 'turn', stageSince: T - 2500, replyOptIn: true }], T).follow, null, 'no card came in time');
  assert.equal(stackFollow(s0, [], 's1', [{ id: 's1', stage: 'turn', replyOptIn: true }], T).follow, null, 'no stage time: no grace');
  assert.equal(stackFollow(s0, [], 's1', []).follow, null, 'the chat went');
});

test('v1.9: encodeAnswer answers a Codex reply card in Codex\'s format', () => {
  const cx = { ...reply, source: 'codex' };
  assert.deepEqual(encodeAnswer(cx, { kind: 'reply', text: 'carry on' }), stopReply('carry on', 'codex'));
  assert.deepEqual(encodeAnswer(reply, { kind: 'reply', text: 'carry on' }), stopReply('carry on'));
});

test('selectionGone: collapsing the HUD keeps the chat you opened (it comes back on expand); a gone chat or a hidden HUD close it', () => {
  const picked = userSelect({ ...STACK_INIT }, { id: 's1', rowY: 40 }, []);
  const col = { ...HUD, collapsed: true };
  assert.equal(panelShows(picked, SNAP, col).detailId, null, 'collapsed: its details are not shown');
  assert.equal(selectionGone(picked, SNAP, col), false, 'but collapsing alone does not forget it');
  assert.equal(panelShows(picked, SNAP, HUD).detailId, 's1', 'expanded again: back');
  assert.equal(selectionGone(picked, { agents: [{ id: 's2' }] }, col), true, 'the chat left the list');
  assert.equal(selectionGone(picked, SNAP, { ...HUD, visible: false }), true, 'the HUD was hidden');
  assert.equal(selectionGone(picked, SNAP, HUD), false);
  assert.equal(selectionGone({ ...STACK_INIT }, SNAP, col), false, 'nothing selected');
  assert.equal(selectionGone({ ...picked, auto: true }, { agents: [] }, HUD), false, 'a card-made selection waits for its card');
});

test('v1.10: the About box says version, copyright and GPL v3, with View license / Open on GitHub / OK', () => {
  const b = aboutBox('1.2.5');
  assert.equal(b.title, 'About Agent HUD');
  assert.equal(b.message, 'Agent HUD 1.2.5');
  assert.equal(b.detail, 'Copyright © 2026 christodoulos-bistas\nFree software under the GNU General Public License v3. It comes with no warranty.\n\nThe source code is on GitHub.');
  assert.deepEqual(b.buttons, ['View license', 'Open on GitHub', 'OK']);
  assert.equal(b.defaultId, 2); assert.equal(b.cancelId, 2);
  assert.deepEqual([0, 1, 2, -1, undefined].map(aboutAction), ['license', 'github', null, null, null]);
  assert.equal(ABOUT_URLS.repo, 'https://github.com/christodoulos-bistas/agent-hud');
  assert.equal(ABOUT_URLS.license, 'https://github.com/christodoulos-bistas/agent-hud/blob/main/LICENSE');
});

test('v1.10: the installer shows the license and the app ships it', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pkg.build.nsis.license, 'LICENSE');
  assert.ok(pkg.build.extraResources.some((r) => (typeof r === 'string' ? r === 'LICENSE' : r.from === 'LICENSE')), 'LICENSE goes to resources/');
  assert.ok(fs.existsSync(path.join(import.meta.dirname, '..', 'LICENSE')));
});

test('v1.10 final review: the shipped license is LICENSE.txt (Windows opens .txt in a text viewer); a dev run uses the repo LICENSE', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.build.extraResources.some((r) => r.from === 'LICENSE' && r.to === 'LICENSE.txt'));
  assert.deepEqual(licenseFile({ packaged: true, resourcesPath: 'C:/P/resources', appPath: 'C:/P/resources/app.asar' }),
    { file: path.join('C:/P/resources', 'LICENSE.txt'), viewer: 'default' });
  assert.deepEqual(licenseFile({ packaged: false, resourcesPath: 'x', appPath: 'C:/repo' }),
    { file: path.join('C:/repo', 'LICENSE'), viewer: 'notepad' }, 'no extension: open it in Notepad, not the "open with" picker');
});
