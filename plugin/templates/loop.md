Run /handoff:handoff-next.
If there is no new prompt — print one line (`NONE handoff: אין פרומפט חדש ...`) and do nothing else.
If this loop is self-paced (no interval) — at the end of every tick run `node scripts/handoff.mjs delay`
(add `--ran` if a prompt ran), and schedule the next tick in the number of seconds on its `DELAY` line.
