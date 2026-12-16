# Changelog

## v1.4.1

- `delay --wait` ignores queue files with no id in their first line (half-written or broken): they
  never wake it. A tick that ends in `ERROR` (like `STOP`) runs plain `delay`, not `--wait` — no spin.
- Tests: no WAKE on a file with no id written during the wait; "לולאה ישנה" written from inside `--wait`.
- The skill's STOP line now matches the wait section; the diagram in `01-how-it-works` no longer says "every 2 minutes".

## v1.4.0

- **`delay --wait`** — the loop waits for a prompt inside the process: it checks every 15 s
  (`countPending`, or a new file in the queue) and prints `WAKE pending=<n>` the moment there is
  one, or `WAIT-TIMEOUT` after `--max` seconds (default 540 = 9 min, under the 10-min ceiling of a
  Bash call). Already pending ⇒ no wait. While it waits, `status` says `ממתין לפרומפט · מ-HH:MM`;
  `pick` removes the line when it picks a prompt. The skill: `WAKE` ⇒ back to step 1 in the same
  turn; `WAIT-TIMEOUT` ⇒ next tick in 60 s; a tick that stopped (`STOP`) uses plain `delay`.
- **Fallback ladder by time, not by tick count** (`delay` without `--wait`): since the last activity
  (the newest end time in the log, `--ran`, `--reset`/`stop`, kept in `.handoff/activity`):
  up to 10 min ⇒ 2, up to 30 ⇒ 5, up to 60 ⇒ 10, beyond ⇒ 30 min. No 60. `IDLE_DELAYS_SEC`,
  `parseIdle` and the `.handoff/idle` counter are gone (`--reset` deletes an old one). Output:
  `DELAY <sec> <reason> quiet=<min>`.
- **"לולאה ישנה"** — an hour without activity, `delay` (both modes) writes `לולאה ישנה · HH:MM` to
  `status`. The loop is alive, not stopped. `delay` never writes `status` while a lock exists: status
  is the lock's heartbeat.
- Chat side: the first check after writing a prompt goes by the module's average machine time in the
  log (at least 3 min; a module with no history ⇒ 5), then every 3 min until the row is final; the
  user's "done" always wins; no blocking wait. A `status` that says "ישנה" ⇒ write, and tell the user
  to type `/handoff-next` once if nothing starts within a minute.
- `settings.local.json` proposal: `env.BASH_MAX_TIMEOUT_MS = 600000`. Install doc: one sentence on it.
- `handoff-init` re-run message: the commit command is on a line of its own (no period after it).
- The two-session lock race test ran 20 times in a row (15 rounds each) with no failure; unchanged.

## v1.3.3

- `handoff-init` commits only on the **first** setup (no `.handoff/log.md` before the run); a re-run
  never commits — it lists the changed files and the command to commit them when convenient.
- Commit identity: `docs/02-install.he.md` explains that the name on a commit is `git config
  user.name/user.email`, not the pushing account (per-repo config for a second account); a FAQ entry in `README.he.md`.
- The re-run message of `handoff-init` warns that the list includes your own earlier edits — check
  `git diff` before committing.

## v1.3.2

Lessons from the first real install.

- **"Where to type what"** table at the top of both READMEs and `docs/03-daily.he.md`: `/` commands
  go to Claude Code only; to Claude Chat you talk in words.
- **A stop is visible to Claude Chat.** `/handoff:handoff-stop` (`handoff.mjs stop`) writes
  `לולאה נעצרה · HH:MM` to `.handoff/status`; the next run that takes the lock overwrites it. The chat
  skill reads `status` before writing to the queue and asks when the loop is stopped; new section 11,
  **manual mode** — no queue, no checks, the prompt as one block to paste, back to the loop only when
  the user says so. `docs/06-chat-side.he.md` explains both.
- **`handoff-init` finishes the job.** It commits the setup files itself (by name, `-f` for ignored
  ones, never `settings.local.json`; `--commit no` to skip), fills `.claude/review-rules.md` with a
  **draft** from the project's `CLAUDE.md` instead of leaving it empty, and ends with **three** steps:
  permissions (with a merge sentence when a `settings.local.json` exists) · a new session ·
  `/loop /handoff:handoff-next`. `docs/02-install.he.md` is shorter accordingly.
- **Two Claude accounts on one machine:** a short section in `docs/02-install.he.md` — the desktop
  app is one account at a time, and Claude Chat reaches folders only through it.

## v1.3.1

Fixes from the review of v1.3.0.

- **Taking an abandoned lock is now safe when two sessions do it at once.** The old lock is moved
  aside with one atomic `rename` (`.handoff/lock.stale-<session>-<time>`) instead of delete + create;
  the session whose rename fails backs off with `held by other`. If the other session already finished
  its takeover inside that window, the text that was moved is not the abandoned lock — it is put back
  and this session backs off. `lock.stale-*` files older than an hour are deleted quietly.
- **Baseline lists every untracked file** (`git status --porcelain --untracked-files=all`, like
  `changed`). Before, an untracked folder that existed before the run was one line in the baseline and
  one line per file in `changed`, so all its files were reported as the run's.
- **Tests restored and added** (22): log-row errors (column count, non-integer human minutes),
  crossing midnight, non-row lines, `parseIdle`; `changed` against a real `git init` folder; the
  abandoned-lock race (deterministic, and with two real processes).
- **Deny `Edit(/scripts/handoff.mjs)`.** The script may run without asking, so Claude's file tools may
  not change it. Per the permissions docs an `Edit` rule covers Write/NotebookEdit too, and a
  `Write(path)` rule matches nothing — so there is no `Write(...)` line. docs/04: "safe as long as
  `scripts/handoff.mjs` is not in the diff" (a deny does not stop a process that writes the file itself).
- `handoff-next`: `git commit -m "…"` only — no heredoc, which may not match `Bash(git commit *)`.
- **`handoff-init` on an existing install refreshes `.claude/loop.md`** and the kit's npm entries
  (`handoff:stats`, and `handoff:delay` if present) to point at `handoff.mjs`. What it overwrites is
  kept as `<file>.bak`.
- `lock` accepts only a whole id (`AB-07`), not any text that contains one.
- CHANGELOG/docs: the allow list is 14 lines (13 with `push=no`), not 12.


## v1.3.0

**Why:** in v1.2.x the skills ran shell blocks (`echo`, `printf`, `mv`, `rm`, `date`, `stat`, `sed`…).
Under the proposed allow list those blocks were not covered, so a fresh install stopped on permission
prompts — and in a loop, with nobody there to approve, the run stalled.

- **One script for all the bookkeeping: `plugin/scripts/handoff.mjs`.** Subcommands `pick`, `lock`
  (atomic `openSync(..., 'wx')`; `ok` / `resumed` / `abandoned→taken` / `held by other`; also writes
  the `started` log row and the baseline), `beat`, `changed` (the run's files, for the reviewer),
  `close` (closes the run's log row in place and prints the 3 stats lines), `release`, `delay`
  (`--ran`, `--dry`, `--reset`), `status`, `stop`, `stats`. No dependencies; Windows, macOS, Linux —
  no `stat -c` / `date -d` differences any more. Unit tests: `plugin/scripts/handoff.test.mjs`.
- `handoff-init` copies it to `scripts/handoff.mjs` and **refreshes it on every re-run** (it belongs
  to the kit). Old kit scripts (`handoff-stats.mjs`, `handoff-delay.mjs`, `scripts/lib/`) are listed,
  not deleted. `npm run handoff:stats` → `node scripts/handoff.mjs stats`.
- **All four skills call only that script, git and npm.** The reviewer agent uses `Read`/`Grep`/`Glob`,
  read-only git and `handoff.mjs changed` — no `cat`/`stat`/`ls`.
- **Allow list: 14 lines** (13 with `push=no`) instead of 31, one rule for the whole mechanism:
  `Bash(node scripts/handoff.mjs *)` (exact path — `node *handoff.mjs *` would also match
  `node -e "<code>" handoff.mjs x`). `npm run *` / `npx --no-install *` are marked "convenient, not
  safe" in docs/04.
- **Deny:** `Read(.env*)`, `Read(**/.env*)`, `Bash(cat .env*)`.
- Pending count for the loop delay now includes legacy `prompt.md` and goes by the id in the
  prompt's header, not the file name. The delay also runs on a tick that stopped (`STOP`, `blocked`).
- README: the four commands, and `/loop /handoff:handoff-next` as the recommended way to run it.

## v1.2.2

- **`/handoff:handoff-stop`.** Stops this session's loop (fixed-interval via CronList/CronDelete, self-paced
  via ScheduleWakeup `stop: true`), releases the lock only if this session holds it, and prints an
  end-of-day summary. A run in progress finishes first.
- **Self-paced loop, recommended:** `/loop /handoff:handoff-next` with no interval. At the end of each
  tick `node scripts/handoff-delay.mjs` picks the wait: a prompt ran or one is pending ⇒ 2 min; empty
  queue ⇒ 10, 20, 40, then 60 min. Counter in `.handoff/idle`. Pure logic in `scripts/lib/loop-delay.mjs`,
  with a test. `/loop 2m` still works.
- `handoff-init` copies the delay script and adds `handoff:delay` to package.json.

## v1.2.1 — first public release

The mechanism as it has been used in a real project, made generic.

- **Queue.** Prompts in `.handoff/queue/<PREFIX>-NN.md`; the lowest ID without a final log row is
  picked (`sort -V`: `AB-45 < AB-45b < AB-46 < AB-100`); on finish it moves to `.handoff/done/`.
  `.handoff/prompt.md` is still read, for compatibility.
- **Session lock.** `.handoff/lock` is created atomically (`set -C`), read back, and only then is the
  `started` row written — two sessions can no longer both start the same prompt. Lock age is measured
  from the later of `lock` and `status`; 30 minutes without a heartbeat, or a lock with no session,
  is abandoned and may be taken.
- **Heartbeat.** `.handoff/status` — one line, rewritten at every step.
- **Waiting-for-approval hook.** A `PermissionRequest` hook writes "waiting for approval" to
  `status`, only for the session that holds the lock. Display only — it never decides.
- **Release order.** When the prompt asks for a commit: close the log row → commit → push → only
  then release the lock, so the next prompt never starts on an unpushed tree.
- **Reviewer.** Read-only subagent; generic checks built in, project rules read from
  `.claude/review-rules.md`. Its findings are never fixed in the same run.
- **`/handoff:handoff-status`.** Read-only snapshot: lock, heartbeat, queue, last run, working tree.
- **`/handoff:handoff-init`.** Sets everything up in a repo; writes the allow list as a proposal only.
- **Stats.** `node scripts/handoff-stats.mjs [ID]` — machine vs. human minutes, per module. Plain
  Node, no dependencies. Fails loudly on a malformed log row.
