# handoff-kit

A file-based workflow for **Claude Chat (architect) → Claude Code (implementer) → you (approver)**.

- Claude Chat discusses the task with you and, after you approve, writes a prompt to
  `.handoff/queue/<PREFIX>-NN.md` in your repo.
- Claude Code (one session, `/loop /handoff:handoff-next` — self-paced: it wakes within 15 seconds of a new prompt and waits quietly in between) picks the lowest pending ID, takes an
  atomic session lock with a heartbeat, does the work, runs a **read-only reviewer subagent** on the
  diff, and writes `.handoff/result.md` in a fixed structure.
- Claude Chat reads the result **and the actual diff**, and reports back to you.
- Every run is a row in `.handoff/log.md` (machine minutes vs. human minutes, reviewer findings).

## Where to type what

**Commands that start with `/` go to Claude Code only. To Claude Chat you talk in words.**

| In Claude Code (terminal or the Code tab) | In Claude Chat |
|---|---|
| `/handoff:handoff-init` — set up a project (once per project) | "write it to the queue" — after you saw the prompt |
| `/loop /handoff:handoff-next` — start the loop | "what's the run status?" |
| `/handoff:handoff-status` — what is happening now | "approve" / "yes" — to a prompt or a question it asked |
| `/handoff:handoff-stop` — end of the day | "manual mode" — no queue: it gives you a prompt to paste |
| `/reload-plugins` — after updating the plugin | |

## Install — once per machine

```
claude plugin marketplace add dori-glinik/handoff-kit
claude plugin install handoff@handoff-kit
```

The first command fetches the kit from GitHub into Claude Code's own plugin cache
(`~/.claude/plugins`), not into your project; the second installs it. No clone, no folder to keep.
The install is user scope (the default): the plugin is available in **every project on this machine**.

## Set up — once per project

Inside Claude Code, at the root of each repo: `/handoff:handoff-init`, then start a new session.
That is what creates `.handoff/`, the settings and the project's own ID prefix.
Three projects = one install + three `init` runs, with three different prefixes.

## Update

```
claude plugin update handoff@handoff-kit
```

Then `/reload-plugins` (or a new session), and re-run `/handoff:handoff-init` in each project — it
refreshes `scripts/handoff.mjs` to match the new skills. Auto-update is **off** by default for a
third-party marketplace like this one, so updates happen only when you run this.

**Developing the kit itself:** add the marketplace from a local clone instead
(`claude plugin marketplace add ../handoff-kit` — the path must start with `./` or `../`); plugins
then load in place from that folder. For one session without installing:
`claude --plugin-dir ../handoff-kit/plugin`.

## Four commands

| Command | What it does |
|---|---|
| `/handoff:handoff-init` | Sets the mechanism up in your repo (re-run it after updating the plugin) |
| `/loop /handoff:handoff-next` | **The recommended way to run it.** Self-paced: each tick ends in `delay --wait`, which checks the queue every 15 s and returns as soon as a prompt is written (at most 9 min per wait). (`/handoff:handoff-next` alone runs one tick; `/loop 2m /handoff:handoff-next` is a fixed interval.) |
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
