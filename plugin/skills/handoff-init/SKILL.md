---
name: handoff-init
description: Set up the handoff mechanism (Claude Chat writes prompts to a queue, Claude Code runs them, a reviewer checks the diff) in the current repository — .handoff/ folders and log, .gitignore, deny rules, a proposed allow list, a CLAUDE.md section, review rules, and the handoff script (scripts/handoff.mjs). Also re-run it to update an existing setup after the plugin was updated. Use when the user runs /handoff:handoff-init or asks to install or set up the handoff workflow in this repo.
argument-hint: "[PREFIX] [first-module] [push=yes|no] [env=yes|no]"
disable-model-invocation: true
---

# `/handoff:handoff-init` — הקמת ה-handoff בריפו הזה

אתה מקים את מנגנון ה-handoff בריפו הנוכחי. ההקמה עצמה נעשית בסקריפט אחד (`init.mjs`, באותה
תיקייה כמו הקובץ הזה) — כדי שהתוצאה תהיה זהה בכל פעם, ושהרצה שנייה לא תכפיל כלום.

## 1. ארבע שאלות

אם הארגומנטים (`$ARGUMENTS`) כבר נותנים את התשובות — למשל `KS setup push=no env=yes` — אל
תשאל. אחרת, שאל ב-`AskUserQuestion`, בעברית פשוטה, ולכל שאלה משפט "למה זה חשוב":

1. **קידומת מזהים** (למשל `KS`). אות גדולה באנגלית ועד 5 תווים נוספים.
   *למה:* כל פרומפט מקבל מזהה (`KS-01`, `KS-02`…). היומן והתור מסודרים לפיו.
2. **שם המודול הראשון** (למשל `setup`). מילה אחת.
   *למה:* ביומן, כל ריצה משויכת למודול — כך רואים כמה זמן הלך על כל חלק בפרויקט.
3. **האם יש קובץ `.env*` שסקריפטים צריכים?** (כן/לא)
   *למה:* קובץ כזה מכיל סודות. לא ניתן לקלוד הרשאה כללית לקרוא אותו — ר' שלב 3.
4. **האם הפרויקט דוחף ל-`origin main`, ושקלוד יוכל לדחוף בלי לשאול כשהפרומפט מבקש?** (כן/לא)
   *למה:* "כן" מוסיף הרשאה ל-`git push origin main` בלבד. דחיפה בכוח חסומה תמיד.

## 2. הרץ את הסקריפט

הנתיב: התיקייה שמופיעה בשורה "Base directory for this skill" בראש ההודעה הזאת, ועוד `init.mjs`.

```bash
node "<Base directory>/init.mjs" --prefix KS --module setup --push no --env no
```

מתיקיית השורש של הריפו (איפה שיש `.git`). הדפס את הפלט כמות שהוא.

**בהקמה הראשונה בלבד** (לא היה `.handoff/log.md` לפני ההרצה), **הסקריפט מקמט בעצמו את קובצי
ההקמה** — בשמם, עם `-f` למה שכלל ignore מסתיר, ו**אף פעם לא**
`.claude/settings.local.json` או ההצעה. `git commit -- <קבצים>` מקמט רק אותם: מה שהמשתמש כבר הכין
לקומיט נשאר כמו שהוא. המשתמש לא רוצה קומיט? `--commit no`. **בהרצה חוזרת (עדכון) — אין קומיט:**
הסקריפט מדפיס אילו קבצים השתנו ואת הפקודה לקמט אותם, כי ב-`CLAUDE.md` וב-`package.json` יכולה
להיות עבודה של המשתמש שעוד לא קומטה.

קלוד קוד ישאל את המשתמש לפני הפקודה הזו — היא רצה פעם אחת, לפני שיש הרשאות. זה בסדר.

**עדכון של התקנה קיימת** (אחרי עדכון ה-plugin): אותה פקודה, עם אותן תשובות. היא לא מכפילה כלום,
ו**תמיד** מרעננת את `scripts/handoff.mjs` לגרסה של ה-plugin — הוא קובץ של הקיט, לא של הפרויקט.
סקריפטים ישנים של הקיט (`scripts/handoff-stats.mjs`, `scripts/handoff-delay.mjs`, `scripts/lib/`)
לא נמחקים — הסקריפט מדפיס אותם, והמשתמש מחליט.

## 3. הרשאות — המשתמש מחליט, לא אתה

הסקריפט **לא** כותב `.claude/settings.local.json`. הוא כותב **הצעה**:
`.claude/settings.local.json.proposed`.

הסבר למשתמש, במילים האלה בערך:

> קלוד קוד לא מרחיב הרשאות לעצמו. אם הוא היה יכול לכתוב לעצמו "מותר לך הכול", ההרשאות לא היו
> שומרות על כלום. לכן כתבתי הצעה, ואתה מחליט:
> 1. פתח את `.claude/settings.local.json.proposed` וקרא. ההסבר לכל שורה — ב-`docs/04-permissions.he.md` בקיט.
> 2. מחק שורות שאתה לא רוצה.
> 3. שנה את שם הקובץ ל-`.claude/settings.local.json` (בלי `.proposed`).
>
> בלי הקובץ הזה הכול עובד — רק שקלוד ישאל אותך לפני כל פקודה.

**אם `.claude/settings.local.json` כבר קיים** (הסקריפט מדפיס אזהרה — למשל אחרי התקנה עם
`--scope local`): לא לשנות שם, כי זה ידרוס אותו. במקום זה — להעתיק רק את הבלוק `"permissions"`
מההצעה לתוך הקובץ הקיים.

**בעדכון מגרסה ישנה (לפני 1.3.0):** רשימת ה-allow קטנה — את `echo`, `printf`, `cat`, `mv`,
`rm .handoff/lock` ודומיהם כבר לא צריך. להחליף את הבלוק `"permissions"` הקיים בזה שבהצעה.

**אל תשנה את שם הקובץ בעצמך, ואל תעתיק אותו.**

אם ענו "כן" על קובץ env — הסבר שלא נוספה הרשאה כללית ל-`dotenv`: הרשאה כזו הייתה מאפשרת לכל
סקריפט לקרוא את הסודות. במקום זה — לעטוף כל סקריפט שצריך אותם ב-`package.json` ולהריץ
`npm run <שם>`, שכבר מותר. ורשימת ה-deny חוסמת לקלוד לקרוא קובצי `.env*` בעצמו.

## 4. חוקי הפרויקט — טיוטה, לא קובץ ריק

הסקריפט ממלא את `.claude/review-rules.md` ב**טיוטה** מתוך `CLAUDE.md` של הפרויקט: שורות שנשמעות
כמו כלל ("לעולם לא", "אסור", "never", "must"…), עד 20. אין `CLAUDE.md` או אין בו כללים — נשארת
התבנית. קובץ שהמשתמש כבר ערך — לא נוגעים בו.

בקש מהמשתמש לעבור על הטיוטה: למחוק מה שאינו כלל, ולהעביר כל כלל לסעיף הנכון (critical / warning).
ה-reviewer קורא את הקובץ בסוף כל ריצה.

## 5. "מה עכשיו" — שלושה צעדים, מהסקריפט

הסקריפט מסיים בהודעה של **שלושה צעדים בלבד** (הרשאות · סשן חדש · `/loop /handoff:handoff-next`),
ואם יש קובץ `settings.local.json` קיים — משפט על מיזוג במקום שינוי שם. הדפס אותה כמות שהיא,
ואל תוסיף צעדים.

את הסקיל של קלוד צ'אט מתקינים **פעם אחת לחשבון**, לא לכל פרויקט — ר' `docs/06-chat-side.he.md` בקיט.
