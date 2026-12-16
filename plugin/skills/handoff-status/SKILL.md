---
name: handoff-status
description: Read-only snapshot of the handoff channel — loop, session lock, heartbeat status, prompt queue, last run from the log, and working-tree size. Use when the user runs /handoff:handoff-status, or asks whether a handoff run is alive, stuck, waiting for approval, which prompts are queued, or whether another session holds the lock. Never changes anything.
---

# `/handoff:handoff-status` — מה קורה ב-handoff עכשיו

**קריאה בלבד.** לא כותב, לא מוחק, לא מעדכן את `status`, לא נוגע ביומן. מריץ פקודה אחת ומדפיס
את הפלט שלה כמות שהוא (בתוך גדר ` ```text `), ואחריו שורה אחת של פרשנות אם יש משהו חריג:
מנעול חי של סשן אחר, פעימה ישנה מ-10 דקות, או "ממתין לאישור".

```bash
node scripts/handoff.mjs status
```

אם `scripts/handoff.mjs` לא קיים — "הקיט לא הותקן בריפו הזה, הרץ `/handoff:handoff-init`".

**פענוח:**
- `מנעול … סשן אחר … חי` — יש סשן ישן עם לולאה. לסגור אותו (`/exit`) לפני שמפעילים לולאה כאן.
- `סטטוס: … ממתין לאישור: …` — הריצה עומדת על דיאלוג הרשאה בטרמינל של הסשן שמחזיק את המנעול.
  מישהו צריך ללחוץ שם "אשר" או "דחה".
- פעימה ישנה מ-10 דקות בלי "ממתין לאישור" — כנראה תקוע. לפתוח את הסשן ולהסתכל.
- `לולאה: לא ניתן לדעת מבחוץ` — נכון תמיד: `/loop` חי רק בזיכרון הסשן שהפעיל אותו.
