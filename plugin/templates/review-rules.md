# Review rules — what is never allowed in THIS project

> The `reviewer` agent reads this file at the end of every handoff run, and checks the change
> against it. It is the project-specific half of the review; the generic half (scope, missing
> items, tests) is built into the agent.
>
> **Fill it in.** An empty file means the reviewer checks only the generic things.
> Write rules you would be upset to see broken — not style preferences.

## Critical — breaking one of these is a `critical` finding

<!-- Examples (delete and replace with your own):
- Money is never stored as a floating-point number. Use integer cents or a decimal type.
- An existing database migration is never edited — only new ones are added.
- API keys and secrets never reach the browser.
- User-facing error messages are in <language>, and never show a stack trace.
-->

## Warning — worth stopping for

<!-- Examples:
- New logic without a test.
- A change to a file the prompt did not mention.
-->

## Context the reviewer may read

<!-- Point to the documents that explain the project, so the reviewer can check a decision
     against them. Example:
- docs/architecture.md — how the parts fit together.
- docs/decisions.md — why things are the way they are.
-->
