#!/usr/bin/env node
// handoff.mjs — all the bookkeeping of the handoff mechanism, in one script.
//
// The skills call ONLY this script (plus git and npm), so the permission list needs ONE line for
// the whole mechanism: Bash(node scripts/handoff.mjs *). No echo/printf/mv/rm/cat/sed/date in the
// skills — those are what got stuck under a narrow allow list.
//
//   node scripts/handoff.mjs pick                      next prompt: "PICK <file> <id> <new|started>" or "NONE …"
//   node scripts/handoff.mjs lock <id> <file>          take the lock (atomic); log row + baseline on success
//   node scripts/handoff.mjs beat <step> <text…>       heartbeat line in .handoff/status
//   node scripts/handoff.mjs changed                   files this run changed (for the reviewer)
//   node scripts/handoff.mjs close <status> --findings 0c/1w/2n --files N --summary "…"
//                                                      close this run's log row, print the 3 stats lines
//   node scripts/handoff.mjs release                   finished prompt → done/, delete the lock
//   node scripts/handoff.mjs delay --wait [--max=540]  wait IN the process until a prompt is pending
//                                                      ("WAKE pending=N") or --max seconds ("WAIT-TIMEOUT")
//   node scripts/handoff.mjs delay [--ran] [--dry] [--reset]
//                                                      fallback: print how long the /loop should wait
//   node scripts/handoff.mjs status                    read-only snapshot (what /handoff-status prints)
//   node scripts/handoff.mjs stop                      release MY lock, reset the delay counter, day summary
//   node scripts/handoff.mjs stats [ID]                time per module, and the 3 lines for one run
//
// Plain Node (ES modules), no dependencies. Windows, macOS and Linux. Run from the project root.
// /handoff:handoff-init copies this file to scripts/handoff.mjs and refreshes it on every re-run.
import { execFileSync } from "node:child_process";
import {
  appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync,
  renameSync, statSync, unlinkSync, writeFileSync, writeSync,
} from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

export const VERSION = "1.4.1";
export const ABANDONED_SEC = 1800; // a lock with no heartbeat for 30 min is abandoned
export const BUSY_DELAY_SEC = 120;
// Fallback ladder (delay without --wait), by the time since the last activity — not by a count of
// empty ticks, so a long planning talk in the chat does not push the loop to a 60-minute sleep.
//   up to 10 min ⇒ 2 · up to 30 ⇒ 5 · up to 60 ⇒ 10 · beyond ⇒ 30 min. No 60.
export const QUIET_LADDER = [[600, 120], [1800, 300], [3600, 600], [Infinity, 1800]];
export const ASLEEP_SEC = 3600; // an hour without activity ⇒ status "לולאה ישנה"
export const WAIT_MAX_SEC = 540; // delay --wait: 9 min, under the 10-min ceiling of one Bash call
export const WAIT_POLL_SEC = 15;
export const LOG_COLUMNS = 9; // | ID | מודול | התחלה | סיום | סטטוס | ממצאים | אנוש (דק) | סיכום בשורה | קבצים |
const FINAL = new Set(["done", "partial", "blocked"]);
const ID_RE = /[A-Z][A-Z0-9]*-[0-9]+[a-z]?/;
const STALE_KEEP_SEC = 3600; // lock.stale-* files (abandoned locks moved aside) are deleted after an hour
const ROW_RE = /^\|\s*[A-Z][A-Z0-9]*-\d+[a-z]?\s*\|/;

// ---------- small helpers ----------

const pad2 = (n) => String(n).padStart(2, "0");
/** Local time: "YYYY-MM-DD HH:MM" (or with :SS). */
export function stamp(d = new Date(), seconds = false) {
  const s = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return seconds ? `${s}:${pad2(d.getSeconds())}` : s;
}
const clock = (d = new Date()) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
const H = (root, ...p) => join(root, ".handoff", ...p);
const readOr = (p, def = null) => (existsSync(p) ? readFileSync(p, "utf8") : def);
const mtimeSec = (p) => (existsSync(p) ? Math.floor(statSync(p).mtimeMs / 1000) : 0);
const posix = (p) => p.split(sep).join("/");

function git(root, args) {
  try {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

/**
 * This session's id. Claude Code passes CLAUDE_CODE_SESSION_ID to the shell (undocumented); the
 * fallback .handoff/session-id is shared by every session in this folder — it prevents an empty id,
 * it does not tell two sessions apart. `create=false` for read-only commands.
 */
export function sessionId(root, env = process.env, create = true) {
  if (env.CLAUDE_CODE_SESSION_ID) return env.CLAUDE_CODE_SESSION_ID;
  if (env.CLAUDE_PID) return `pid-${env.CLAUDE_PID}`;
  const f = H(root, "session-id");
  const have = (readOr(f, "") ?? "").trim();
  if (have || !create) return have;
  const id = `gen-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  mkdirSync(H(root), { recursive: true });
  writeFileSync(f, `${id}\n`);
  return id;
}

// ---------- log ----------

/** Split a log row into its cells (without the outer pipes). */
const cellsOf = (line) => line.split("|").slice(1, -1).map((c) => c.trim());

/** The last status of an id in the log ("" if it has no row). */
export function lastStatus(logText, id) {
  let st = "";
  for (const line of (logText ?? "").split(/\r?\n/)) {
    if (!ROW_RE.test(line)) continue;
    const c = cellsOf(line);
    if (c[0] === id) st = c[4] ?? "";
  }
  return st;
}

/** The id in a prompt file's first line ("" if none). */
export function idOfPrompt(text) {
  const first = (text ?? "").split(/\r?\n/, 1)[0];
  return first.match(ID_RE)?.[0] ?? "";
}

/** Title, module and planning minutes from a prompt header. Missing ⇒ "כללי" / 0 (the skill reports it). */
export function parseHeader(text) {
  const [first = "", second = ""] = (text ?? "").split(/\r?\n/);
  const title = first.replace(/^#+\s*/, "").replace(ID_RE, "").replace(/^\s*[·:\-–—]\s*/, "").trim();
  const mod = second.match(/מודול:\s*([^·|]+)/)?.[1]?.trim();
  const plan = second.match(/תכנון:\s*(\d+)/)?.[1];
  return {
    title: title.replaceAll("|", "/"),
    module: mod || "כללי",
    planning: plan ? Number.parseInt(plan, 10) : 0,
    headerOk: Boolean(mod && plan),
  };
}

/** Natural order: KS-45 < KS-45b < KS-46 < KS-100. */
export function compareIds(a, b) {
  const pa = /^(.*?)-(\d+)([a-z]?)$/.exec(a) ?? [a, a, "0", ""];
  const pb = /^(.*?)-(\d+)([a-z]?)$/.exec(b) ?? [b, b, "0", ""];
  return pa[1].localeCompare(pb[1]) || Number(pa[2]) - Number(pb[2]) || pa[3].localeCompare(pb[3]);
}

// ---------- pick ----------

/**
 * The next prompt to run: .handoff/prompt.md (legacy) first, then the queue in id order. A prompt
 * whose id already has a final row in the log (done/partial/blocked) is skipped — never run twice.
 * @returns {{kind:"pick",file:string,id:string,state:"new"|"started"}|{kind:"none",last:string}|{kind:"error",file:string}}
 */
export function pick(root) {
  const log = readOr(H(root, "log.md"), "");
  const qdir = H(root, "queue");
  const queue = existsSync(qdir)
    ? readdirSync(qdir).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)).sort(compareIds).map((n) => `.handoff/queue/${n}.md`)
    : [];
  let last = "";
  for (const file of [".handoff/prompt.md", ...queue]) {
    const text = readOr(join(root, file));
    if (text === null) continue;
    const id = idOfPrompt(text);
    if (!id) return { kind: "error", file };
    const st = lastStatus(log, id);
    if (FINAL.has(st)) {
      last = `${id} כבר ${st}`;
      continue;
    }
    return { kind: "pick", file, id, state: st === "started" ? "started" : "new" };
  }
  return { kind: "none", last };
}

// ---------- lock ----------

export function readLock(root) {
  const t = readOr(H(root, "lock"));
  if (t === null) return null;
  try {
    return JSON.parse(t);
  } catch {
    return {}; // empty or half-written ⇒ abandoned
  }
}

/** Seconds since the last heartbeat: the later of mtime(lock) and mtime(status). */
export function lockAge(root, nowSec = Math.floor(Date.now() / 1000)) {
  return nowSec - Math.max(mtimeSec(H(root, "lock")), mtimeSec(H(root, "status")));
}

function createLockFile(root, obj, text = null) {
  // 'wx' = create, fail if it exists. Atomic on every OS: of two sessions arriving together, one wins.
  const fd = openSync(H(root, "lock"), "wx");
  try {
    writeSync(fd, text ?? `${JSON.stringify(obj)}\n`);
  } finally {
    closeSync(fd);
  }
}

/**
 * Take the lock for `id`. Results:
 *   ok                — it was free, now it is mine
 *   resumed           — it was already mine (an interrupted run of this session)
 *   abandoned→taken   — it belonged to a dead run (30+ min without a heartbeat, or empty) — taken
 *   held by other     — a live run of another session holds it; do nothing
 */
export function takeLock(root, id, file, me, nowSec = Math.floor(Date.now() / 1000), hooks = {}) {
  mkdirSync(H(root), { recursive: true });
  const raw = readOr(H(root, "lock"));
  const cur = readLock(root);
  let how = "ok";
  if (cur !== null) {
    if (cur.session && cur.session === me) return { result: "resumed", lock: cur };
    if (cur.session && lockAge(root, nowSec) < ABANDONED_SEC) return { result: "held by other", lock: cur };
    // Move the abandoned lock aside with ONE atomic rename. Of two sessions doing this together,
    // exactly one rename succeeds; the other gets ENOENT and backs off. Deleting and re-creating
    // (unlink + create) would let the second one delete the lock the first had just created.
    //   The rename moves whatever is there NOW. If another session already finished its takeover
    //   between our read and our rename, we moved ITS fresh lock: we compare the text we judged
    //   abandoned with the text we moved, and if they differ we put its lock back and back off.
    hooks.beforeTakeover?.(); // tests only: lets a test run the other session inside this window
    const aside = H(root, `lock.stale-${String(me).replace(/[^A-Za-z0-9_-]/g, "_")}-${nowSec}`);
    try {
      renameSync(H(root, "lock"), aside);
    } catch {
      return { result: "held by other", lock: readLock(root) ?? cur }; // someone else took it first
    }
    const moved = readOr(aside);
    if (moved !== raw) {
      try {
        createLockFile(root, null, moved); // give the other session its lock back
        unlinkSync(aside);
      } catch {
        /* a third session created a lock meanwhile; ours stays aside and is cleaned up after an hour */
      }
      return { result: "held by other", lock: readLock(root) ?? {} };
    }
    how = "abandoned→taken";
  }
  cleanStale(root, nowSec);
  const lock = { session: me, id, file, started: stamp(new Date(nowSec * 1000), true) };
  try {
    createLockFile(root, lock);
  } catch {
    return { result: "held by other", lock: readLock(root) ?? {} }; // someone else won the race
  }
  const back = readLock(root);
  if (!back || back.session !== me) return { result: "held by other", lock: back ?? {} };
  return { result: how, lock };
}

/** Delete lock.stale-* files older than an hour. Quiet: a failure here never stops a run. */
function cleanStale(root, nowSec) {
  let names = [];
  try {
    names = readdirSync(H(root)).filter((n) => n.startsWith("lock.stale-"));
  } catch {
    return;
  }
  for (const n of names) {
    try {
      if (nowSec - mtimeSec(H(root, n)) > STALE_KEEP_SEC) unlinkSync(H(root, n));
    } catch {
      /* another session may have deleted it */
    }
  }
}

export function writeStatus(root, line) {
  mkdirSync(H(root), { recursive: true });
  writeFileSync(H(root, "status"), `${line}\n`);
}

function appendLogRow(root, row) {
  const p = H(root, "log.md");
  const text = readOr(p, "");
  appendFileSync(p, (text && !text.endsWith("\n") ? "\n" : "") + row + "\n");
}

export function writeBaseline(root) {
  const head = (git(root, ["rev-parse", "HEAD"]) ?? "none").trim();
  // --untracked-files=all, exactly like changedFiles: otherwise an untracked folder is one line
  // here ("?? dir/") and one line per file there, and every file in it looks new.
  const st = git(root, ["status", "--porcelain", "--untracked-files=all"]) ?? "";
  writeFileSync(
    H(root, "baseline.txt"),
    `HEAD=${head}\nSTARTED=${stamp(new Date(), true)}\n--- git status --porcelain לפני הריצה ---\n${st}`,
  );
}

// ---------- changed (for the reviewer) ----------

function parseBaseline(text) {
  const started = /^STARTED=(.+)$/m.exec(text ?? "")?.[1]?.trim() ?? "";
  const after = (text ?? "").split(/\r?\n---[^\n]*---\r?\n/)[1] ?? "";
  const paths = new Set(after.split(/\r?\n/).filter(Boolean).map((l) => l.slice(3).trim()));
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(started);
  const startedMs = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0;
  return { started, startedMs, paths };
}

/** Files of this run: now in `git status` and not in the baseline, or modified after STARTED. */
export function changedFiles(root) {
  const base = parseBaseline(readOr(H(root, "baseline.txt"), ""));
  const now = (git(root, ["status", "--porcelain", "--untracked-files=all"]) ?? "").split(/\r?\n/).filter(Boolean);
  const out = [];
  for (const line of now) {
    const code = line.slice(0, 2);
    const path = line.slice(3).trim().replace(/^"|"$/g, "");
    const abs = join(root, path.includes(" -> ") ? path.split(" -> ")[1] : path);
    const newSinceBaseline = !base.paths.has(path);
    const touched = existsSync(abs) && base.startedMs > 0 && statSync(abs).mtimeMs >= base.startedMs;
    if (newSinceBaseline || touched) out.push({ code, path, why: newSinceBaseline ? "חדש מאז ה-baseline" : "שונה אחרי STARTED" });
  }
  return { started: base.started, files: out, background: [...base.paths].filter((p) => !out.some((o) => o.path === p)) };
}

// ---------- close / stats ----------

function parseStampMin(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(s).trim());
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : null;
}

/** The run rows of the log. Throws (never skips silently) on a malformed row. */
export function parseLogRows(text) {
  const rows = [];
  for (const line of (text ?? "").split(/\r?\n/)) {
    if (!ROW_RE.test(line)) continue;
    const c = cellsOf(line);
    if (c.length !== LOG_COLUMNS) {
      throw new Error(`שורה ביומן עם ${c.length} עמודות במקום ${LOG_COLUMNS}: ${c[0]}. ייתכן שיש '|' בתוך הסיכום — תקן את השורה ב-.handoff/log.md.`);
    }
    const [id, module, start, end, status, , human] = c;
    if (!/^\d+$/.test(human)) throw new Error(`בשורה ${id} עמודת 'אנוש (דק)' אינה מספר שלם: '${human}'.`);
    const s = parseStampMin(start);
    const e = parseStampMin(end);
    rows.push({ id, module: module || "כללי", start, end, status, machineMin: s !== null && e !== null ? Math.round((e - s) / 60000) : null, humanMin: Number.parseInt(human, 10) });
  }
  return rows;
}

const sum = (rows) => rows.reduce((a, r) => ({ prompts: a.prompts + 1, machine: a.machine + (r.machineMin ?? 0), human: a.human + r.humanMin }), { prompts: 0, machine: 0, human: 0 });

/** The three lines step 7 prints. */
export function statLines(logText, id) {
  const rows = parseLogRows(logText);
  const run = id ? rows.filter((r) => r.id === id).at(-1) : rows.at(-1);
  if (!run) throw new Error(`${id ?? "ריצה"} לא נמצא ביומן.`);
  const mod = sum(rows.filter((r) => r.module === run.module));
  const all = sum(rows);
  return [
    `ריצה זו (${run.id}): מכונה ${run.machineMin ?? "—"} · אנוש ${run.humanMin}`,
    `מודול ${run.module}: מכונה ${mod.machine} · אנוש ${mod.human}`,
    `פרויקט: מכונה ${all.machine} · אנוש ${all.human}`,
  ];
}

/** Rewrite the LAST row of `id` in place: end time, status, findings, summary, files. Never appends. */
export function closeRow(logText, id, { status, findings, summary, files, end }) {
  const lines = logText.split("\n");
  let idx = -1;
  lines.forEach((l, i) => { if (ROW_RE.test(l) && cellsOf(l)[0] === id) idx = i; });
  if (idx < 0) throw new Error(`אין שורה ל-${id} ביומן — אין מה לסגור.`);
  const cr = lines[idx].endsWith("\r") ? "\r" : "";
  const c = cellsOf(lines[idx].replace(/\r$/, ""));
  if (c.length !== LOG_COLUMNS) throw new Error(`שורת ${id} ביומן עם ${c.length} עמודות במקום ${LOG_COLUMNS}.`);
  const clean = (s) => String(s).replaceAll("|", "/").replace(/\s+/g, " ").trim();
  c[3] = end;
  c[4] = status;
  if (findings) c[5] = clean(findings);
  if (summary) c[7] = clean(summary);
  if (files !== undefined && files !== null && files !== "") c[8] = clean(files);
  lines[idx] = `| ${c.join(" | ")} |${cr}`;
  return lines.join("\n");
}

// ---------- release ----------

export function release(root) {
  const lock = readLock(root);
  if (lock === null) return { moved: null, id: null, status: null };
  const id = lock.id || "—";
  const status = lastStatus(readOr(H(root, "log.md"), ""), id) || "?";
  let moved = null;
  // Only the queue moves: it holds pending prompts only. Legacy prompt.md stays — its final log row
  // is what stops it from running again.
  if (lock.file && posix(lock.file).startsWith(".handoff/queue/") && existsSync(join(root, lock.file))) {
    mkdirSync(H(root, "done"), { recursive: true });
    const to = H(root, "done", `${id}.md`);
    renameSync(join(root, lock.file), to);
    moved = posix(relative(root, to));
  }
  unlinkSync(H(root, "lock"));
  writeStatus(root, `${id} · הסתיים (${status}) · ${clock()}`);
  return { moved, id, status };
}

// ---------- delay ----------

/** The fallback wait, by seconds since the last activity. */
export function nextDelay(ran, pending, quietSec) {
  if (ran) return { delaySec: BUSY_DELAY_SEC, reason: "ran" };
  if (pending > 0) return { delaySec: BUSY_DELAY_SEC, reason: "pending" };
  const q = Math.max(0, Math.trunc(quietSec));
  return { delaySec: QUIET_LADDER.find(([upTo]) => q <= upTo)[1], reason: "idle" };
}

/**
 * Last activity, in seconds since the epoch: the later of the newest end time in the log and the
 * mtime of .handoff/activity (touched by delay --ran, --reset and stop). 0 = no history at all.
 */
export function lastActivitySec(root) {
  let best = 0;
  for (const line of (readOr(H(root, "log.md"), "") ?? "").split(/\r?\n/)) {
    if (!ROW_RE.test(line)) continue;
    const ms = parseStampMin(cellsOf(line)[3] ?? "");
    if (ms !== null) best = Math.max(best, Math.floor(ms / 1000));
  }
  return Math.max(best, mtimeSec(H(root, "activity")));
}

function touchActivity(root) {
  mkdirSync(H(root), { recursive: true });
  writeFileSync(H(root, "activity"), `${stamp(new Date(), true)}\n`);
}

/** Pending = what `pick` would run: queue items AND legacy prompt.md, by the id in their header. */
export function countPending(root) {
  const log = readOr(H(root, "log.md"), "");
  const qdir = H(root, "queue");
  const files = [".handoff/prompt.md", ...(existsSync(qdir) ? readdirSync(qdir).filter((f) => f.endsWith(".md")).map((f) => `.handoff/queue/${f}`) : [])];
  return files.filter((f) => {
    const t = readOr(join(root, f));
    if (t === null) return false;
    const id = idOfPrompt(t);
    return id && !FINAL.has(lastStatus(log, id));
  }).length;
}

const queueNames = (root) => (existsSync(H(root, "queue")) ? readdirSync(H(root, "queue")).filter((f) => f.endsWith(".md")) : []);
const statusLine = (root) => (readOr(H(root, "status"), "") ?? "").split(/\r?\n/)[0];

/**
 * Write a loop-state line to status — only when no lock exists. Status is also the heartbeat of a
 * lock: writing it while a (perhaps dead) lock exists would keep that lock looking alive forever.
 * A line already in the same state is kept, so its time says since when.
 */
function loopState(root, prefix, line) {
  if (readLock(root) !== null) return;
  if (statusLine(root).startsWith(prefix)) return;
  writeStatus(root, line);
}

/** An hour without activity ⇒ "לולאה ישנה" (asleep, not stopped). Returns true if asleep. */
function markAsleep(root, nowSec) {
  const last = lastActivitySec(root);
  if (!last || nowSec - last < ASLEEP_SEC) return false;
  loopState(root, "לולאה ישנה", `לולאה ישנה · ${clock(new Date(nowSec * 1000)).slice(0, 5)}`);
  return true;
}

const sleepMs = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * delay --wait: stay in this process until there is something to run, then exit at once.
 * Checks every `pollSec`: a pending prompt (countPending) or a new queue file with an id in its first
 * line ⇒ "WAKE pending=N". Nothing within `maxSec` ⇒ "WAIT-TIMEOUT". Already pending ⇒ WAKE with no
 * wait. A file with no id (half-written, or broken) never wakes it: otherwise a tick that ended in
 * ERROR on that file would wake at once, hit the same ERROR, and spin. The file still gets its ERROR
 * from `pick` on the next tick — the user has to hear about it.
 */
export function waitForPrompt(root, { maxSec = WAIT_MAX_SEC, pollSec = WAIT_POLL_SEC, now = () => Date.now() } = {}) {
  const t0 = now();
  const before = new Set(queueNames(root));
  const check = () => {
    const n = countPending(root);
    const fresh = queueNames(root).some((f) => !before.has(f) && idOfPrompt(readOr(H(root, "queue", f), "")));
    return n > 0 || fresh ? `WAKE pending=${n}` : null;
  };
  let hit = check();
  if (hit) return hit;
  if (!markAsleep(root, Math.floor(t0 / 1000))) {
    loopState(root, "ממתין לפרומפט", `ממתין לפרומפט · מ-${clock(new Date(t0)).slice(0, 5)}`);
  }
  for (;;) {
    const left = maxSec * 1000 - (now() - t0);
    if (left <= 0) return "WAIT-TIMEOUT";
    sleepMs(Math.min(pollSec * 1000, left));
    hit = check();
    if (hit) return hit;
  }
}

export function delay(root, { ran = false, dry = false, reset = false, nowSec = Math.floor(Date.now() / 1000) } = {}) {
  if (reset) {
    touchActivity(root);
    if (existsSync(H(root, "idle"))) unlinkSync(H(root, "idle")); // the counter of 1.3 and before
    return "DELAY reset quiet=0";
  }
  if (ran && !dry) touchActivity(root);
  let last = lastActivitySec(root);
  if (!last && !dry) {
    touchActivity(root); // no history at all: start counting from now
    last = nowSec;
  }
  const quiet = last ? Math.max(0, nowSec - last) : 0;
  const d = nextDelay(ran, countPending(root), quiet);
  if (!dry && d.reason === "idle") markAsleep(root, nowSec);
  return `DELAY ${d.delaySec} ${d.reason} quiet=${Math.floor(quiet / 60)}`;
}

// ---------- status / stop ----------

function ago(sec) {
  return sec < 120 ? `${sec} שנ'` : `${Math.floor(sec / 60)} דק'`;
}

function queueLine(root) {
  const log = readOr(H(root, "log.md"), "");
  const qdir = H(root, "queue");
  const items = (existsSync(qdir) ? readdirSync(qdir).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)) : []).sort(compareIds);
  const p = readOr(H(root, "prompt.md"));
  const all = [...(p !== null ? [`prompt.md(${idOfPrompt(p) || "?"})`] : []), ...items];
  const pending = items.filter((id) => !FINAL.has(lastStatus(log, id)));
  return { text: all.join(" ") || "ריק", pending };
}

function lastRunLine(root) {
  const rows = (readOr(H(root, "log.md"), "") ?? "").split(/\r?\n/).filter((l) => ROW_RE.test(l));
  if (!rows.length) return "אין";
  const c = cellsOf(rows.at(-1));
  return `${c[0]} · ${c[4]} · סיום ${c[3]}`;
}

export function statusSnapshot(root, env = process.env, nowSec = Math.floor(Date.now() / 1000)) {
  if (!existsSync(H(root))) return ["אין .handoff/ בתיקייה הזאת — הרץ /handoff:handoff-init"];
  const out = ["לולאה:   לא ניתן לדעת מבחוץ (/loop חי רק בזיכרון הסשן שהפעיל אותו)"];
  const me = sessionId(root, env, false);
  const lock = readLock(root);
  if (lock === null) out.push("מנעול:   אין");
  else {
    const age = lockAge(root, nowSec);
    const state = !lock.session ? "נטוש (מנעול ריק/חלקי)" : age >= ABANDONED_SEC ? "נטוש (30+ דק' בלי פעימה)" : "חי";
    const whose = lock.session && lock.session === me ? "הסשן הזה" : `סשן אחר: ${String(lock.session ?? "?").slice(0, 8)}…`;
    out.push(`מנעול:   ${lock.id ?? "?"} · ${whose} · מ-${lock.started ?? "?"} · ${state}`);
  }
  const st = readOr(H(root, "status"));
  out.push(st === null ? "סטטוס:   אין קובץ" : `סטטוס:   ${st.split(/\r?\n/)[0]}   (פעימה לפני ${ago(nowSec - mtimeSec(H(root, "status")))})`);
  out.push(`תור:     ${queueLine(root).text}   (פריט שכבר יש לו שורה סופית ביומן — לא ירוץ)`);
  out.push(`אחרונה:  ${lastRunLine(root)}`);
  const tree = git(root, ["status", "--porcelain"]);
  out.push(`עץ:      ${tree === null ? "?" : tree.split(/\r?\n/).filter(Boolean).length} קבצים לא מקומטים`);
  return out;
}

export function stop(root, env = process.env) {
  const out = [];
  delay(root, { reset: true });
  out.push("זמן שקט: אופס (הפעלה מחדש מתחילה מ-2 דק')");
  const me = sessionId(root, env, false);
  const lock = readLock(root);
  if (lock === null) out.push("מנעול: אין");
  else if (lock.session && lock.session === me) {
    unlinkSync(H(root, "lock"));
    out.push(`מנעול: שוחרר (${lock.id ?? "?"})`);
  } else out.push("מנעול: של סשן אחר — לא נגעתי"); // taking an abandoned lock is for the session that starts a run
  const today = stamp().slice(0, 10);
  const rows = (readOr(H(root, "log.md"), "") ?? "").split(/\r?\n/).filter((l) => ROW_RE.test(l));
  out.push(`ריצות היום: ${rows.filter((l) => cellsOf(l)[2]?.startsWith(today)).length}`);
  out.push(`אחרונה: ${lastRunLine(root)}`);
  const q = queueLine(root);
  out.push(`בתור: ${q.text}`);
  for (const id of q.pending) out.push(`שים לב: ${id} ממתין, ולא ירוץ עד שתפעיל את הלולאה מחדש.`);
  out.push("להפעלה מחדש: /loop /handoff:handoff-next");
  // Visible to Claude Chat: it reads .handoff/status before writing to the queue. The next run that
  // takes the lock overwrites this line; an idle tick (nothing picked) leaves it.
  writeStatus(root, `לולאה נעצרה · ${clock().slice(0, 5)}`);
  out.push("סטטוס: לולאה נעצרה");
  return out;
}

// ---------- CLI ----------

/** --name=N or --name N, a non-negative number; absent ⇒ def; junk ⇒ null. */
function num(args, name, def) {
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  const raw = eq ? eq.slice(name.length + 3) : flag(args, name);
  if (raw === undefined) return def;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function flag(args, name) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

export function main(argv, root = process.cwd(), env = process.env) {
  const [cmd, ...args] = argv;
  const say = (s) => console.log(s);
  switch (cmd) {
    case "pick": {
      const p = pick(root);
      if (p.kind === "pick") {
        // The loop is about to run something: the "waiting" / "asleep" line is no longer true.
        const st = statusLine(root);
        if (readLock(root) === null && (st.startsWith("ממתין לפרומפט") || st.startsWith("לולאה ישנה"))) unlinkSync(H(root, "status"));
        say(`PICK ${p.file} ${p.id} ${p.state}`);
      }
      else if (p.kind === "error") say(`ERROR ${p.file}: אין מזהה ריצה בשורה הראשונה — עצור ושאל`);
      else say(`NONE handoff: אין פרומפט חדש${p.last ? ` (${p.last})` : ""}`);
      return 0;
    }
    case "lock": {
      const [id, file] = args;
      if (!id || !file || !new RegExp(`^${ID_RE.source}$`).test(id)) {
        say("שימוש: node scripts/handoff.mjs lock <ID> <קובץ הפרומפט>");
        return 2;
      }
      const me = sessionId(root, env, true);
      const r = takeLock(root, id, file, me);
      if (r.result === "held by other") {
        const beat = new Date(Math.max(mtimeSec(H(root, "lock")), mtimeSec(H(root, "status"))) * 1000);
        say(`STOP held by other (${r.lock?.id ?? "?"}, פעימה ${clock(beat).slice(0, 5)}) — יוצא`);
        return 0;
      }
      const log = readOr(H(root, "log.md"), "");
      const isNew = lastStatus(log, id) === "";
      if (isNew) {
        const h = parseHeader(readOr(join(root, file), ""));
        appendLogRow(root, `| ${id} | ${h.module} | ${stamp()} | — | started | — | ${h.planning + 5} | ${h.title || "—"} | — |`);
        writeBaseline(root); // only for a new run: an interrupted run keeps the baseline from before it
        if (!h.headerOk) say("HEADER חסרה שורת 'מודול: … · תכנון: …' — נרשם 'כללי' ו-0. לציין בשאלות הפתוחות.");
      }
      writeStatus(root, `${id} · צעד 3/8 · started · ${clock()}`);
      say(`LOCKED ${id} ${file} ${r.result}${isNew ? " new" : " continued"}`);
      return 0;
    }
    case "beat": {
      const [step, ...text] = args;
      const id = readLock(root)?.id ?? "—";
      writeStatus(root, `${id} · צעד ${step ?? "?"}/8 · ${text.join(" ") || "…"} · ${clock()}`);
      return 0;
    }
    case "changed": {
      const c = changedFiles(root);
      say(`STARTED=${c.started || "?"}`);
      say("--- השינוי של הריצה ---");
      for (const f of c.files) say(`${f.code} ${f.path}   (${f.why})`);
      if (!c.files.length) say("(אין)");
      say("--- רקע: היה כבר ב-baseline ולא נגעו בו ---");
      for (const p of c.background) say(p);
      if (!c.background.length) say("(אין)");
      return 0;
    }
    case "close": {
      const status = args[0];
      if (!FINAL.has(status)) {
        say("שימוש: node scripts/handoff.mjs close <done|partial|blocked> --findings 0c/1w/2n --files N --summary \"…\"");
        return 2;
      }
      const id = readLock(root)?.id;
      if (!id) {
        say("אין מנעול — אין ריצה פתוחה לסגור.");
        return 1;
      }
      const p = H(root, "log.md");
      const text = closeRow(readOr(p, ""), id, { status, findings: flag(args, "findings"), summary: flag(args, "summary"), files: flag(args, "files"), end: stamp() });
      writeFileSync(p, text);
      writeStatus(root, `${id} · צעד 7/8 · יומן נסגר (${status}) · ${clock()}`);
      for (const l of statLines(text, id)) say(l);
      return 0;
    }
    case "release": {
      const r = release(root);
      if (!r.id) say("אין מנעול — אין מה לשחרר.");
      else say(`RELEASED ${r.id} (${r.status})${r.moved ? ` → ${r.moved}` : ""}`);
      return 0;
    }
    case "delay": {
      if (args.includes("--wait")) {
        const max = num(args, "max", WAIT_MAX_SEC);
        const poll = num(args, "poll", WAIT_POLL_SEC);
        if (max === null || poll === null || poll <= 0) {
          say("שימוש: node scripts/handoff.mjs delay --wait [--max=<שניות>]");
          return 2;
        }
        if (args.includes("--ran")) touchActivity(root); // a prompt just ran: the quiet time starts now
        say(waitForPrompt(root, { maxSec: max, pollSec: poll }));
        return 0;
      }
      say(delay(root, { ran: args.includes("--ran"), dry: args.includes("--dry"), reset: args.includes("--reset") }));
      return 0;
    }
    case "status":
      for (const l of statusSnapshot(root, env)) say(l);
      return 0;
    case "stop":
      for (const l of stop(root, env)) say(l);
      return 0;
    case "stats": {
      const text = readOr(H(root, "log.md"));
      if (text === null) {
        say("לא נמצא .handoff/log.md — הרץ מתיקיית הפרויקט.");
        return 1;
      }
      const rows = parseLogRows(text);
      if (!rows.length) {
        say("אין עדיין שורות ריצה ביומן.");
        return 1;
      }
      const P = (s, n) => String(s).padEnd(n);
      say(`${P("מודול", 14)}${P("פרומפטים", 10)}${P("מכונה", 8)}${P("אנוש", 8)}סה"כ (דק)`);
      const mods = [...new Set(rows.map((r) => r.module))].sort((a, b) => a.localeCompare(b));
      for (const m of mods) {
        const a = sum(rows.filter((r) => r.module === m));
        say(`${P(m, 14)}${P(a.prompts, 10)}${P(a.machine, 8)}${P(a.human, 8)}${a.machine + a.human}`);
      }
      const t = sum(rows);
      say(`${P('סה"כ', 14)}${P(t.prompts, 10)}${P(t.machine, 8)}${P(t.human, 8)}${t.machine + t.human}`);
      say("");
      for (const l of statLines(text, args[0])) say(l);
      return 0;
    }
    case "version":
      say(VERSION);
      return 0;
    default:
      say("פקודות: pick · lock <ID> <קובץ> · beat <צעד> <טקסט> · changed · close <סטטוס> … · release · delay --wait [--max=N] | delay [--ran|--dry|--reset] · status · stop · stats [ID] · version");
      return cmd ? 2 : 0;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(`handoff: ${e.message}`);
    process.exitCode = 1;
  }
}
