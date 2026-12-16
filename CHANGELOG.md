# Changelog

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
