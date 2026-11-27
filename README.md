<p align="center">
  <img src="build/icon.png" width="84" alt="">
</p>

<h1 align="center">Agent HUD</h1>

<p align="center">
  <b>All your Claude Code and Codex chats, in one small window that stays on top.</b>
</p>

<p align="center">
  See which chat needs you and which one is done — and answer it without switching windows.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Windows-10%2F11%20x64-2c3a34?labelColor=18221f" alt="Windows 10/11 x64">
  <img src="https://img.shields.io/badge/works%20with-Claude%20Code%20%C2%B7%20Codex-2c3a34?labelColor=18221f" alt="Works with Claude Code · Codex">
  <img src="https://img.shields.io/badge/runs-100%25%20local-2c3a34?labelColor=18221f" alt="Runs 100% local">
</p>

<p align="center">
  <a href="https://github.com/christodoulos-bistas/agent-hud/releases/latest"><b>⬇ Download for Windows</b></a>
</p>

<p align="center">
  <img src="docs/images/hero.png" width="820" alt="The Agent HUD window listing five chats, next to its side panel answering a permission prompt">
</p>

<p align="center">
  Left: the side panel answering a permission prompt. Right: The Guild, the HUD's list of chats.
</p>

## Why

Run a few AI coding chats at once and they scatter across terminals, VS Code and desktop apps. One waits on
a permission you never saw; another finished ten minutes ago. Agent HUD keeps them all in one place, on top,
so nothing waits on you unnoticed.

## What you see

Every running chat is one row in *The Guild*, drawn as a small pixel-art character whose class follows what it's doing.

| Status | Meaning |
| --- | --- |
| **Working** | Busy, with a running clock |
| **Needs you** | A permission or a question is waiting — the row glows gold |
| **Your turn** | Finished — the row stays softly lit until you've looked |
| **Idle** | Nothing happening |
| **⚠ Stuck?** | The same step keeps failing, or runs far too long |

## Meet the Guild

A chat changes class as its work changes, so you can tell at a glance what each one is up to. Each class has two looks: **Claude Code** on the left, **Codex** on the right.

<table>
<tr><td align="center" width="33%"><img src="docs/images/classes/pathfinder.svg" width="60" alt="">&nbsp;<img src="docs/images/classes/pathfinder-codex.svg" width="60" alt=""><br><b>Pathfinder</b><br><sub>reads and searches the code</sub></td><td align="center" width="33%"><img src="docs/images/classes/runesmith.svg" width="60" alt="">&nbsp;<img src="docs/images/classes/runesmith-codex.svg" width="60" alt=""><br><b>Runesmith</b><br><sub>writes and edits code</sub></td><td align="center" width="33%"><img src="docs/images/classes/alchemist.svg" width="60" alt="">&nbsp;<img src="docs/images/classes/alchemist-codex.svg" width="60" alt=""><br><b>Alchemist</b><br><sub>runs tests and builds</sub></td></tr>
<tr><td align="center" width="33%"><img src="docs/images/classes/loremaster.svg" width="60" alt="">&nbsp;<img src="docs/images/classes/loremaster-codex.svg" width="60" alt=""><br><b>Loremaster</b><br><sub>writes docs or reads the web</sub></td><td align="center" width="33%"><img src="docs/images/classes/hexbreaker.svg" width="60" alt="">&nbsp;<img src="docs/images/classes/hexbreaker-codex.svg" width="60" alt=""><br><b>Hexbreaker</b><br><sub>hits errors and works through them</sub></td><td align="center" width="33%"><img src="docs/images/classes/star-reader.svg" width="60" alt="">&nbsp;<img src="docs/images/classes/star-reader-codex.svg" width="60" alt=""><br><b>Star-Reader</b><br><sub>plans the work</sub></td></tr>
<tr><td align="center" width="33%"><img src="docs/images/classes/arbiter.svg" width="60" alt="">&nbsp;<img src="docs/images/classes/arbiter-codex.svg" width="60" alt=""><br><b>Arbiter</b><br><sub>reviews code</sub></td><td align="center" width="33%"><img src="docs/images/classes/illuminator.svg" width="60" alt="">&nbsp;<img src="docs/images/classes/illuminator-codex.svg" width="60" alt=""><br><b>Illuminator</b><br><sub>works on design and UI</sub></td><td align="center" width="33%"><img src="docs/images/classes/herald.svg" width="60" alt="">&nbsp;<img src="docs/images/classes/herald-codex.svg" width="60" alt=""><br><b>Herald</b><br><sub>commits, pushes and opens pull requests</sub></td></tr>
<tr><td align="center" width="33%"><img src="docs/images/classes/summoner.svg" width="60" alt="">&nbsp;<img src="docs/images/classes/summoner-codex.svg" width="60" alt=""><br><b>Summoner</b><br><sub>runs two or more helpers at once</sub></td><td align="center" width="33%"><img src="docs/images/classes/vaultkeeper.svg" width="60" alt="">&nbsp;<img src="docs/images/classes/vaultkeeper-codex.svg" width="60" alt=""><br><b>Vaultkeeper</b><br><sub>works with databases and migrations</sub></td><td align="center" width="33%"><img src="docs/images/classes/cartographer.svg" width="60" alt="">&nbsp;<img src="docs/images/classes/cartographer-codex.svg" width="60" alt=""><br><b>Cartographer</b><br><sub>works with maps and geodata</sub></td></tr>
</table>

## What you can do

- **Answer from the side panel** — allow or deny a permission, pick an answer, or reply to a finished chat.
- **Wait for my reply** — tick it on a row; when that chat finishes, it waits for what you type in the panel, then carries on.
- **Ask on the side** — ask a Claude Code chat something (like `/btw`) without interrupting it.
- **Step by step** — click a chat to see what it's doing now, its recent steps, its helpers and how its last turn went.
- **Sounds** — short cues when a chat needs you or finishes. Mute them, or use your own.
- **Stays out of the way** — never takes the keyboard focus; quiet chats tuck under one line; the HUD collapses to a column of faces.

## Install

Agent HUD runs on **Windows 10/11 (64-bit)**. You need Claude Code, Codex, or both.

1. Download the installer from the [latest release](https://github.com/christodoulos-bistas/agent-hud/releases/latest)
   and run it. It isn't code-signed yet, so if Windows says *"Windows protected your PC"*, click
   **More info → Run anyway**.
2. On first start, click **Yes, add the hooks** to connect it to Claude Code (and to Codex, if you have it).
3. That's it. Chats you already have open appear the next time they do something.

To build the installer yourself:

```bash
npm install
npm run build:win   # writes dist/Agent HUD Setup <version>.exe
```

## How it works

Agent HUD adds small [hooks](https://code.claude.com/docs/en/hooks) to Claude Code and Codex. Each chat
reports what it's doing to a tiny server inside the HUD.

- **Local only.** The server listens on `127.0.0.1`, and every request must carry a secret only your machine
  knows. Nothing leaves your computer.
- **Tidy.** Its Claude Code hooks exist only while the HUD runs — removed when you quit, put back when you
  start it. Its Codex hooks stay, but keep quiet while it's closed. Either way, a closed HUD never shows hook
  errors in your chats.
- **Never in the way.** If the HUD isn't running or can't answer, your chats behave exactly as they would
  without it.

## Uninstall

**Windows Settings → Apps → Agent HUD → Uninstall.** This also removes its hooks from your Claude Code and
Codex settings.

## Development

```bash
npm test      # the test suite (Node's built-in runner)
npm run dev   # a dev build that never touches your real Claude Code settings
```

Designs live in `docs/superpowers/specs/`, plans in `docs/superpowers/plans/`, and the experiments behind
them in `spikes/SPIKES.md`.

## License

Copyright © 2026 christodoulos-bistas. Agent HUD is free software under the [GNU GPL v3](LICENSE): you may use,
share and change it, and any version you share must stay open source under the same license.
