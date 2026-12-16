// node --test plugin/scripts/handoff.test.mjs
// Every test works in its own temporary folder; nothing touches a real project.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ABANDONED_SEC, closeRow, compareIds, countPending, delay, lastStatus, nextDelay, parseHeader,
  pick, release, statLines, takeLock,
} from "./handoff.mjs";

const HEAD = "| ID | מודול | התחלה | סיום | סטטוס | ממצאים | אנוש (דק) | סיכום בשורה | קבצים |\n|---|---|---|---|---|---|---|---|---|\n";

function repo({ log = "", queue = {}, prompt = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), "handoff-test-"));
  mkdirSync(join(root, ".handoff", "queue"), { recursive: true });
  mkdirSync(join(root, ".handoff", "done"), { recursive: true });
  writeFileSync(join(root, ".handoff", "log.md"), HEAD + log);
  for (const [name, text] of Object.entries(queue)) writeFileSync(join(root, ".handoff", "queue", name), text);
  if (prompt !== null) writeFileSync(join(root, ".handoff", "prompt.md"), prompt);
  return root;
}
const row = (id, status) => `| ${id} | m | 2026-01-10 10:00 | 2026-01-10 10:30 | ${status} | 0c/0w/0n | 5 | s | 1 |\n`;
const P = (id) => `# ${id} · כותרת\nמודול: setup · תכנון: 7\n\nגוף`;

// ---------- pick ----------

test("pick: natural id order — AB-9 before AB-10, AB-10 before AB-10b", () => {
  const root = repo({ queue: { "AB-10b.md": P("AB-10b"), "AB-10.md": P("AB-10"), "AB-9.md": P("AB-9") } });
  assert.deepEqual(pick(root), { kind: "pick", file: ".handoff/queue/AB-9.md", id: "AB-9", state: "new" });
  assert.deepEqual(["AB-10b", "AB-100", "AB-10", "AB-9"].sort(compareIds), ["AB-9", "AB-10", "AB-10b", "AB-100"]);
});

test("pick: a final row (done/partial/blocked) is never picked again; started is resumed", () => {
  const root = repo({
    log: row("AB-01", "done") + row("AB-02", "partial") + row("AB-03", "blocked") + row("AB-04", "started"),
    queue: { "AB-01.md": P("AB-01"), "AB-02.md": P("AB-02"), "AB-03.md": P("AB-03"), "AB-04.md": P("AB-04") },
  });
  assert.deepEqual(pick(root), { kind: "pick", file: ".handoff/queue/AB-04.md", id: "AB-04", state: "started" });
});

test("pick: empty queue ⇒ none, with the last skipped id", () => {
  const root = repo({ log: row("AB-01", "done"), queue: { "AB-01.md": P("AB-01") } });
  assert.deepEqual(pick(root), { kind: "none", last: "AB-01 כבר done" });
  assert.deepEqual(pick(repo()), { kind: "none", last: "" });
});

test("pick: legacy prompt.md first; a prompt with no id in its first line is an error, not a guess", () => {
  assert.equal(pick(repo({ prompt: P("AB-05"), queue: { "AB-01.md": P("AB-01") } })).id, "AB-05");
  assert.deepEqual(pick(repo({ queue: { "AB-01.md": "# בלי מזהה\n" } })), { kind: "error", file: ".handoff/queue/AB-01.md" });
});

// ---------- lock ----------

test("lock: free ⇒ ok; same session ⇒ resumed; live other session ⇒ held", () => {
  const root = repo();
  assert.equal(takeLock(root, "AB-01", ".handoff/queue/AB-01.md", "me").result, "ok");
  const lock = JSON.parse(readFileSync(join(root, ".handoff", "lock"), "utf8"));
  assert.equal(lock.session, "me");
  assert.equal(lock.file, ".handoff/queue/AB-01.md");
  assert.equal(takeLock(root, "AB-01", ".handoff/queue/AB-01.md", "me").result, "resumed");
  assert.equal(takeLock(root, "AB-02", ".handoff/queue/AB-02.md", "other").result, "held by other");
  assert.equal(JSON.parse(readFileSync(join(root, ".handoff", "lock"), "utf8")).session, "me", "the lock was not taken");
});

test("lock: 30 min without heartbeat ⇒ abandoned→taken; a fresh status keeps an old lock alive", () => {
  const root = repo();
  takeLock(root, "AB-01", "f", "dead");
  const old = Date.now() / 1000 - ABANDONED_SEC - 60;
  utimesSync(join(root, ".handoff", "lock"), old, old);
  writeFileSync(join(root, ".handoff", "status"), "beat\n"); // fresh heartbeat
  assert.equal(takeLock(root, "AB-02", "g", "me").result, "held by other");
  utimesSync(join(root, ".handoff", "status"), old, old);
  assert.equal(takeLock(root, "AB-02", "g", "me").result, "abandoned→taken");
  assert.equal(JSON.parse(readFileSync(join(root, ".handoff", "lock"), "utf8")).session, "me");
});

test("lock: an empty or half-written lock is abandoned at once", () => {
  const root = repo();
  writeFileSync(join(root, ".handoff", "lock"), '{"sess');
  assert.equal(takeLock(root, "AB-01", "f", "me").result, "abandoned→taken");
});

// ---------- release ----------

test("release: queue file → done/<id>.md, lock deleted; legacy prompt.md stays", () => {
  const root = repo({ log: row("AB-01", "done"), queue: { "AB-01.md": P("AB-01") } });
  takeLock(root, "AB-01", ".handoff/queue/AB-01.md", "me");
  const r = release(root);
  assert.equal(r.moved, ".handoff/done/AB-01.md");
  assert.ok(existsSync(join(root, ".handoff", "done", "AB-01.md")));
  assert.ok(!existsSync(join(root, ".handoff", "queue", "AB-01.md")));
  assert.ok(!existsSync(join(root, ".handoff", "lock")));
  assert.match(readFileSync(join(root, ".handoff", "status"), "utf8"), /^AB-01 · הסתיים \(done\)/);

  const legacy = repo({ prompt: P("AB-02"), log: row("AB-02", "done") });
  takeLock(legacy, "AB-02", ".handoff/prompt.md", "me");
  assert.equal(release(legacy).moved, null);
  assert.ok(existsSync(join(legacy, ".handoff", "prompt.md")));
});

// ---------- delay ----------

test("delay: busy 2 min; empty queue backs off 10/20/40/60 and stays at 60; reset", () => {
  assert.deepEqual(nextDelay(true, 0, 3), { delaySec: 120, idle: 0, reason: "ran" });
  assert.deepEqual(nextDelay(false, 1, 3), { delaySec: 120, idle: 0, reason: "pending" });
  const root = repo();
  assert.deepEqual([1, 2, 3, 4, 5].map(() => delay(root)), [
    "DELAY 600 idle idle=1", "DELAY 1200 idle idle=2", "DELAY 2400 idle idle=3", "DELAY 3600 idle idle=4", "DELAY 3600 idle idle=4",
  ]);
  assert.equal(delay(root, { dry: true }), "DELAY 3600 idle idle=4");
  assert.equal(readFileSync(join(root, ".handoff", "idle"), "utf8").trim(), "4", "--dry does not write");
  assert.equal(delay(root, { reset: true }), "DELAY reset idle=0");
  assert.ok(!existsSync(join(root, ".handoff", "idle")));
  assert.equal(delay(root, { ran: true }), "DELAY 120 ran idle=0");
});

test("delay: pending counts the legacy prompt.md and goes by the header id, not the file name", () => {
  assert.equal(countPending(repo({ prompt: P("AB-07") })), 1);
  assert.equal(countPending(repo({ queue: { "whatever.md": P("AB-08") }, log: row("AB-08", "done") })), 0);
  assert.equal(delay(repo({ queue: { "AB-09.md": P("AB-09") } })), "DELAY 120 pending idle=0");
});

// ---------- header / close / stats ----------

test("header: module and planning; missing line ⇒ כללי / 0 and flagged", () => {
  assert.deepEqual(parseHeader(P("AB-01")), { title: "כותרת", module: "setup", planning: 7, headerOk: true });
  assert.deepEqual(parseHeader("# AB-02 · a | b\n"), { title: "a / b", module: "כללי", planning: 0, headerOk: false });
});

test("close: rewrites the same row (no new row), strips '|', and the stats lines follow", () => {
  const log = HEAD + "| AB-01 | setup | 2026-01-10 10:00 | — | started | — | 12 | t | — |\n";
  const out = closeRow(log, "AB-01", { status: "partial", findings: "0c/1w/2n", summary: "a | b", files: "3", end: "2026-01-10 10:25" });
  assert.equal(out.split("\n").filter((l) => l.startsWith("| AB-01")).length, 1);
  assert.equal(lastStatus(out, "AB-01"), "partial");
  assert.match(out, /\| AB-01 \| setup \| 2026-01-10 10:00 \| 2026-01-10 10:25 \| partial \| 0c\/1w\/2n \| 12 \| a \/ b \| 3 \|/);
  assert.deepEqual(statLines(out, "AB-01"), ["ריצה זו (AB-01): מכונה 25 · אנוש 12", "מודול setup: מכונה 25 · אנוש 12", "פרויקט: מכונה 25 · אנוש 12"]);
  assert.throws(() => closeRow(HEAD, "AB-99", { status: "done", end: "x" }), /אין שורה/);
});
