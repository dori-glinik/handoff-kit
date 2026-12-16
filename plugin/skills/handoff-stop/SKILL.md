---
name: handoff-stop
description: Stop the handoff loop in this session (fixed-interval /loop 2m /handoff:handoff-next or self-paced /loop /handoff:handoff-next), release .handoff/lock if this session holds it, and print an end-of-day summary — runs today, the last run, what is queued, and how to restart. Use when the user runs /handoff:handoff-stop, or asks to stop, end or cancel the handoff loop, or to "finish for today".
---

# `/handoff:handoff-stop` — עצירת הלולאה וסיכום יום

עוצר רק את **הלולאה של הסשן הזה**. לא נוגע ביומן או בתור — רק במנעול, אם הוא שלך.

## 1. אם יש ריצה באמצע — לא לעצור באמצע

אם **הסשן הזה** מבצע עכשיו פרומפט (המנעול שלו, ושורת היומן `started`) — **לא** משחררים את המנעול
ולא מבטלים כלום. מדפיסים "ריצה פעילה (<ID>) — אסיים אותה ואז אעצור", מסיימים את הריצה לפי
`/handoff:handoff-next` עד צעד 7, ורק אז ממשיכים לצעד 2 כאן. **למה:** ריצה שנקטעה באמצע משאירה
קבצים חצי-ערוכים ושורת יומן פתוחה.

## 2. לבטל את הלולאה

יש שני סוגי לולאה. בודקים את שניהם — אלה כלים של Claude Code, לא פקודות shell:

- **מרווח קבוע** (`/loop 2m /handoff:handoff-next`): `CronList` ⇒ כל משימה שהפרומפט שלה מכיל
  `handoff-next` ⇒ `CronDelete` עם ה-ID שלה. אם אין כזו — "אין לולאה במרווח קבוע".
- **self-paced** (`/loop /handoff:handoff-next`): `ScheduleWakeup` עם `stop: true`. כך מבטלים
  התעוררות ממתינה (מתועד). אם הכלי לא זמין בסשן — אין מה לבטל.

## 3. מנעול, מונה וסיכום — פקודה אחת

```bash
node scripts/handoff.mjs stop
```

היא: רושמת "פעילות עכשיו" (כך שהפעלה מחדש מתחילה מ-2 דקות), משחררת את המנעול **רק אם הוא של
הסשן הזה**, כותבת ל-`.handoff/status` את השורה `לולאה נעצרה · HH:MM`, ומדפיסה: ריצות היום, הריצה
האחרונה, מה בתור, ופרומפט ממתין אם יש.

**למה השורה ב-`status`:** קלוד צ'אט קורא אותה לפני שהוא כותב לתור. בלעדיה הוא לא יודע שהלולאה
עצורה, וממשיך לכתוב פרומפטים שאיש לא ירים. הריצה הבאה שמתחילה (`lock`) דורסת אותה.

**מנעול של סשן אחר — לא נוגעים**, גם אם הוא נראה נטוש. ההחלטה לקחת מנעול נטוש שייכת לסשן שמתחיל
ריצה (`/handoff:handoff-next` צעד 3), לא למי שעוצר.

את הפלט מדפיסים כמות שהוא, בתוך גדר ` ```text `.
