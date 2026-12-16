// Test for log-stats.mjs. Runs on in-memory text, not on the real .handoff/log.md.
//   node --test scripts/lib/log-stats.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate, groupByModule, parseLogRows } from "./log-stats.mjs";

const HEADER = [
  "| ID | מודול | התחלה | סיום | סטטוס | ממצאים | אנוש (דק) | סיכום בשורה | קבצים |",
  "|---|---|---|---|---|---|---|---|---|",
];
const log = (...rows) => ["# יומן", "", ...HEADER, ...rows].join("\n");

const ROW_A = "| AB-01 | setup | 2026-01-10 12:27 | 2026-01-10 12:41 | done | 0c/3w/12n | 30 | א | 5 |";
const ROW_B = "| AB-02 | setup | 2026-01-10 13:01 | 2026-01-10 13:04 | partial | 0c/2w/7n | 30 | ב | 6 |";
const ROW_C = "| AB-03 | api | 2026-01-10 23:50 | 2026-01-11 00:20 | done | 0c/0w/1n | 15 | ג | 2 |";
const ROW_OPEN = "| AB-04 | api | 2026-01-11 09:00 | — | started | — | 5 | ד | — |";

test("a valid row: machine minutes = end − start, human as written", () => {
  const [r] = parseLogRows(log(ROW_A));
  assert.equal(r.id, "AB-01");
  assert.equal(r.module, "setup");
  assert.equal(r.machineMin, 14);
  assert.equal(r.humanMin, 30);
});

test("crossing midnight counts correctly; a row with no end adds no machine time", () => {
  const rows = parseLogRows(log(ROW_C, ROW_OPEN));
  assert.equal(rows[0].machineMin, 30);
  assert.equal(rows[1].machineMin, null);
  assert.deepEqual(aggregate(rows), { prompts: 2, machine: 30, human: 20 });
});

test("a row with the wrong column count → a clear error, not a silent total", () => {
  const short = "| AB-09 | 2026-01-10 12:27 | 2026-01-10 12:41 | done | summary | 5 |";
  assert.throws(() => parseLogRows(log(ROW_A, short)), /6 עמודות במקום 9: AB-09/);
});

test("non-integer 'human' → error, not a silent 0", () => {
  for (const bad of ["—", "", "abc", "12.5"]) {
    const row = `| AB-05 | setup | 2026-01-10 12:00 | 2026-01-10 12:10 | done | 0c/0w/0n | ${bad} | ה | 1 |`;
    assert.throws(() => parseLogRows(log(row)), /AB-05 עמודת 'אנוש \(דק\)' אינה מספר שלם/, `value: '${bad}'`);
  }
});

test("group by module: totals per module and for the project", () => {
  const rows = parseLogRows(log(ROW_A, ROW_B, ROW_C, ROW_OPEN));
  const byModule = groupByModule(rows);
  assert.deepEqual([...byModule.keys()].sort(), ["api", "setup"]);
  assert.deepEqual(aggregate(byModule.get("setup")), { prompts: 2, machine: 17, human: 60 });
  assert.deepEqual(aggregate(byModule.get("api")), { prompts: 2, machine: 30, human: 20 });
  assert.deepEqual(aggregate(rows), { prompts: 4, machine: 47, human: 80 });
});

test("lines that are not run rows (header, separator, text) are not counted", () => {
  assert.deepEqual(parseLogRows(log()), []);
  assert.equal(parseLogRows(log(ROW_A)).length, 1);
});
