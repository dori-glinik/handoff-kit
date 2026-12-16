Run /handoff:handoff-next.
If there is no new prompt — print one line (`handoff: אין פרומפט חדש ...`) and do nothing else.
If this loop is self-paced (no interval) — at the end of the tick run `node scripts/handoff-delay.mjs`
(add `--ran` if a prompt ran), and schedule the next tick in the number of seconds on its `DELAY` line.
