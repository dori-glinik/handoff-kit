---
name: handoff-status
description: Read-only snapshot of the handoff channel — loop, session lock, heartbeat status, prompt queue, last run from the log, and working-tree size. Use when the user runs /handoff:handoff-status, or asks whether a handoff run is alive, stuck, waiting for approval, which prompts are queued, or whether another session holds the lock. Never changes anything.
---

# `/handoff:handoff-status` — מה קורה ב-handoff עכשיו

**קריאה בלבד.** לא כותב, לא מוחק, לא מעדכן את `status`, לא נוגע ביומן. רק מריץ את הבלוק הבא
ומדפיס את הפלט שלו כמות שהוא (בתוך גדר ` ```text `), ואחריו שורה אחת של פרשנות אם יש משהו חריג:
מנעול חי של סשן אחר, פעימה ישנה מ-10 דקות, או "ממתין לאישור".

```bash
now=$(date +%s)
# אותו מזהה סשן כמו handoff-next — קריאה בלבד: לא יוצר את .handoff/session-id.
me="${CLAUDE_CODE_SESSION_ID:-${CLAUDE_PID:+pid-$CLAUDE_PID}}"
[ -z "$me" ] && [ -s .handoff/session-id ] && me=$(cat .handoff/session-id)
ago() { local s=$(( now - $1 )); if [ $s -lt 120 ]; then echo "${s} שנ'"; else echo "$(( s / 60 )) דק'"; fi; }

[ -d .handoff ] || { echo "אין .handoff/ בתיקייה הזאת — הרץ /handoff:handoff-init"; exit 0; }

# לולאה — אין דרך מתועדת לקרוא את הלולאה של סשן אחר. /loop חי רק בזיכרון הסשן.
echo "לולאה:   לא ניתן לדעת מבחוץ (/loop חי רק בזיכרון הסשן שהפעיל אותו)"

if [ -f .handoff/lock ]; then
  owner=$(grep -oE '"session":"[^"]*"' .handoff/lock | cut -d'"' -f4)
  lid=$(grep -oE '"id":"[^"]*"' .handoff/lock | cut -d'"' -f4)
  lstart=$(grep -oE '"started":"[^"]*"' .handoff/lock | cut -d'"' -f4)
  # אותו כלל כמו handoff-next: גיל לפי המאוחר מבין lock/status; lock ריק/בלי session = נטוש.
  ml=$(stat -c %Y .handoff/lock); ms=$(stat -c %Y .handoff/status 2>/dev/null || echo 0)
  beat=$(( ml > ms ? ml : ms ))
  if [ -z "$owner" ]; then state="נטוש (מנעול ריק/חלקי)"
  elif [ $(( now - beat )) -ge 1800 ]; then state="נטוש (30+ דק' בלי פעימה)"
  else state="חי"; fi
  whose=$([ -n "$owner" ] && [ "$owner" = "$me" ] && echo "הסשן הזה" || echo "סשן אחר: ${owner:0:8}…")
  echo "מנעול:   $lid · $whose · מ-$lstart · $state"
else
  echo "מנעול:   אין"
fi

if [ -f .handoff/status ]; then
  echo "סטטוס:   $(head -n 1 .handoff/status)   (פעימה לפני $(ago $(stat -c %Y .handoff/status)))"
else
  echo "סטטוס:   אין קובץ"
fi

q=$(ls .handoff/queue/ 2>/dev/null | grep '\.md$' | sed 's/\.md$//' | sort -V | tr '\n' ' ')
[ -f .handoff/prompt.md ] && q="prompt.md($(head -n 1 .handoff/prompt.md | grep -oE '[A-Z][A-Z0-9]*-[0-9]+[a-z]?' | head -n 1)) $q"
echo "תור:     ${q:-ריק}   (פריט שכבר יש לו שורה סופית ביומן — לא ירוץ)"

last=$(grep -E '^\| [A-Z][A-Z0-9]*-[0-9]' .handoff/log.md 2>/dev/null | tail -n 1 | awk -F'|' '{gsub(/^ +| +$/,"",$2); gsub(/^ +| +$/,"",$5); gsub(/^ +| +$/,"",$6); print $2" · "$6" · סיום "$5}')
echo "אחרונה:  ${last:-אין}"

echo "עץ:      $(git status --porcelain 2>/dev/null | wc -l) קבצים לא מקומטים"
```

**פענוח:**
- `מנעול … סשן אחר … חי` — יש סשן ישן עם לולאה. לסגור אותו (`/exit`) לפני שמפעילים לולאה כאן.
- `סטטוס: … ממתין לאישור: …` — הריצה עומדת על דיאלוג הרשאה בטרמינל של הסשן שמחזיק את המנעול.
  מישהו צריך ללחוץ שם "אשר" או "דחה".
- פעימה ישנה מ-10 דקות בלי "ממתין לאישור" — כנראה תקוע. לפתוח את הסשן ולהסתכל.
