# 02 · התקנה, צעד-צעד

## מה צריך לפני

| מה | איך בודקים | הערה |
|---|---|---|
| **Claude Code** | `claude --version` | טרמינל או אפליקציית הדסקטופ |
| **git** | `git --version` | |
| **Node 18 ומעלה** | `node --version` | מריץ את ה-hook ואת סקריפט הסטטיסטיקה |
| **Git Bash** (רק ב-Windows) | מגיע עם git ל-Windows | קלוד קוד ב-Windows מריץ דרכו פקודות. הסקילים עצמם מריצים רק `node` ו-`git` |
| **חשבון Claude** עם קלוד צ'אט | | לצד של הארכיטקט |

## שני סוגי צעדים: פעם אחת למחשב, פעם אחת לכל פרויקט

| מה | כמה פעמים | איפה |
|---|---|---|
| **התקנת ה-plugin** (שלב 1) | **פעם אחת למחשב** | בכל טרמינל, מכל תיקייה |
| **`/handoff:handoff-init`** (שלב 2 והלאה) | **פעם אחת לכל פרויקט** | בתוך הפרויקט |

**דוגמה:** שלושה פרויקטים ב-`D:\Dev` = התקנה אחת + שלוש הרצות של init, עם שלוש קידומות שונות
(למשל `KS`, `AB`, `WEB`). ההתקנה היא מה שנותן את הפקודות; init הוא מה שיוצר בפרויקט את
`.handoff/`, את ההגדרות ואת הקידומת שלו.

## שלב 1 — להתקין את ה-plugin (פעם אחת למחשב)

**plugin** = חבילה שמוסיפה לקלוד קוד פקודות, בודקים ו-hooks.
**marketplace** = "חנות" של plugins. הקיט הוא חנות קטנה עם plugin אחד, והיא יושבת ב-GitHub.

```
claude plugin marketplace add dori-glinik/handoff-kit
claude plugin install handoff@handoff-kit
```

**מה קורה כאן:** הפקודה הראשונה מושכת את הקיט מ-GitHub למטמון של קלוד קוד במחשב
(`~/.claude/plugins`) — **לא** לתיקיית הפרויקט. השנייה מתקינה אותו. לא צריך `git clone`, לא צריך
תיקייה של הקיט, ולא צריך חשבון GitHub (הריפו ציבורי).

**התקנה למשתמש (ברירת המחדל):** ה-plugin זמין בכל פרויקט במחשב הזה, בכל נתיב.
(יש גם `--scope project` — נרשם ב-`.claude/settings.json` של הפרויקט ונכנס ל-git, כך שכל מי
שעובד על הריפו מקבל אותו — ו-`--scope local`, לפרויקט אחד ולך בלבד. בדרך כלל לא צריך.)

## שלב 2 — להקים בפרויקט (פעם אחת לכל פרויקט)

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

## שלב 3 — לאשר הרשאות (אתה, לא קלוד)

פתח את `.claude/settings.local.json.proposed`, קרא (ההסבר ב-[04-permissions.he.md](04-permissions.he.md)),
מחק מה שלא נוח לך, ושנה את השם ל-`.claude/settings.local.json`.

**למה אתה ולא קלוד?** כי קלוד קוד שיכול לכתוב לעצמו הרשאות — ההרשאות שלו לא שומרות על כלום.

## שלב 4 — למלא את חוקי הפרויקט

`.claude/review-rules.md`: מה **אסור** בפרויקט שלך. דוגמאות בתוך הקובץ. 5 שורות טובות עדיפות על 50.

## שלב 5 — קומיט וסשן חדש

```
git add .gitignore .claude/settings.json .claude/review-rules.md .claude/loop.md CLAUDE.md .handoff/log.md scripts/
git commit -m "handoff: הקמה"
```

**סגור את הסשן (`/exit`) ופתח חדש.** סשן פתוח לא טוען הרשאות ו-plugins שהשתנו בזמן שהוא רץ.

## שלב 6 — קלוד צ'אט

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
claude plugin update handoff@handoff-kit
```

ואז `/reload-plugins` בסשן פתוח (או סשן חדש), ו-**`/handoff:handoff-init` שוב בכל פרויקט** — הוא
מרענן את `scripts/handoff.mjs` ואת שאר קובצי הקיט לגרסה החדשה (עם גיבוי `.bak` למה שנדרס).

**עדכון אוטומטי כבוי.** ל-marketplace שאינו של Anthropic, קלוד קוד לא מעדכן לבד — רק כשמריצים
את הפקודה. וגם אז, רק אם הגרסה בקיט עלתה.

---

## למפתחי הקיט — התקנה מעותק מקומי

מי שעורך את הקיט עצמו מוסיף את ה-marketplace מהתיקייה המקומית במקום מ-GitHub. כך ה-plugin נטען
ישירות מהתיקייה, ושינוי בקיט נראה בלי לדחוף:

```
claude plugin marketplace add ../handoff-kit
claude plugin install handoff@handoff-kit
```

⚠️ הנתיב **חייב** להתחיל ב-`./` או `../`.

לנסות לסשן אחד בלי להתקין: `claude --plugin-dir ../handoff-kit/plugin`.

## הסרה

```
claude plugin uninstall handoff@handoff-kit
```

התיקייה `.handoff/` והקבצים שנוצרו בפרויקט נשארים — הם שלך.
