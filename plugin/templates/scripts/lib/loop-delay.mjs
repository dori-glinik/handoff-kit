// How long to wait before the next tick of a self-paced `/loop /handoff:handoff-next`.
// Pure functions. scripts/handoff-delay.mjs reads the queue, the log and .handoff/idle, calls
// nextDelay and prints one line; the skill passes the number to the loop.
//
//   a prompt just ran, or one is pending in the queue  ⇒ 2 min, counter resets
//   empty queue                                         ⇒ 10, 20, 40, then 60 min (cap)

export const BUSY_DELAY_SEC = 120;
export const IDLE_DELAYS_SEC = [600, 1200, 2400, 3600];


/**
 * @param ran      הסבב הזה הריץ פרומפט (לא רק בדק תור ריק)
 * @param pending  מספר הפרומפטים בתור שאין להם שורה סופית ביומן
 * @param idle     מונה הסבבים הריקים הרצופים עד עכשיו (0 = הקודם לא היה ריק)
 */
export function nextDelay(ran, pending, idle) {
  if (ran) return { delaySec: BUSY_DELAY_SEC, idle: 0, reason: "ran" };
  if (pending > 0) return { delaySec: BUSY_DELAY_SEC, idle: 0, reason: "pending" };
  const step = Math.min(Math.max(0, Math.trunc(idle)), IDLE_DELAYS_SEC.length - 1);
  return { delaySec: IDLE_DELAYS_SEC[step], idle: step + 1, reason: "idle" };
}

const FINAL = new Set(["done", "partial", "blocked"]);

/** הסטטוס האחרון של ID ביומן ("" אם אין שורה). אותו כלל כמו צעד 1 בסקיל. */
export function lastStatus(logText, id) {
  let st = "";
  for (const line of logText.split(/\r?\n/)) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells[1] === id) st = cells[5] ?? "";
  }
  return st;
}

/** כמה מקובצי התור (`AB-07.md` …) עדיין ממתינים — בלי שורה סופית ביומן. */
export function countPending(queueFiles, logText) {
  return queueFiles
    .filter((f) => f.endsWith(".md"))
    .map((f) => f.slice(0, -3))
    .filter((id) => !FINAL.has(lastStatus(logText, id))).length;
}

/** קריאה סלחנית של `.handoff/idle`: קובץ חסר או זבל ⇒ 0. */
export function parseIdle(text) {
  const n = Number.parseInt((text ?? "").trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
