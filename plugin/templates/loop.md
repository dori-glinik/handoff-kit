Run /handoff:handoff-next.
If there is no new prompt — print one line (`NONE handoff: אין פרומפט חדש ...`) and do nothing else.
If this loop is self-paced (no interval) — at the end of every tick run
`node scripts/handoff.mjs delay --wait` (add `--ran` if a prompt ran) with a Bash timeout of 600000.
`WAKE …` ⇒ go back to /handoff:handoff-next at once, in the same turn. `WAIT-TIMEOUT` ⇒ schedule the
next tick in 60 seconds. A tick that stopped (`STOP`) runs plain `delay` instead and waits the seconds
on its `DELAY` line.
