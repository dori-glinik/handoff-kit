// Parsing and totals for `.handoff/log.md` — used by `handoff-stats.mjs`.
//
// Pure functions on text, so the test (`log-stats.test.mjs`) runs on an in-memory string.
// Plain Node (ES modules), no dependencies: works in any repo, with or without package.json.
//
// "Machine" = end − start, in minutes. A row with no end (status `started`) counts as a prompt
//   but adds no machine time.
// "Human"   = the `אנוש (דק)` column as written in the log (planning minutes + 5; editable by hand).

/** | ID | מודול | התחלה | סיום | סטטוס | ממצאים | אנוש (דק) | סיכום בשורה | קבצים | */
export const LOG_COLUMNS = 9;

/** A run ID: a prefix of capital letters/digits, a dash, a number, optional letter. KS-07, AB-12b. */
export const ID_PATTERN = /^[A-Z][A-Z0-9]*-\d+[a-z]?$/;

function parseStamp(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(s).trim());
  if (!m) return null;
  // Local time on both sides — the difference in minutes does not depend on the time zone.
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
}

/**
 * Returns the run rows of the log. Throws — never skips silently, never returns 0 — on a row
 * with the wrong number of columns, or with a `אנוש (דק)` value that is not a whole number.
 */
export function parseLogRows(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (!/^\|\s*[A-Z][A-Z0-9]*-\d+[a-z]?\s*\|/.test(line)) continue;
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length !== LOG_COLUMNS) {
      throw new Error(
        `שורה ביומן עם ${cells.length} עמודות במקום ${LOG_COLUMNS}: ${cells[0]}. ` +
          `ייתכן שיש '|' בתוך הסיכום — תקן את השורה ב-.handoff/log.md.`,
      );
    }
    const [id, module, start, end, status, , human] = cells;
    if (!/^\d+$/.test(human)) {
      throw new Error(`בשורה ${id} עמודת 'אנוש (דק)' אינה מספר שלם: '${human}'. תקן את השורה ב-.handoff/log.md.`);
    }
    const s = parseStamp(start);
    const e = parseStamp(end);
    rows.push({
      id,
      module: module || "כללי",
      start,
      end,
      status,
      machineMin: s !== null && e !== null ? Math.round((e - s) / 60000) : null,
      humanMin: Number.parseInt(human, 10),
    });
  }
  return rows;
}

export function aggregate(rows) {
  return rows.reduce(
    (a, r) => ({ prompts: a.prompts + 1, machine: a.machine + (r.machineMin ?? 0), human: a.human + r.humanMin }),
    { prompts: 0, machine: 0, human: 0 },
  );
}

export function groupByModule(rows) {
  const byModule = new Map();
  for (const r of rows) byModule.set(r.module, [...(byModule.get(r.module) ?? []), r]);
  return byModule;
}
