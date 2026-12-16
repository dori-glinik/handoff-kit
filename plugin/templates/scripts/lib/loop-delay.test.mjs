// Test for loop-delay.mjs.   node --test scripts/lib/loop-delay.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextDelay, countPending, lastStatus, parseIdle } from "./loop-delay.mjs";

const LOG = [
  "| ID | מודול | התחלה | סיום | סטטוס | ממצאים | אנוש (דק) | סיכום בשורה | קבצים |",
  "|---|---|---|---|---|---|---|---|---|",
  "| AB-01 | x | 2026-01-01 10:00 | 2026-01-01 10:05 | done | 0c/0w/0n | 5 | a | 1 |",
  "| AB-02 | x | 2026-01-01 11:00 | — | started | — | 5 | b | — |",
].join("\n");

test("ran this tick → 2 min and the idle counter resets", () => {
  assert.deepEqual(nextDelay(true, 0, 3), { delaySec: 120, idle: 0, reason: "ran" });
});

test("a pending prompt in the queue → 2 min, counter resets", () => {
  assert.deepEqual(nextDelay(false, 1, 2), { delaySec: 120, idle: 0, reason: "pending" });
});

test("empty queue backs off 10 → 20 → 40 → 60 and stays at 60", () => {
  const seen = [];
  let idle = 0;
  for (let i = 0; i < 6; i++) {
    const d = nextDelay(false, 0, idle);
    seen.push(d.delaySec / 60);
    idle = d.idle;
  }
  assert.deepEqual(seen, [10, 20, 40, 60, 60, 60]);
});

test("pending counts only queue files without a final log row", () => {
  // AB-01 done → not pending; AB-02 started (interrupted) → pending; AB-03 no row → pending
  assert.equal(countPending(["AB-01.md", "AB-02.md", "AB-03.md", ".gitkeep"], LOG), 2);
  assert.equal(countPending([], LOG), 0);
});

test("lastStatus reads the status column; missing id → empty", () => {
  assert.equal(lastStatus(LOG, "AB-01"), "done");
  assert.equal(lastStatus(LOG, "AB-02"), "started");
  assert.equal(lastStatus(LOG, "AB-09"), "");
});

test("parseIdle is lenient: missing or junk → 0", () => {
  assert.equal(parseIdle(null), 0);
  assert.equal(parseIdle("x"), 0);
  assert.equal(parseIdle("-3"), 0);
  assert.equal(parseIdle("2\n"), 2);
});
