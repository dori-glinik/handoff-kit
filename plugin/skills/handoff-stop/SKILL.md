---
name: handoff-stop
description: Stop the handoff loop in this session (fixed-interval /loop 2m /handoff:handoff-next or self-paced /loop /handoff:handoff-next), release .handoff/lock if this session holds it, and print an end-of-day summary — runs today, the last run, what is queued, and how to restart. Use when the user runs /handoff:handoff-stop, or asks to stop, end or cancel the handoff loop, or to "finish for today".
---

# `/handoff:handoff-stop` — עצירת הלולאה וסיכום יום

עוצר רק את **הלולאה של הסשן הזה**. לא נוגע ביומן, בתור או בקבצי הריצה — חוץ ממנעול שהוא שלך.

## 1. אם יש ריצה באמצע — לא לעצור באמצע

אם **הסשן הזה** מבצע עכשיו פרומפט (המנעול שלו, ושורת היומן `started`) — **לא** משחררים את המנעול
ולא מבטלים כלום. מדפיסים "ריצה פעילה (<ID>) — אסיים אותה ואז אעצור", מסיימים את הריצה לפי
`/handoff:handoff-next` עד צעד 7, ורק אז ממשיכים לצעד 2 כאן. **למה:** ריצה שנקטעה באמצע משאירה
קבצים חצי-ערוכים ושורת יומן פתוחה.

## 2. לבטל את הלולאה

יש שני סוגי לולאה. בודקים את שניהם:

- **מרווח קבוע** (`/loop 2m /handoff:handoff-next`): `CronList` ⇒ כל משימה שהפרומפט שלה מכיל
  `handoff-next` ⇒ `CronDelete` עם ה-ID שלה. אם אין כזו — "אין לולאה במרווח קבוע".
- **self-paced** (`/loop /handoff:handoff-next`): הסבב הבא מתוזמן ב-`ScheduleWakeup`. מבטלים
  בקריאה ל-`ScheduleWakeup` עם `stop: true` בלבד, בלי שדות אחרים. זו הדרך היחידה שמתועדת.
  אם הכלי לא זמין בסשן — אין לולאה כזו, ואין מה לבטל.

מאפסים את מונה ההאטה, כדי שהפעלה מחדש תתחיל מ-2 דקות:

```bash
rm -f .handoff/idle
```

## 3. לשחרר מנעול — רק אם הוא שלך

```bash
me="${CLAUDE_CODE_SESSION_ID:-${CLAUDE_PID:+pid-$CLAUDE_PID}}"
[ -z "$me" ] && [ -s .handoff/session-id ] && me=$(cat .handoff/session-id)
if [ -f .handoff/lock ]; then
  if grep -q "\"session\":\"$me\"" .handoff/lock; then
    id=$(grep -oE '"id":"[^"]*"' .handoff/lock | cut -d'"' -f4)
    rm .handoff/lock
    echo "$id · נעצר (handoff-stop) · $(date +%H:%M:%S)" > .handoff/status
    echo "מנעול: שוחרר ($id)"
  else
    echo "מנעול: של סשן אחר — לא נגעתי"
  fi
else
  echo "מנעול: אין"
fi
```

**מנעול של סשן אחר — לא נוגעים**, גם אם הוא נראה נטוש. ההחלטה לקחת מנעול נטוש שייכת לסשן שמתחיל
ריצה (`/handoff:handoff-next` צעד 3), לא למי שעוצר.

## 4. סיכום — הדפס למסך

```bash
today=$(date +%Y-%m-%d)
echo "ריצות היום: $(grep -cE "^\| [A-Z][A-Z0-9]*-[0-9]+[a-z]? \|[^|]*\| $today " .handoff/log.md)"
last=$(grep -E '^\| [A-Z][A-Z0-9]*-[0-9]' .handoff/log.md | tail -n 1 | awk -F'|' '{gsub(/^ +| +$/,"",$2); gsub(/^ +| +$/,"",$5); gsub(/^ +| +$/,"",$6); print $2" · "$6" · סיום "$5}')
echo "אחרונה: ${last:-אין}"
q=$(ls .handoff/queue/ 2>/dev/null | grep '\.md$' | sed 's/\.md$//' | sort -V | tr '\n' ' ')
echo "בתור: ${q:-ריק}"
echo "להפעלה מחדש: /loop /handoff:handoff-next"
```

את הפלט מדפיסים כמות שהוא, בתוך גדר ` ```text `. אם יש בתור פריט שאין לו שורה סופית ביומן —
מוסיפים שורה: "שים לב: <ID> ממתין, ולא ירוץ עד שתפעיל את הלולאה מחדש."
