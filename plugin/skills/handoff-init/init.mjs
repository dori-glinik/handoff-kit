#!/usr/bin/env node
// Sets up the handoff mechanism in the current repository. Run by the /handoff:handoff-init skill.
//
//   node init.mjs --prefix KS --module setup --push no --env no
//
// Safe to run twice: everything it adds, it adds only if it is not already there.
// It never writes .claude/settings.local.json itself — it writes a PROPOSAL next to it
// (.claude/settings.local.json.proposed) and the user decides. Claude Code does not widen
// its own permissions.
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, appendFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const T = resolve(here, "..", "..", "templates");
const root = process.cwd();

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
const prefix = String(arg("prefix", "")).toUpperCase();
const moduleName = arg("module", "general");
const push = /^y/i.test(arg("push", "no"));
const env = /^y/i.test(arg("env", "no"));

if (!/^[A-Z][A-Z0-9]{0,5}$/.test(prefix)) {
  console.error(`קידומת לא תקינה: '${prefix}'. אות גדולה באנגלית ואחריה עד 5 אותיות/ספרות, למשל KS.`);
  process.exit(1);
}
if (!existsSync(join(root, ".git"))) {
  console.error("זו לא תיקיית git. הרץ מתיקיית השורש של הפרויקט (איפה שיש .git).");
  process.exit(1);
}

const done = [];
const skipped = [];
const read = (p) => readFileSync(p, "utf8");
const writeIfMissing = (rel, content) => {
  const p = join(root, rel);
  if (existsSync(p)) return skipped.push(`${rel} (כבר קיים)`);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
  done.push(rel);
};

// 1. .handoff/ — queue, done, log with headers.
for (const d of [".handoff/queue", ".handoff/done"]) {
  mkdirSync(join(root, d), { recursive: true });
  writeIfMissing(`${d}/.gitkeep`, "");
}
const today = new Date().toISOString().slice(0, 10);
writeIfMissing(
  ".handoff/log.md",
  `# יומן handoff

שורה לכל פרומפט שהגיע דרך התור. נועד למדידה של השיטה עצמה: כמה זמן לוקח פרומפט, כמה פרומפטים
חוזרים על אותו נושא (= הפרומפט הראשון לא היה מדויק), וכמה נגמרים ב-\`blocked\`.

**הקובץ הזה מצטבר — לעולם לא נדרס.** \`result.md\` נדרס בכל ריצה; זה לא.
חותמות זמן בשעון המקומי, בפורמט \`YYYY-MM-DD HH:MM\`. קידומת: \`${prefix}\`. מודול ראשון: \`${moduleName}\`.
נוצר: ${today}.

| ID | מודול | התחלה | סיום | סטטוס | ממצאים | אנוש (דק) | סיכום בשורה | קבצים |
|---|---|---|---|---|---|---|---|---|
`,
);

// 2. .gitignore — append the snippet if it is not there.
const gi = join(root, ".gitignore");
const giText = existsSync(gi) ? read(gi) : "";
if (giText.includes("/.handoff/*")) skipped.push(".gitignore (כבר מכיל את .handoff)");
else {
  appendFileSync(gi, read(join(T, "gitignore.snippet")));
  done.push(".gitignore (נוסף סעיף handoff)");
}

// 3. .claude/settings.json — merge the "deny" list (never remove what is there).
const sp = join(root, ".claude", "settings.json");
mkdirSync(join(root, ".claude"), { recursive: true });
const tmplDeny = JSON.parse(read(join(T, "settings.json"))).permissions.deny;
let settings = {};
if (existsSync(sp)) {
  try {
    settings = JSON.parse(read(sp));
  } catch {
    console.error(".claude/settings.json קיים אבל אינו JSON תקין — לא נוגע בו. תקן אותו והרץ שוב.");
    process.exit(1);
  }
}
settings.permissions ??= {};
const before = new Set(settings.permissions.deny ?? []);
const added = tmplDeny.filter((r) => !before.has(r));
settings.permissions.deny = [...before, ...added];
writeFileSync(sp, JSON.stringify(settings, null, 2) + "\n");
done.push(`.claude/settings.json (deny: נוספו ${added.length})`);

// 4. settings.local.json — a PROPOSAL only, comments stripped.
let local = read(join(T, "settings.local.json.example"))
  .split(/\r?\n/)
  .filter((l) => !/^\s*\/\//.test(l))
  .join("\n");
let localObj = JSON.parse(local);
if (!push) localObj.permissions.allow = localObj.permissions.allow.filter((r) => !r.startsWith("Bash(git push"));
writeFileSync(join(root, ".claude", "settings.local.json.proposed"), JSON.stringify(localObj, null, 2) + "\n");
done.push(".claude/settings.local.json.proposed (הצעה — לא פעילה עד שתאשר)");
const localExists = existsSync(join(root, ".claude", "settings.local.json"));

// 5. CLAUDE.md — append the handoff section if it is not there.
const cm = join(root, "CLAUDE.md");
const cmText = existsSync(cm) ? read(cm) : "";
if (cmText.includes("/handoff:handoff-next")) skipped.push("CLAUDE.md (כבר מכיל סעיף handoff)");
else {
  appendFileSync(cm, read(join(T, "CLAUDE.md.snippet")).replaceAll("{{PREFIX}}", prefix));
  done.push("CLAUDE.md (נוסף סעיף handoff)");
}

// Kit files that a re-run REFRESHES (they belong to the kit, and older versions name scripts that
// no longer exist). Whatever is overwritten is kept first as <file>.bak.
const refresh = (rel, content) => {
  const p = join(root, rel);
  if (!existsSync(p)) {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
    return done.push(rel);
  }
  if (read(p) === content) return skipped.push(`${rel} (כבר בגרסה הנוכחית)`);
  copyFileSync(p, `${p}.bak`);
  writeFileSync(p, content);
  done.push(`${rel} (עודכן לגרסת ה-plugin; הקודם ב-${rel}.bak)`);
};

// 6. review rules (the project's own — never overwritten), loop.md (the kit's — refreshed).
writeIfMissing(".claude/review-rules.md", read(join(T, "review-rules.md")));
refresh(".claude/loop.md", read(join(T, "loop.md")));

// 7. The handoff script — ALWAYS refreshed: it belongs to the kit, not to the project, and the
//    skills of this plugin version expect this version of it. The allow list names this exact path.
const S = resolve(here, "..", "..", "scripts", "handoff.mjs");
const hs = join(root, "scripts", "handoff.mjs");
mkdirSync(dirname(hs), { recursive: true });
const hadScript = existsSync(hs);
const same = hadScript && read(hs) === read(S);
if (same) skipped.push("scripts/handoff.mjs (כבר בגרסה הנוכחית)");
else {
  copyFileSync(S, hs);
  done.push(`scripts/handoff.mjs (${hadScript ? "עודכן לגרסת ה-plugin" : "נוצר"})`);
}
// Scripts of older kit versions: not deleted (they are the user's files now) — just listed.
const legacy = ["scripts/handoff-stats.mjs", "scripts/handoff-delay.mjs", "scripts/lib/log-stats.mjs", "scripts/lib/log-stats.test.mjs", "scripts/lib/loop-delay.mjs", "scripts/lib/loop-delay.test.mjs"].filter((r) => existsSync(join(root, r)));

const pj = join(root, "package.json");
if (existsSync(pj)) {
  const pkg = JSON.parse(read(pj));
  pkg.scripts ??= {};
  let changed = false;
  // The kit's npm entries. handoff:stats is added; handoff:delay (from 1.2.2) is only refreshed if
  // it is there — both now point at handoff.mjs instead of the old scripts.
  for (const [name, cmd, addIfMissing] of [
    ["handoff:stats", "node scripts/handoff.mjs stats", true],
    ["handoff:delay", "node scripts/handoff.mjs delay", false],
  ]) {
    const cur = pkg.scripts[name];
    if (cur === cmd) skipped.push(`package.json ("${name}" כבר בגרסה הנוכחית)`);
    else if (cur === undefined && !addIfMissing) continue;
    else {
      pkg.scripts[name] = cmd;
      changed = true;
      done.push(`package.json (${cur === undefined ? "נוסף" : "עודכן"} "${name}"${cur === undefined ? "" : `, היה: ${cur}`})`);
    }
  }
  if (changed) {
    copyFileSync(pj, `${pj}.bak`);
    writeFileSync(pj, JSON.stringify(pkg, null, 2) + "\n");
    done.push("package.json.bak (גיבוי לפני העדכון)");
  }
}

console.log("נוצר/עודכן:");
for (const d of done) console.log(`  ✓ ${d}`);
if (skipped.length) {
  console.log("דולג:");
  for (const s of skipped) console.log(`  · ${s}`);
}
console.log(`\nקידומת: ${prefix} · מודול ראשון: ${moduleName} · push ל-origin main: ${push ? "כן" : "לא"} · קובץ env: ${env ? "כן" : "לא"}`);
if (localExists) {
  console.log(
    "⚠️ .claude/settings.local.json כבר קיים (למשל מהתקנת ה-plugin עם --scope local). אל תשנה את שם ההצעה — " +
      "זה ידרוס אותו. העתק רק את הבלוק \"permissions\" מההצעה לתוך הקובץ הקיים.",
  );
}
if (legacy.length) {
  console.log(`מגרסה ישנה של הקיט (כבר לא בשימוש — scripts/handoff.mjs מחליף אותם; למחוק אם תרצה): ${legacy.join(", ")}`);
}
if (env) {
  console.log(
    "env: לא נוספה הרשאה כללית ל-dotenv. סקריפט שצריך את קובץ ה-env — עטוף אותו ב-package.json " +
      '(למשל "x": "dotenv -e .env.local -- node scripts/x.mjs") והרץ "npm run x". ר\' docs/04-permissions.he.md.',
  );
}
