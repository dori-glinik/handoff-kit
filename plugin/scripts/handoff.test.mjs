// node --test plugin/scripts/handoff.test.mjs
// Every test works in its own temporary folder; nothing touches a real project.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  ABANDONED_SEC, changedFiles, closeRow, compareIds, countPending, delay, lastActivitySec, lastStatus, nextDelay,
  main, parseHeader, parseLogRows, pick, release, statLines, stop, takeLock, waitForPrompt, writeBaseline,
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

// A log whose last run ended `minAgo` minutes before `nowSec` (local time, like the log itself).
function quietRepo(minAgo, nowSec = Math.floor(Date.now() / 1000)) {
  const end = new Date((nowSec - minAgo * 60) * 1000);
  const p2 = (n) => String(n).padStart(2, "0");
  const st = `${end.getFullYear()}-${p2(end.getMonth() + 1)}-${p2(end.getDate())} ${p2(end.getHours())}:${p2(end.getMinutes())}`;
  return repo({ log: `| AB-01 | m | ${st} | ${st} | done | 0c/0w/0n | 5 | s | 1 |\n` });
}

test("delay: busy ⇒ 2 min; quiet ladder by time since the last run: 10→2, 30→5, 60→10, beyond→30 (no 60)", () => {
  assert.deepEqual(nextDelay(true, 0, 99999), { delaySec: 120, reason: "ran" });
  assert.deepEqual(nextDelay(false, 1, 99999), { delaySec: 120, reason: "pending" });
  assert.deepEqual([0, 600, 601, 1800, 1801, 3600, 3601, 86400].map((q) => nextDelay(false, 0, q).delaySec), [120, 120, 300, 300, 600, 600, 1800, 1800]);
  const now = Math.floor(Date.now() / 1000);
  assert.equal(delay(quietRepo(5, now), { nowSec: now }), "DELAY 120 idle quiet=5");
  assert.equal(delay(quietRepo(20, now), { nowSec: now }), "DELAY 300 idle quiet=20");
  assert.equal(delay(quietRepo(45, now), { nowSec: now }), "DELAY 600 idle quiet=45");
  assert.equal(delay(quietRepo(200, now), { nowSec: now }), "DELAY 1800 idle quiet=200");
  // The same tick repeated does not climb: the wait depends on time, not on how many ticks ran.
  const r = quietRepo(20, now);
  assert.deepEqual([1, 2, 3].map(() => delay(r, { nowSec: now })), Array(3).fill("DELAY 300 idle quiet=20"));
});

test("delay: --ran and --reset (stop) count as activity; no history starts counting from now; --dry writes nothing", () => {
  const now = Math.floor(Date.now() / 1000);
  const r = quietRepo(200, now);
  assert.equal(delay(r, { ran: true }), "DELAY 120 ran quiet=0");
  assert.equal(delay(r), "DELAY 120 idle quiet=0", "after --ran the quiet time starts again");
  const r2 = quietRepo(200, now);
  assert.equal(delay(r2, { reset: true }), "DELAY reset quiet=0");
  assert.ok(existsSync(join(r2, ".handoff", "activity")));
  assert.equal(delay(r2), "DELAY 120 idle quiet=0");
  const empty = repo();
  assert.equal(delay(empty, { dry: true }), "DELAY 120 idle quiet=0");
  assert.ok(!existsSync(join(empty, ".handoff", "activity")), "--dry does not write");
  assert.equal(lastActivitySec(empty), 0);
  delay(empty);
  assert.ok(lastActivitySec(empty) > 0, "no history ⇒ the first tick starts the clock");
});

test("delay: an hour quiet ⇒ status 'לולאה ישנה' (asleep, not stopped); never written over a lock", () => {
  const now = Math.floor(Date.now() / 1000);
  const r = quietRepo(70, now);
  delay(r, { nowSec: now });
  const line = readFileSync(join(r, ".handoff", "status"), "utf8");
  assert.match(line, /^לולאה ישנה · \d\d:\d\d\n$/);
  delay(r, { nowSec: now + 600 });
  assert.equal(readFileSync(join(r, ".handoff", "status"), "utf8"), line, "the line keeps the time it fell asleep");
  const fresh = quietRepo(30, now);
  delay(fresh, { nowSec: now });
  assert.ok(!existsSync(join(fresh, ".handoff", "status")), "under an hour: nothing written");
  const locked = quietRepo(70, now);
  takeLock(locked, "AB-02", "g", "dead");
  writeFileSync(join(locked, ".handoff", "status"), "AB-02 · צעד 4/8 · x\n");
  delay(locked, { nowSec: now });
  assert.match(readFileSync(join(locked, ".handoff", "status"), "utf8"), /^AB-02/, "status is the lock's heartbeat — not touched");
});

test("delay --wait: a pending prompt ⇒ WAKE at once, with no wait", () => {
  const r = repo({ queue: { "AB-09.md": P("AB-09") } });
  const t0 = Date.now();
  assert.equal(waitForPrompt(r, { maxSec: 30 }), "WAKE pending=1");
  assert.ok(Date.now() - t0 < 1000);
});

test("delay --wait: nothing comes ⇒ WAIT-TIMEOUT after --max; status says waiting, and pick clears it", () => {
  const r = repo();
  const t0 = Date.now();
  assert.equal(main(["delay", "--wait", "--max=2", "--poll=1"], r), 0);
  const took = Date.now() - t0;
  assert.ok(took >= 1900 && took < 5000, `waited ${took} ms`);
  assert.match(readFileSync(join(r, ".handoff", "status"), "utf8"), /^ממתין לפרומפט · מ-\d\d:\d\d\n$/);
  writeFileSync(join(r, ".handoff", "queue", "AB-03.md"), P("AB-03"));
  main(["pick"], r);
  assert.ok(!existsSync(join(r, ".handoff", "status")), "pick removed the waiting line");
});

test("delay --wait: a file written to the queue while waiting ⇒ WAKE within one poll", async () => {
  const r = repo();
  const script = fileURLToPath(new URL("./handoff.mjs", import.meta.url));
  const t0 = Date.now();
  const child = spawn(process.execPath, [script, "delay", "--wait", "--max=20", "--poll=1"], { cwd: r, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  setTimeout(() => writeFileSync(join(r, ".handoff", "queue", "AB-04.md"), P("AB-04")), 1500);
  const code = await new Promise((res) => child.on("close", res));
  const took = Date.now() - t0;
  assert.equal(code, 0);
  assert.equal(out.trim(), "WAKE pending=1");
  assert.ok(took < 5000, `woke after ${took} ms`);
});

test("delay --wait: a file with no id written while waiting does NOT wake it (no ERROR spin)", async () => {
  const r = repo();
  const script = fileURLToPath(new URL("./handoff.mjs", import.meta.url));
  const child = spawn(process.execPath, [script, "delay", "--wait", "--max=4", "--poll=1"], { cwd: r, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  setTimeout(() => writeFileSync(join(r, ".handoff", "queue", "broken.md"), "# בלי מזהה\n"), 1500);
  const code = await new Promise((res) => child.on("close", res));
  assert.equal(code, 0);
  assert.equal(out.trim(), "WAIT-TIMEOUT");
  assert.equal(pick(r).kind, "error", "pick still reports the broken file");
});

test("delay --wait: an hour quiet ⇒ 'לולאה ישנה' is written from inside --wait too", () => {
  const r = quietRepo(120);
  assert.equal(main(["delay", "--wait", "--max=1", "--poll=1"], r), 0);
  assert.match(readFileSync(join(r, ".handoff", "status"), "utf8"), /^לולאה ישנה · \d\d:\d\d\n$/);
});

test("delay --wait: junk --max is a usage error, not a wait", () => {
  assert.equal(main(["delay", "--wait", "--max=abc"], repo()), 2);
});

test("delay: pending counts the legacy prompt.md and goes by the header id, not the file name", () => {
  assert.equal(countPending(repo({ prompt: P("AB-07") })), 1);
  assert.equal(countPending(repo({ queue: { "whatever.md": P("AB-08") }, log: row("AB-08", "done") })), 0);
  assert.equal(delay(repo({ queue: { "AB-09.md": P("AB-09") } })), "DELAY 120 pending quiet=0");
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

// ---------- log rows: errors are loud, never a silent total ----------

const R = (id, mod, start, end, human) => `| ${id} | ${mod} | ${start} | ${end} | done | 0c/0w/0n | ${human} | s | 1 |`;

test("log rows: wrong column count ⇒ a clear error naming the row", () => {
  const short = "| AB-09 | 2026-01-10 12:27 | 2026-01-10 12:41 | done | summary | 5 |";
  assert.throws(() => parseLogRows(HEAD + short), /6 עמודות במקום 9: AB-09/);
});

test("log rows: a non-integer 'human' column ⇒ error, not 0", () => {
  for (const bad of ["—", "", "abc", "12.5"]) {
    assert.throws(() => parseLogRows(HEAD + R("AB-05", "m", "2026-01-10 12:00", "2026-01-10 12:10", bad)), /AB-05 עמודת 'אנוש \(דק\)' אינה מספר שלם/, `value: '${bad}'`);
  }
});

test("log rows: crossing midnight counts; an open row adds no machine time", () => {
  const rows = parseLogRows(HEAD + [R("AB-03", "api", "2026-01-10 23:50", "2026-01-11 00:20", 15), R("AB-04", "api", "2026-01-11 09:00", "—", 5)].join("\n"));
  assert.equal(rows[0].machineMin, 30);
  assert.equal(rows[1].machineMin, null);
});

test("log rows: header, separator and free text are not counted", () => {
  assert.deepEqual(parseLogRows(`# יומן\n\nטקסט חופשי | עם קו\n${HEAD}`), []);
  assert.equal(parseLogRows(HEAD + R("AB-01", "m", "2026-01-10 10:00", "2026-01-10 10:05", 5)).length, 1);
});

// ---------- changed: the run's files vs background ----------

test("changed: an untracked folder that existed before the run is background, not the run's change", () => {
  const root = repo();
  execFileSync("git", ["init", "-q"], { cwd: root });
  mkdirSync(join(root, "old-dir"));
  writeFileSync(join(root, "old-dir", "a.txt"), "a");
  writeFileSync(join(root, "old-dir", "b.txt"), "b");
  const past = Date.now() / 1000 - 3600;
  for (const n of ["a.txt", "b.txt"]) utimesSync(join(root, "old-dir", n), past, past);
  writeBaseline(root);
  const base = readFileSync(join(root, ".handoff", "baseline.txt"), "utf8");
  assert.match(base, /\?\? old-dir\/a\.txt/, "the baseline lists every untracked file, not just the folder");
  writeFileSync(join(root, "new.txt"), "n");
  const c = changedFiles(root);
  const paths = c.files.map((f) => f.path);
  assert.ok(paths.includes("new.txt"), "the new file is the run's");
  assert.ok(!paths.includes("old-dir/a.txt") && !paths.includes("old-dir/b.txt"), `old untracked files are not the run's: ${paths}`);
  assert.ok(c.background.includes("old-dir/a.txt"));
});

test("changed: a background file the run touched (mtime after STARTED) counts as the run's", () => {
  const root = repo();
  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFileSync(join(root, "bg.txt"), "1");
  const past = Date.now() / 1000 - 3600;
  utimesSync(join(root, "bg.txt"), past, past);
  writeBaseline(root);
  const future = Date.now() / 1000 + 5;
  utimesSync(join(root, "bg.txt"), future, future);
  const hit = changedFiles(root).files.find((f) => f.path === "bg.txt");
  assert.equal(hit?.why, "שונה אחרי STARTED");
});

// ---------- lock: two sessions take an abandoned lock at the same moment ----------

const SCRIPT = pathToFileURL(fileURLToPath(new URL("./handoff.mjs", import.meta.url))).href;
function racer(root, me) {
  const code = `import(${JSON.stringify(SCRIPT)}).then((m) => console.log(m.takeLock(${JSON.stringify(root)}, "AB-02", "g", ${JSON.stringify(me)}).result))`;
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ["-e", code], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (codeNum) => resolve({ me, out: out.trim(), err: err.trim(), code: codeNum }));
  });
}

test("lock: two sessions taking the same abandoned lock together — exactly one wins, no crash", async () => {
  for (let round = 0; round < 15; round++) {
    const root = repo();
    takeLock(root, "AB-01", "f", "dead");
    const old = Date.now() / 1000 - ABANDONED_SEC - 60;
    utimesSync(join(root, ".handoff", "lock"), old, old);
    const rs = await Promise.all([racer(root, "s1"), racer(root, "s2")]);
    for (const r of rs) assert.equal(r.code, 0, `round ${round}: ${r.me} crashed: ${r.err}`);
    const won = rs.filter((r) => r.out === "abandoned→taken" || r.out === "ok");
    assert.equal(won.length, 1, `round ${round}: ${JSON.stringify(rs.map((r) => [r.me, r.out]))}`);
    assert.equal(rs.find((r) => r !== won[0]).out, "held by other");
    assert.equal(JSON.parse(readFileSync(join(root, ".handoff", "lock"), "utf8")).session, won[0].me, "the lock is the winner's");
  }
});

test("lock: the abandoned lock is moved aside (lock.stale-*); stale files over an hour old are deleted", () => {
  const root = repo();
  const ancient = join(root, ".handoff", "lock.stale-x-1");
  writeFileSync(ancient, "{}");
  const twoHours = Date.now() / 1000 - 7200;
  utimesSync(ancient, twoHours, twoHours);
  takeLock(root, "AB-01", "f", "dead");
  const old = Date.now() / 1000 - ABANDONED_SEC - 60;
  utimesSync(join(root, ".handoff", "lock"), old, old);
  assert.equal(takeLock(root, "AB-02", "g", "me").result, "abandoned→taken");
  const stale = readdirSync(join(root, ".handoff")).filter((n) => n.startsWith("lock.stale-"));
  assert.deepEqual(stale.length, 1, `only the new one stays: ${stale}`);
  assert.match(stale[0], /^lock\.stale-me-\d+$/);
  assert.equal(JSON.parse(readFileSync(join(root, ".handoff", stale[0]), "utf8")).session, "dead");
});

test("lock: the other session finishes its takeover between our read and our move ⇒ we give its lock back", () => {
  // Deterministic version of the race: session s1 runs its whole takeover INSIDE s2's window
  // (after s2 judged the lock abandoned, before s2 moves it aside).
  const root = repo();
  takeLock(root, "AB-01", "f", "dead");
  const old = Date.now() / 1000 - ABANDONED_SEC - 60;
  utimesSync(join(root, ".handoff", "lock"), old, old);
  let s1 = null;
  const s2 = takeLock(root, "AB-02", "g", "s2", undefined, {
    beforeTakeover: () => { s1 = takeLock(root, "AB-02", "g", "s1"); },
  });
  assert.equal(s1.result, "abandoned→taken");
  assert.equal(s2.result, "held by other");
  assert.equal(JSON.parse(readFileSync(join(root, ".handoff", "lock"), "utf8")).session, "s1", "s1 keeps the lock it won");
});

test("stop: status says the loop stopped (for Claude Chat); the next lock overwrites it", () => {
  const root = repo({ queue: { "AB-01.md": P("AB-01") } });
  const out = stop(root, { CLAUDE_CODE_SESSION_ID: "me" });
  assert.match(readFileSync(join(root, ".handoff", "status"), "utf8"), /^לולאה נעצרה · \d\d:\d\d\n$/);
  assert.ok(out.includes("סטטוס: לולאה נעצרה"));
  assert.equal(main(["lock", "AB-01", ".handoff/queue/AB-01.md"], root, { CLAUDE_CODE_SESSION_ID: "me" }), 0); // the run starts
  assert.match(readFileSync(join(root, ".handoff", "status"), "utf8"), /^AB-01 · צעד 3\/8 · started/);
});

test("stop: releases MY lock and still marks the loop stopped", () => {
  const root = repo();
  takeLock(root, "AB-01", "f", "me");
  const out = stop(root, { CLAUDE_CODE_SESSION_ID: "me" });
  assert.ok(out.includes("מנעול: שוחרר (AB-01)"));
  assert.equal(existsSync(join(root, ".handoff", "lock")), false);
  assert.match(readFileSync(join(root, ".handoff", "status"), "utf8"), /^לולאה נעצרה/);
});

// ---------- init: commit on first setup only ----------

test("init: the first setup commits; a re-run does not — the user's own CLAUDE.md edit stays pending", () => {
  const root = mkdtempSync(join(tmpdir(), "handoff-init-"));
  const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.name", "Test User");
  git("config", "user.email", "test@example.com");
  writeFileSync(join(root, "CLAUDE.md"), "# P\n- Money is never a float.\n");
  git("add", "CLAUDE.md");
  git("commit", "-q", "-m", "init");
  const initJs = fileURLToPath(new URL("../skills/handoff-init/init.mjs", import.meta.url));
  const run = () => execFileSync(process.execPath, [initJs, "--prefix", "TT", "--module", "m", "--push", "no", "--env", "no"], { cwd: root, encoding: "utf8" });

  const first = run();
  assert.match(first, /קומיט: [0-9a-f]+ handoff: הקמה \(TT\)/);
  assert.equal(git("log", "--oneline").trim().split("\n").length, 2);

  writeFileSync(join(root, "CLAUDE.md"), readFileSync(join(root, "CLAUDE.md"), "utf8") + "\nmy own edit\n");
  const second = run();
  assert.doesNotMatch(second, /קומיט:/);
  assert.match(second, /עודכן\. הקבצים ששונו: .*CLAUDE\.md.*\.\r?\nלקמט כשנוח:\r?\n  git add -f .* && git commit\r?\n/, "the command is on a line of its own, no period after it");
  assert.match(second, /שים לב: הרשימה כוללת גם שינויים שלך שקדמו להרצה — בדוק git diff לפני הקומיט\./);
  assert.equal(git("log", "--oneline").trim().split("\n").length, 2, "no new commit on a re-run");
  assert.match(git("status", "--porcelain"), /^ M CLAUDE\.md$/m);
});
