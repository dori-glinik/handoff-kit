# handoff-kit

A file-based workflow for **Claude Chat (architect) → Claude Code (implementer) → you (approver)**.

- Claude Chat discusses the task with you and, after you approve, writes a prompt to
  `.handoff/queue/<PREFIX>-NN.md` in your repo.
- Claude Code (one session, `/loop /handoff:handoff-next` — self-paced: every 2 min while there is work, backing off to 60 min when idle) picks the lowest pending ID, takes an
  atomic session lock with a heartbeat, does the work, runs a **read-only reviewer subagent** on the
  diff, and writes `.handoff/result.md` in a fixed structure.
- Claude Chat reads the result **and the actual diff**, and reports back to you.
- Every run is a row in `.handoff/log.md` (machine minutes vs. human minutes, reviewer findings).

## Install

```
claude plugin marketplace add ../handoff-kit     # path to this repo; must start with ./ or ../
claude plugin install handoff@handoff-kit
```

Then, inside Claude Code at the root of your repo: `/handoff:handoff-init`. Start a new session afterwards.

To try it for one session without installing: `claude --plugin-dir ./handoff-kit/plugin`.

## Four commands

| Command | What it does |
|---|---|
| `/handoff:handoff-init` | Sets the mechanism up in your repo (re-run it after updating the plugin) |
| `/loop /handoff:handoff-next` | **The recommended way to run it.** Self-paced: a tick every 2 min while there is work, backing off to 10 → 20 → 40 → 60 min when the queue is empty. (`/handoff:handoff-next` alone runs one tick; `/loop 2m /handoff:handoff-next` is a fixed interval.) |
| `/handoff:handoff-status` | What is happening now — lock, heartbeat, queue, last run. Read-only |
| `/handoff:handoff-stop` | End of the day: cancels the loop, releases this session's lock, prints a summary |

## Contents

- `plugin/` — the Claude Code plugin: the four skills above, the `reviewer` agent, a
  `PermissionRequest` hook (display only — writes "waiting for approval" to `.handoff/status`,
  never decides), and the templates `handoff-init` copies.
- `plugin/scripts/handoff.mjs` — **all** the bookkeeping (pick, atomic lock, heartbeat, log,
  release, loop delay, status, stats) in one dependency-free Node script. `handoff-init` copies it to
  `scripts/handoff.mjs`, so the whole mechanism needs one permission line:
  `Bash(node scripts/handoff.mjs *)`. The skills contain no `echo`/`mv`/`rm`/`date` blocks.
- `chat-skill/SKILL.md` — the skill for Claude Chat.
- `docs/` — full documentation, in Hebrew (`*.he.md`). Start with [README.he.md](README.he.md).

Requirements: Claude Code, git, Node 18+. Windows, macOS and Linux — no POSIX-specific shell calls.

License: MIT.
