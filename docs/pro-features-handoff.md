# Pro features still to build

The pricing page promises three Pro features that are not built yet. This note says what exists to build on and what each one needs. Branch: `pro-plan-features`.

## What already exists

- **Plan access.** `planAccess()` and `planAccessForUser()` in `src/lib/billing.ts` return `pro`, `free` (with the date it ends) or `ended`. Gate every new feature with `kind === "pro"`. Free lasts 3 months from sign-up, or from `PAID_PLANS_LAUNCH_DATE` for beta users; while paid plans are not on sale, Free never ends.
- **Server-side plan edits.** `editPlanOnServer()` in `src/lib/planServerEdit.ts` applies a ProseMirror transaction to someone's plan under a row lock and saves a revision. An open editor sees the new revision and asks the person to reload. Use it for anything that writes to a plan outside the browser.
- **Writing tasks.** `insertScheduledTask()` and `insertScheduledTasks()` in `src/lib/scheduleInsert.ts` put a task under a day, creating the day if needed, in time order. Tasks with a time start with it: `15:00 Dentist`. `taskTime()` reads it back.
- **Morning email.** `src/app/api/cron/daily-plan-email/route.ts` runs once a day at 05:00 UTC (`vercel.json`) and sends each person their plan for their own local day (`UserSettings.timeZone`).
- **Repeating tasks** (`src/lib/planRoutines.ts`) and **reply-to-add** (`src/lib/planReply.ts`, `src/app/api/webhooks/resend/route.ts`) are on Free.

## 1. Google Calendar and Outlook sync

Show each day's events on that day in the plan, and include them in the morning email and the coach's notes.

- Read-only access is enough: `calendar.events.readonly` for Google, `Calendars.Read` for Microsoft Graph.
- Google treats calendar scopes as sensitive. Real users can't connect until Google verifies the OAuth consent screen, which can take weeks, so start that early. Test users work before then.
- Outlook needs an app registration in Microsoft Entra (Azure).
- Keep the connection separate from sign-in: a "Connect calendar" button in Settings, with tokens stored per user and encrypted.
- Decide whether events are written into the plan as tasks, or shown beside the day without being part of the document. Showing them beside the day avoids writes and conflicts.

## 2. Telegram reminders

A message on Telegram at the time of each task (`15:00 Dentist` reminds at 15:00 in the person's time zone), plus the morning plan on Telegram if they want it.

- A bot from BotFather (`TELEGRAM_BOT_TOKEN`). Linking: Settings shows a `t.me/<bot>?start=<one-time code>` link; the bot's webhook matches the code to the user and stores their chat id.
- **Scheduling is the hard part.** Vercel Hobby crons run once a day, so they can't send a reminder at 15:00. Either move to Vercel Pro (crons can run every minute) or use Vercel Queues with delayed messages, enqueuing each reminder when the plan saves.
- When a task is ticked off, moved or deleted before its time, its reminder must not fire.

## 3. Choose your email time

Pro picks the hour the morning email arrives, in their time zone.

- Store an hour (0 to 23) in `UserSettings`; Free stays on the default.
- This needs the same thing as reminders: a cron that runs at least hourly (Vercel Pro), sending to the people whose local hour has come. `dailyPlanEmailSentDay` already stops a second email on the same day.
- Build it together with Telegram reminders, since both need the more frequent schedule.

## Before release

- Update the billing panel copy (`src/components/settings/BillingPanel.tsx`) to list what Pro includes once these work.
- The pricing design lists all three features under Pro.
