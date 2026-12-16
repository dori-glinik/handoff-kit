# 02 · התקנה, צעד-צעד

## מה צריך לפני

| מה | איך בודקים | הערה |
|---|---|---|
| **Claude Code** | `claude --version` | טרמינל או אפליקציית הדסקטופ |
| **git** | `git --version` | |
| **Node 18 ומעלה** | `node --version` | מריץ את ה-hook ואת סקריפט הסטטיסטיקה |
| **Git Bash** (רק ב-Windows) | מגיע עם git ל-Windows | קלוד קוד ב-Windows מריץ דרכו פקודות. הסקילים עצמם מריצים רק `node` ו-`git` |
| **חשבון Claude** עם קלוד צ'אט | | לצד של הארכיטקט |

## שלב 1 — להוריד את הקיט

שים את הקיט **ליד** הפרויקטים שלך, לא בתוכם. למשל:

```
D:\Dev\handoff-kit      ← הקיט
D:\Dev\my-project       ← הפרויקט שלך
```

```
cd D:\Dev
git clone <כתובת הריפו של הקיט> handoff-kit
```

## שלב 2 — להתקין את ה-plugin בקלוד קוד

**plugin** = חבילה שמוסיפה לקלוד קוד פקודות, בודקים ו-hooks. מתקינים פעם אחת, והוא זמין בכל
הפרויקטים.

**marketplace** = "חנות" של plugins. הקיט הוא חנות קטנה עם plugin אחד. מוסיפים אותה מהתיקייה
המקומית:

```
cd D:\Dev\my-project
claude plugin marketplace add ../handoff-kit
claude plugin install handoff@handoff-kit
```

⚠️ הנתיב **חייב** להתחיל ב-`./` או `../`.

**רק לפרויקט הזה, בלי לגעת בשאר:** הוסף `--scope local` לשתי הפקודות. ההתקנה נרשמת אז
ב-`.claude/settings.local.json` של הפרויקט (שלא נכנס ל-git), והפקודות זמינות רק בו:

```
claude plugin marketplace add ../handoff-kit --scope local
claude plugin install handoff@handoff-kit --scope local
```

**לנסות בלי להתקין** (לסשן אחד בלבד):

```
claude --plugin-dir ../handoff-kit/plugin
```

## שלב 3 — להקים בפרויקט

פתח את קלוד קוד בתיקיית הפרויקט והקלד:

```
/handoff:handoff-init
```

הוא ישאל ארבע שאלות (קידומת מזהים, מודול ראשון, קובץ env, דחיפה) ואז יקים:

- `.handoff/` עם `queue/`, `done/` ו-`log.md`
- סעיף ב-`.gitignore`
- `.claude/settings.json` — רשימת **"אסור תמיד"** (נכנסת ל-git)
- `.claude/settings.local.json.proposed` — **הצעה** לרשימת "מותר בלי לשאול"
- סעיף ב-`CLAUDE.md`
- `.claude/review-rules.md` — חוקי הפרויקט לבודק (ריק — אתה ממלא)
- `scripts/handoff.mjs` — הסקריפט היחיד של המנגנון: בחירה, מנעול, פעימה, יומן, שחרור, המתנה, סטטיסטיקה

## שלב 4 — לאשר הרשאות (אתה, לא קלוד)

פתח את `.claude/settings.local.json.proposed`, קרא (ההסבר ב-[04-permissions.he.md](04-permissions.he.md)),
מחק מה שלא נוח לך, ושנה את השם ל-`.claude/settings.local.json`.

**למה אתה ולא קלוד?** כי קלוד קוד שיכול לכתוב לעצמו הרשאות — ההרשאות שלו לא שומרות על כלום.

## שלב 5 — למלא את חוקי הפרויקט

`.claude/review-rules.md`: מה **אסור** בפרויקט שלך. דוגמאות בתוך הקובץ. 5 שורות טובות עדיפות על 50.

## שלב 6 — קומיט וסשן חדש

```
git add .gitignore .claude/settings.json .claude/review-rules.md .claude/loop.md CLAUDE.md .handoff/log.md scripts/
git commit -m "handoff: הקמה"
```

**סגור את הסשן (`/exit`) ופתח חדש.** סשן פתוח לא טוען הרשאות ו-plugins שהשתנו בזמן שהוא רץ.

## שלב 7 — קלוד צ'אט

ר' [06-chat-side.he.md](06-chat-side.he.md): מעלים את `chat-skill/SKILL.md` לחשבון, ומחברים את
הצ'אט לתיקיית הפרויקט.

---

## שני חשבונות GitHub באותו מחשב

**המצב:** פרויקט אחד שלך בחשבון העבודה, ואחר בחשבון הפרטי. git שומר סיסמה **אחת** לכל אתר
(`github.com`), ולכן דוחף לפרויקט השני עם החשבון הלא נכון ונכשל ("Permission denied").

**הפתרון:** להגיד ל-git לשמור סיסמה לפי **הנתיב המלא** של הריפו, לא לפי האתר:

```
git config --global credential.https://github.com.useHttpPath true
```

**מה זה עושה:** מעכשיו `github.com/work-org/app` ו-`github.com/my-user/site` הם שני "אתרים"
מבחינת git, וכל אחד זוכר את החשבון שלו. בפעם הראשונה שתדחוף לכל ריפו — הוא ישאל איזה חשבון,
ויזכור.

**אם כבר נשמרה סיסמה לא נכונה:** ב-Windows — "Credential Manager" → "Windows Credentials" →
למחוק את השורה של `git:https://github.com`. ואז לדחוף שוב.

**לבדוק שזה עובד:**

```
git config --global --get credential.https://github.com.useHttpPath    # צריך להדפיס true
git ls-remote origin                                                    # לא צריך לשאול שוב אחרי הפעם הראשונה
```

---

## עדכון הקיט

```
cd D:\Dev\handoff-kit && git pull
claude plugin marketplace update handoff-kit
```

ואז סשן חדש.

## הסרה

```
claude plugin uninstall handoff@handoff-kit
```

התיקייה `.handoff/` והקבצים שנוצרו בפרויקט נשארים — הם שלך.
