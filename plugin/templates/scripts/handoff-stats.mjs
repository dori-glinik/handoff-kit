#!/usr/bin/env node
// Work-time statistics from `.handoff/log.md`.
//
//   node scripts/handoff-stats.mjs            # table by module + three lines for the last run in the log
//   node scripts/handoff-stats.mjs KS-07      # same, for a specific run
//
// If the project has a package.json, /handoff-init adds:  "handoff:stats": "node scripts/handoff-stats.mjs"
// The only source is log.md. Parsing and totals live in lib/log-stats.mjs (with a test).
import { readFileSync } from "node:fs";
import path from "node:path";
import { aggregate, groupByModule, parseLogRows } from "./lib/log-stats.mjs";

const LOG_PATH = path.join(process.cwd(), ".handoff", "log.md");
const pad = (s, n) => String(s).padEnd(n);

let text;
try {
  text = readFileSync(LOG_PATH, "utf8");
} catch {
  console.error(`לא נמצא ${LOG_PATH}. הרץ מתיקיית הפרויקט.`);
  process.exit(1);
}

let rows;
try {
  rows = parseLogRows(text);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
if (rows.length === 0) {
  console.error("אין עדיין שורות ריצה ביומן.");
  process.exit(1);
}

const byModule = groupByModule(rows);
console.log(`${pad("מודול", 14)}${pad("פרומפטים", 10)}${pad("מכונה", 8)}${pad("אנוש", 8)}סה"כ (דק)`);
console.log("-".repeat(50));
for (const [mod, list] of [...byModule.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  const a = aggregate(list);
  console.log(`${pad(mod, 14)}${pad(a.prompts, 10)}${pad(a.machine, 8)}${pad(a.human, 8)}${a.machine + a.human}`);
}
const total = aggregate(rows);
console.log("-".repeat(50));
console.log(`${pad('סה"כ', 14)}${pad(total.prompts, 10)}${pad(total.machine, 8)}${pad(total.human, 8)}${total.machine + total.human}`);

const open = rows.filter((r) => r.machineMin === null);
if (open.length > 0) {
  console.log(`\nללא זמן סיום (לא נספרו בזמן מכונה): ${open.map((r) => `${r.id} (${r.status})`).join(", ")}`);
}

// The three lines that step 7 of /handoff-next prints.
const wanted = process.argv[2];
const run = wanted ? rows.filter((r) => r.id === wanted).at(-1) : rows.at(-1);
if (!run) {
  console.error(`\n${wanted} לא נמצא ביומן.`);
  process.exit(1);
}
const mod = aggregate(byModule.get(run.module) ?? []);
console.log("");
console.log(`ריצה זו (${run.id}): מכונה ${run.machineMin ?? "—"} · אנוש ${run.humanMin}`);
console.log(`מודול ${run.module}: מכונה ${mod.machine} · אנוש ${mod.human}`);
console.log(`פרויקט: מכונה ${total.machine} · אנוש ${total.human}`);
