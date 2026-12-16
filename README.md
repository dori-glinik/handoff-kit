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

## Contents

- `plugin/` — the Claude Code plugin: `handoff-next`, `handoff-status`, `handoff-init` skills, the
  `reviewer` agent, a `PermissionRequest` hook (display only — writes "waiting for approval" to
  `.handoff/status`, never decides), and the templates `handoff-init` copies.
- `chat-skill/SKILL.md` — the skill for Claude Chat.
- `docs/` — full documentation, in Hebrew (`*.he.md`). Start with [README.he.md](README.he.md).

Requirements: Claude Code, git, Node 18+, a POSIX shell for the Bash tool (Git Bash on Windows).
On macOS the `stat -c` / `date -d` calls in the skills need GNU coreutils, or the BSD equivalents
noted in `handoff-next`.

License: MIT.
