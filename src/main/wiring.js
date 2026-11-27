// The parts of the Electron shell that don't need Electron: answer encoding, docking maths,
// the snapshot throttle, the interactive-session check and the config file.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { approvalState } from './codex-hooks.js';
import { permissionAllow, permissionDeny, choiceAnswer, stopReply, withRecord } from './answers.js';
import { recordText } from './records.js';

export const DEFAULT_PORT = 47821;

// "Always allow" forwards only the addRules entries of permission_suggestions (spec 6.2, R22).
const addRulesOf = (suggestions) => (Array.isArray(suggestions) ? suggestions.filter((s) => s?.type === 'addRules') : []);

// Renderer answer object -> hook response for that queue item, or null when it doesn't fit.
// With `record`, a valid answer also carries a one-line chat record (systemMessage).
// A plan is never answered (notice-and-read): no kind 'plan' case, so it encodes to null.
export function encodeAnswer(item, response, { record = false } = {}) {
  const encoded = encodeDecision(item, response);
  return record && encoded ? withRecord(encoded, recordText(item, response)) : encoded;
}

function encodeDecision(item, response) {
  if (!item || !response || typeof response !== 'object') return null;
  const p = item.payload || {};
  switch (item.kind) {
    case 'permission':
      if (response.kind === 'allow') {
        const rules = response.always ? addRulesOf(p.permission_suggestions) : [];
        return rules.length ? permissionAllow(rules) : permissionAllow();
      }
      if (response.kind === 'deny') return permissionDeny();
      return null;
    case 'choice': {
      const picks = response.picks;
      if (response.kind !== 'choice' || !picks || typeof picks !== 'object' || Array.isArray(picks)) return null;
      return choiceAnswer(p.tool_input || {}, picks, item.source); // each app its own shape (Spike 16)
    }
    case 'reply': {
      const text = typeof response.text === 'string' ? response.text.trim() : '';
      return response.kind === 'reply' && text ? stopReply(text, item.source) : null; // each app its own shape (v1.9)
    }
    default: return null;
  }
}

// Bottom-right of the work area, `margin` px in; height capped at `maxFrac` of the work area.
export function dockBounds(workArea, width, height, { margin = 16, maxFrac = 0.6 } = {}) {
  const cap = Math.floor(workArea.height * maxFrac);
  const h = Math.max(1, Math.min(cap, Math.ceil(Number(height) || 0)));
  return {
    x: Math.round(workArea.x + workArea.width - width - margin),
    y: Math.round(workArea.y + workArea.height - h - margin),
    width, height: h,
  };
}

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
const isAnchor = (a) => !!a && (a.h === 'left' || a.h === 'right') && (a.v === 'top' || a.v === 'bottom')
  && Number.isFinite(a.x) && Number.isFinite(a.y);

// Where the user dragged the HUD to. The edges nearest the window's centre stay put when the HUD
// grows, shrinks or collapses: bottom half -> bottom edge (it grows upward), right half -> right edge.
export function anchorFrom(bounds, workArea) {
  const right = bounds.x + bounds.width / 2 > workArea.x + workArea.width / 2;
  const bottom = bounds.y + bounds.height / 2 > workArea.y + workArea.height / 2;
  return {
    h: right ? 'right' : 'left', v: bottom ? 'bottom' : 'top',
    x: Math.round(right ? bounds.x + bounds.width : bounds.x),
    y: Math.round(bottom ? bounds.y + bounds.height : bounds.y),
  };
}

// Light snapping on drop: within `threshold` px of an edge (or past it) the HUD lines up `margin` px in
// from that edge, the same gap as the default corner; near two edges it lands in that corner.
// Anywhere else the drop position is kept as is.
export function snapBounds(bounds, workArea, { threshold = 24, margin = 16 } = {}) {
  let { x, y } = bounds;
  const { width, height } = bounds;
  const right = workArea.x + workArea.width, bottom = workArea.y + workArea.height;
  if (x - workArea.x <= threshold) x = workArea.x + margin;
  else if (right - (x + width) <= threshold) x = right - width - margin;
  if (y - workArea.y <= threshold) y = workArea.y + margin;
  else if (bottom - (y + height) <= threshold) y = bottom - height - margin;
  return { x, y, width, height };
}

// A point just inside the anchored corner, for finding the display the HUD belongs to (a right or
// bottom edge sits on the first pixel of a neighbouring monitor).
export function anchorPoint(a) {
  return { x: Math.round(a.h === 'right' ? a.x - 1 : a.x), y: Math.round(a.v === 'bottom' ? a.y - 1 : a.y) };
}

// The HUD's bounds: docked bottom-right by default, or held at the user's anchor; always fully inside
// the work area, height capped at `maxFrac` of it.
export function placeBounds(workArea, width, height, anchor, { margin = 16, maxFrac = 0.6 } = {}) {
  if (!isAnchor(anchor)) return dockBounds(workArea, width, height, { margin, maxFrac });
  const cap = Math.floor(workArea.height * maxFrac);
  const h = Math.max(1, Math.min(cap, Math.ceil(Number(height) || 0)));
  const x = clamp(anchor.h === 'right' ? anchor.x - width : anchor.x, workArea.x, workArea.x + workArea.width - width);
  const y = clamp(anchor.v === 'bottom' ? anchor.y - h : anchor.y, workArea.y, workArea.y + workArea.height - h);
  return { x: Math.round(x), y: Math.round(y), width, height: h };
}
export { isAnchor };

// The detail panel beside the HUD: on its left, or on its right when the HUD's centre is in the left
// half of the work area; the other side if that one doesn't fit; if neither fits, the side with more
// room, clamped inside the work area (overlapping the HUD only then). Height capped at `maxFrac` of
// the work area. Vertically the clicked row (`rowY`, px from the HUD's top) sits 40 px down the panel
// where it can, and `arrowY` (px from the panel's top, 16 px clear of each end) points at it.
export function panelBounds(hud, workArea, { width = 340, height, rowY, gap = 8, maxFrac = 0.6 } = {}) {
  const wa = workArea;
  const cap = Math.floor(wa.height * maxFrac);
  const h = Math.max(1, Math.min(cap, Math.ceil(Number(height) || 0)));
  const room = { left: hud.x - wa.x, right: wa.x + wa.width - (hud.x + hud.width) };
  const fits = (s) => room[s] >= width + gap;
  const preferred = hud.x + hud.width / 2 < wa.x + wa.width / 2 ? 'right' : 'left';
  const other = preferred === 'left' ? 'right' : 'left';
  const side = fits(preferred) ? preferred : fits(other) ? other : room.left >= room.right ? 'left' : 'right';
  const x = clamp(side === 'left' ? hud.x - gap - width : hud.x + hud.width + gap, wa.x, wa.x + wa.width - width);
  const row = hud.y + (rowY != null && Number.isFinite(Number(rowY)) ? Number(rowY) : 40); // no row yet: level with the HUD's top
  const y = Math.round(clamp(row - 40, wa.y, wa.y + wa.height - h));
  return { x: Math.round(x), y, width, height: h, side, arrowY: Math.round(clamp(row - y, 16, h - 16)) };
}

// Which agent the panel shows: the selected one, only while the HUD is visible and the agent is still
// in the snapshot; otherwise none (the panel closes). A collapsed HUD shows details only for the agent
// whose card is expanded in the stack (`hasCard`): they open beside the collapsed column.
// A tucked chat (v1.3) counts only while the tucked list is open (`tuckOpen`): its row is on screen then.
export function panelTarget(selectedId, snapshot, { collapsed, visible, hasCard, tuckOpen } = {}) {
  if (selectedId == null || !visible || (collapsed && !hasCard)) return null;
  const agents = Array.isArray(snapshot?.agents) ? snapshot.agents : [];
  const tucked = tuckOpen && Array.isArray(snapshot?.tucked) ? snapshot.tucked : [];
  return [...agents, ...tucked].some((a) => a && String(a.id) === String(selectedId)) ? selectedId : null;
}

// The side panel's selection, as a pure state machine over the store's CardSummary[].
// state = { selected: {id,rowY}|null, auto, before, expandedId, hidden, seen }
// - `selected` is the agent whose details the panel shows. Expanding a card selects its agent by itself
//   (auto) and remembers what the user had (`before`); the card going away puts `before` back.
// - `expandedId` is the card shown in full; the rest of the cards stay compact bubbles in the stack.
// - `hidden` is the user's "hide the stack": it ends when a card the user has not seen arrives (`seen`
//   holds the ids that were waiting when they hid it), when no card is left, or when they pick a waiting agent.
// rowY is unknown (null) for a newly opened agent until the HUD reports where its row is.
export const STACK_INIT = Object.freeze({ selected: null, auto: false, before: null, expandedId: null, hidden: false, seen: Object.freeze([]) });

const ids = (cards) => (Array.isArray(cards) ? cards : []).map((c) => String(c.id));

// Close the expanded card: an auto selection goes back to what the user had.
function collapse(state) {
  if (state.auto) return { ...state, expandedId: null, selected: state.before, auto: false, before: null };
  return { ...state, expandedId: null };
}

// Run on every push of the cards.
export function stackUpdate(state, cards) {
  let s = { ...STACK_INIT, ...state, seen: [...(state?.seen ?? [])] };
  const have = ids(cards);
  if (s.expandedId != null && !have.includes(String(s.expandedId))) s = collapse(s);
  if (s.hidden && (have.length === 0 || have.some((id) => !s.seen.includes(id)))) s = { ...s, hidden: false, seen: [] };
  return s;
}

export function stackExpand(state, cardId, cards) {
  const card = (Array.isArray(cards) ? cards : []).find((c) => String(c.id) === String(cardId));
  if (!card) return state;
  if (state.expandedId != null && String(state.expandedId) === String(card.id)) return collapse(state);
  const id = String(card.sessionId);
  const rowY = state.selected && String(state.selected.id) === id ? state.selected.rowY ?? null : null;
  return { ...state, expandedId: String(card.id), selected: { id, rowY }, auto: true, before: state.auto ? state.before : state.selected };
}

// v1.8: after a reply sent from the open reply card, main follows that chat (`follow` = its session id):
// its next reply card opens by itself, so a back-and-forth needs no click per turn. Only a reply card,
// never over another open card; following ends when the card comes, or when the chat stops working
// without one (the turn ended, another kind of card, the chat went). Run on every push, after stackUpdate.
export const FOLLOW_GRACE_MS = 2000;
export function stackFollow(state, cards, follow, agents, now = Date.now()) {
  if (follow == null) return { state, follow: null };
  const id = String(follow);
  const card = (Array.isArray(cards) ? cards : []).find((c) => c?.kind === 'reply' && String(c.sessionId) === id);
  if (card) return state.expandedId == null ? { state: stackExpand(state, card.id, cards), follow: null } : { state, follow: null };
  const agent = (Array.isArray(agents) ? agents : []).find((a) => String(a?.id) === id);
  const busy = agent?.stage === 'working' || agent?.stage === 'thinking';
  // The Stop reaches the store a moment before its reply card is queued, and a push can run in between
  // (live check v1.8): "Your turn" keeps the follow for a moment while a reply card can still come (opted in,
  // not capped, the turn ended within FOLLOW_GRACE_MS). A turn that ended without one (the HUD hidden, Esc
  // in the chat) ends it, so a much later card never opens by itself (final review I1).
  const fresh = Number.isFinite(agent?.stageSince) && now - agent.stageSince <= FOLLOW_GRACE_MS;
  const cardComing = agent?.stage === 'turn' && fresh && agent.replyOptIn === true && agent.replyCapped !== true;
  return { state, follow: busy || cardComing ? id : null };
}

export function stackHide(state, cards) {
  const have = ids(cards);
  return { ...STACK_INIT, seen: have, hidden: have.length > 0 };
}

export function stackShow(state) {
  return { ...state, hidden: false, seen: [] };
}

// The user picked an agent (or closed the panel: sel null). Their choice stands: not auto, nothing to
// go back to. A card of another agent can't stay expanded beside it.
export function userSelect(state, sel, cards = []) {
  const list = Array.isArray(cards) ? cards : [];
  let s = { ...state, selected: sel ?? null, auto: false, before: null };
  if (s.expandedId != null) {
    const card = list.find((c) => String(c.id) === String(s.expandedId));
    if (!card || sel == null || String(card.sessionId) !== String(sel.id)) s = { ...s, expandedId: null };
  }
  if (s.hidden && sel && list.some((c) => String(c.sessionId) === String(sel.id))) s = { ...s, hidden: false, seen: [] };
  return s;
}

export function stackVisible(state, cards) {
  return Array.isArray(cards) && cards.length > 0 && !state.hidden;
}

// What the panel shows: the bubble stack, and the details of one agent (detailId). A collapsed HUD
// shows details only for the agent that owns the expanded card (panelTarget's hasCard).
// The cards come from the snapshot (`snapshot.cards`, the store's CardSummary[]).
export function panelShows(state, snapshot, { collapsed, visible, tuckOpen } = {}) {
  if (!visible) return { stack: false, detailId: null };
  const cards = Array.isArray(snapshot?.cards) ? snapshot.cards : [];
  const sel = state.selected;
  const owner = state.expandedId == null ? null : (Array.isArray(cards) ? cards : []).find((c) => String(c.id) === String(state.expandedId))?.sessionId;
  const hasCard = !!(sel && owner != null && String(owner) === String(sel.id));
  const detailId = sel ? panelTarget(sel.id, snapshot, { collapsed, visible, hasCard, tuckOpen }) : null;
  return { stack: stackVisible(state, cards), detailId };
}

// A chat the user opened closes when it left the list or the HUD was hidden. Collapsing only hides its
// details (panelTarget shows none then, unless its card is open): expanding again brings them back.
// One an expanded card made (auto) stays until the card goes.
export function selectionGone(state, snapshot, hud = {}) {
  if (!state?.selected || state.auto) return false;
  return panelShows(state, snapshot, { ...hud, collapsed: false }).detailId == null;
}

// v1.10: the tray's "About Agent HUD" box (GPL v3: say who made it, on what terms, and where the source is).
export const ABOUT_URLS = Object.freeze({
  repo: 'https://github.com/christodoulos-bistas/agent-hud',
  license: 'https://github.com/christodoulos-bistas/agent-hud/blob/main/LICENSE',
});
const ABOUT_BUTTONS = ['View license', 'Open on GitHub', 'OK'];
export function aboutBox(version) {
  return {
    type: 'info',
    title: 'About Agent HUD',
    message: `Agent HUD ${version}`,
    detail: 'Copyright © 2026 christodoulos-bistas\nFree software under the GNU General Public License v3. It comes with no warranty.\n\nThe source code is on GitHub.',
    buttons: [...ABOUT_BUTTONS],
    defaultId: 2,
    cancelId: 2,
    noLink: true,
  };
}
// Where "View license" finds the text and how to open it. The installer ships it as resources/LICENSE.txt, which
// Windows opens in the default text viewer; a dev run only has the repo's LICENSE (no extension, so Windows would
// show its "how do you want to open this file?" picker): Notepad opens that one.
export function licenseFile({ packaged, resourcesPath, appPath }) {
  return packaged
    ? { file: path.join(resourcesPath, 'LICENSE.txt'), viewer: 'default' }
    : { file: path.join(appPath, 'LICENSE'), viewer: 'notepad' };
}
// The clicked button: View license, Open on GitHub, or nothing (OK, Esc, ✕).
export const aboutAction = (index) => (index === 0 ? 'license' : index === 1 ? 'github' : null);

// The panel's ✕ names the agent it was showing; it closes the panel only if that agent is still the
// selected one. A question can switch the panel to its own agent while the pointer is down on ✕, and
// that close must not dismiss the new question (M2).
export function closeApplies(id, selectedId) {
  return id != null && selectedId != null && String(id) === String(selectedId);
}

// At most one call per `ms`; a call inside the window schedules one trailing call, so the last
// change is always delivered. Monotonic clock by default; the wait is clamped to `ms` anyway, so a
// clock that steps backwards can never freeze the trailing call.
export function createThrottle(fn, ms, { now = () => performance.now(), setTimer = setTimeout } = {}) {
  let last = -Infinity;
  let pending = false;
  const run = () => { pending = false; last = now(); fn(); };
  return () => {
    if (pending) return;
    const wait = Math.min(ms, last + ms - now());
    if (wait <= 0) return run();
    pending = true;
    setTimer(run, wait);
  };
}

// A main-process tick that can never throw (I4): an exception would reach Electron's default error box,
// which blocks the main process, and with it every hooked session waiting on its hooks. The error is
// handed to `onError(label, err)` instead; a throwing onError is swallowed too.
export function guarded(label, fn, onError) {
  return (...args) => {
    try { return fn(...args); } catch (err) {
      try { onError(label, err); } catch { /* never throw from a guard */ }
      return undefined;
    }
  };
}

// A window (HUD or panel) made non-focusable again after the user typed into it; if it held the focus,
// it gives it back (blur activates the window underneath). A window that is not focusable (it never
// took the focus: the panel hidden after an Allow, Deny or ✕) is left alone: on Windows SetFocusable
// ends with a deactivate that can hand the foreground to the next window in z-order (I1).
// That deactivate picks the next visible window in z-order, which for an always-on-top window is
// another always-on-top one (the taskbar, the HUD), not the window the user typed from; so a window
// giving the focus back leaves the always-on-top band for the hand-back (spike 7, hands-on check 3).
export function releaseFocusOf(w) {
  if (!w || w.isDestroyed() || !w.isFocusable()) return;
  const had = w.isFocused();
  const onTop = had && w.isAlwaysOnTop();
  if (onTop) w.setAlwaysOnTop(false);
  w.setFocusable(false);
  if (had) w.blur();
  if (onTop) w.setAlwaysOnTop(true);
}

// True when the latest session list says the id is interactive. An id that isn't listed yet
// (a session newer than the last poll) re-reads the session files once; still unknown -> false.
export function createInteractiveCheck({ current, reread }) {
  const kindIn = (list, id) => (Array.isArray(list) ? list.find((s) => s && s.sessionId === id)?.kind : undefined);
  return (id) => {
    let kind = kindIn(current(), id);
    if (kind === undefined) {
      try { kind = kindIn(reread(), id); } catch { kind = undefined; }
    }
    return kind === 'interactive';
  };
}

// Which settings file install/uninstall may touch. AGENT_HUD_SETTINGS_PATH wins; without it only the
// packaged app targets ~/.claude/settings.json, and a dev build is blocked (path null).
// Dev-only isolation (R3), so a dev HUD can run beside the installed one: AGENT_HUD_USER_DATA names its
// userData dir (config, single-instance lock, Chromium data), AGENT_HUD_PORT the port it listens on
// instead of the config's (never saved). A packaged build ignores both. Malformed or empty: null.
export function devOverrides({ isPackaged, env = {} }) {
  if (isPackaged) return { userData: null, port: null };
  const dir = typeof env.AGENT_HUD_USER_DATA === 'string' ? env.AGENT_HUD_USER_DATA.trim() : '';
  const raw = typeof env.AGENT_HUD_PORT === 'string' ? env.AGENT_HUD_PORT.trim() : '';
  const n = /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
  return { userData: dir ? path.resolve(dir) : null, port: n >= 1 && n <= 65535 ? n : null };
}

export function settingsTarget({ isPackaged, envPath, home }) {
  if (envPath) return { path: envPath, blocked: false };
  if (!isPackaged) return { path: null, blocked: true };
  return { path: path.join(home, '.claude', 'settings.json'), blocked: false };
}

// Which Codex hooks file install/uninstall may touch. AGENT_HUD_CODEX_HOOKS_PATH wins (tests and manual
// use only: `npm run dev` never sets it); otherwise only the packaged app, and only when ~/.codex exists,
// targets ~/.codex/hooks.json. A dev build is blocked. `exists` is injected.
export function codexTarget({ isPackaged, envPath, home, exists }) {
  if (envPath) return { path: envPath, blocked: false };
  if (isPackaged && exists(path.join(home, '.codex'))) return { path: path.join(home, '.codex', 'hooks.json'), blocked: false };
  return { path: null, blocked: true };
}

// The one-time Codex-only first-run offer: never offered, a usable target, and our hooks not already there.
export function codexOfferDue({ cfg, target, installed }) {
  return !cfg?.offeredCodexHooks && !target?.blocked && !installed;
}

// Codex auto-trust is due: the user consented (codexAutoTrust), a usable target, and hooks still unapproved.
export function codexTrustDue({ cfg, target, missing }) {
  return cfg?.codexAutoTrust === true && !target?.blocked && missing?.length > 0;
}

// The Claude hooks follow the HUD: present while it runs, out while it is closed, unless the user removed
// them on purpose. `claudeHooksWanted` remembers that choice; a config from before this flag existed takes
// it from what is installed now (`migrate`: the caller saves it).
export function hooksWanted(cfg, installedNow) {
  const v = cfg?.claudeHooksWanted;
  return typeof v === 'boolean' ? { wanted: v, migrate: false } : { wanted: !!installedNow, migrate: true };
}

// What the HUD does to its Claude hooks on start ('install') and on quit or Windows logoff ('remove').
export function hookSync({ phase, wanted, blocked }) {
  if (blocked || !wanted) return null;
  if (phase === 'start') return 'install';
  if (phase === 'quit') return 'remove';
  return null;
}

// `--remove-hooks` (a real uninstall): not wanted, and a later reinstall asks again instead of starting disconnected.
export const forgetHooks = (cfg) => ({ ...cfg, claudeHooksWanted: false, offeredHooks: false });

// One target of `--remove-hooks`. Never throws; a blocked target touches nothing.
function removeOne({ target, uninstall, label, blockedMessage }) {
  if (!target || target.blocked || !target.path) return { ok: false, message: blockedMessage };
  let r;
  try { r = uninstall(target.path); } catch (err) { r = { ok: false, error: err?.message ?? String(err) }; }
  if (!r?.ok) return { ok: false, message: `could not remove ${label}hooks from ${target.path}: ${r?.error}` };
  return { ok: true, message: r.changed === false ? `no ${label}hooks to remove in ${target.path}` : `${label}hooks removed from ${target.path}` };
}

// `--remove-hooks` (run by the uninstaller): take the HUD's hooks out of the target settings file and,
// when `codex` ({ target, uninstall }) is given, out of the Codex hooks file too. Never throws.
// Returns { ok, message, messages } for the log: one message per target, `ok` only if every target is.
export function removeHooksCli({ target, uninstall, codex }) {
  const results = [removeOne({ target, uninstall, label: '', blockedMessage: 'dev build without AGENT_HUD_SETTINGS_PATH: hooks not changed' })];
  if (codex) results.push(removeOne({ ...codex, label: 'Codex ', blockedMessage: 'Codex hooks not changed (no Codex folder, or a dev build)' }));
  const messages = results.map((r) => r.message);
  return { ok: results.every((r) => r.ok), message: messages.join('; '), messages };
}

// config.json: { port, secret, ...flags }. Missing or broken values are repaired and written back.
export function loadConfig(file) {
  let cfg = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) cfg = parsed;
  } catch { /* missing or corrupt: start fresh */ }
  let dirty = false;
  if (!Number.isInteger(cfg.port) || cfg.port < 1 || cfg.port > 65535) { cfg.port = DEFAULT_PORT; dirty = true; }
  if (typeof cfg.secret !== 'string' || !/^[0-9a-f]{32}$/.test(cfg.secret)) { cfg.secret = crypto.randomBytes(16).toString('hex'); dirty = true; }
  const s = cfg.sounds;
  const okPath = (v) => (typeof v === 'string' && v ? v : null);
  const sounds = { muted: s?.muted === true, needs: okPath(s?.needs), finished: okPath(s?.finished) };
  if (!isDeepStrictEqual(s, sounds)) { cfg.sounds = sounds; dirty = true; }
  if (dirty) saveConfig(file, cfg);
  return cfg;
}

// Custom attention sounds: .wav, .mp3 or .ogg, at most 2 MiB.
export const SOUND_MAX_BYTES = 2 * 1024 * 1024;
const SOUND_MIME = { '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
export function soundFileOk(filePath, size) {
  const mime = SOUND_MIME[path.extname(String(filePath)).toLowerCase()];
  if (!mime) return { ok: false, reason: 'type' };
  if (!(size <= SOUND_MAX_BYTES)) return { ok: false, reason: 'size' };
  return { ok: true, mime };
}

// { bytes: Uint8Array, mime } for a usable sound file, else null. Stats before reading; never throws.
export function readSoundFile(filePath, { readFile = fs.readFileSync, stat = fs.statSync } = {}) {
  try {
    const verdict = soundFileOk(filePath, stat(filePath).size);
    if (!verdict.ok) return null;
    return { bytes: new Uint8Array(readFile(filePath)), mime: verdict.mime };
  } catch { return null; }
}

// "Read plan ↗" opens a plan file only when it is Claude's own: an absolute .md path that resolves
// inside <home>/.claude/plans (not the folder itself, no `..` escape). A path that looks like Windows
// (drive letter or a backslash) is judged with path.win32 and compared case-insensitively.
const WIN_ABS = /^(?:[a-zA-Z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+)/; // C:\ or \\server\share
export function planFileOk(p, home) {
  if (typeof p !== 'string' || typeof home !== 'string' || !p || !home || !/\.md$/i.test(p)) return false;
  const win = /^[a-zA-Z]:/.test(p) || p.includes('\\');
  const P = win ? path.win32 : path.posix;
  if (win ? !(WIN_ABS.test(p) && WIN_ABS.test(home)) : !(p.startsWith('/') && home.startsWith('/'))) return false;
  if (win && p.slice(2).includes(':')) return false; // a colon past the drive names an NTFS stream

  const fold = (s) => (win ? s.toLowerCase() : s);
  const rel = P.relative(fold(P.resolve(home, '.claude', 'plans')), fold(P.resolve(p)));
  return rel !== '' && !P.isAbsolute(rel) && rel.split(/[\\/]/)[0] !== '..';
}

export function saveConfig(file, cfg) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
}

// The Codex hooks file's state for the tray. `positions` = ourPositions(...); the config.toml read is
// reported as configText, or configCode (the fs error code) when it failed. A missing config.toml
// (ENOENT) means nothing is approved yet; any other read error says nothing about approval.
export function codexStatus({ positions, hooksPath, configText, configCode, memory = {} }) {
  if (!positions?.length) return { installed: false, missing: [], memory };
  if (configCode && configCode !== 'ENOENT') return { installed: true, missing: [], memory };
  const r = approvalState(configCode ? '' : configText, hooksPath, positions, memory);
  return { installed: true, missing: r.missing, memory: r.memory };
}

export function codexStatusLabel(st) {
  if (!st.installed) return 'Codex hooks: not installed';
  return st.missing.length ? 'Codex hooks: approve in Codex Settings → Hooks' : 'Codex hooks: installed';
}
