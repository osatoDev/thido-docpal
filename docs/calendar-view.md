# Viewing the plan as a calendar

## Where it is today

The calendar view is committed on the `pro-plan-features` branch (`4de28cd`), not on `main`. Production deploys `main`, so it is **not on thido.ai yet**. To see it now you need one of these:

- **A Vercel preview.** Push the branch (`git push -u origin pro-plan-features`). Vercel builds a preview deployment for it, and the preview URL is shown on the pull request or in the Vercel dashboard. Check which database the preview environment uses first: if it is the production database, the preview edits your real plan.
- **Locally.** Run `npm run dev` and open http://localhost:3000/plan. The `.env` in this repo points at the production Neon database, so point `DATABASE_URL` at a Neon branch or a local Postgres first if you don't want to edit your real plan.
- **After merging to `main`.** Once the branch is merged and deployed, it is on thido.ai for everyone.

## Switching views

Open your plan (`/plan`). Above the formatting toolbar there is a three-way switch:

- **List**: the plan as you know it, the editable document.
- **Week**: seven columns, Monday to Sunday.
- **Month**: the month as a grid.

Thido remembers the last view you picked in this browser, and the address shows it, so these links open a view directly:

- `/plan?view=week`
- `/plan?view=month`
- `/plan` (or `/plan?view=list`)

In Week and Month, **Today** jumps back to the current week or month, the arrows step back and forward, and **Not on a day** shows or hides the panel of open project tasks.

## What you can do in Week and Month

- **Tick a task** with its checkbox.
- **Move a task** by dragging it onto another day. This works from the week, the month and the "Not on a day" panel. Or use the small calendar button on a task, which opens the usual "Move to another day" dialog.
- **Add a task** with "Add task" at the bottom of a day. Start it with a time (`15:00 Dentist`) and it sorts by time.
- **Open a task in the list** by clicking its text. Thido switches to List and puts the cursor on it.
- In Month, **click a date or "+N more"** to open that week.

Every change is an ordinary edit to the same plan, so it saves, syncs and undoes like any edit in the list.

## Times

A task shows a time when it starts with `HH:MM` (`15:00 Dentist`) or `HHMM:` (`1730: NLD`). Shorter forms like `06:` or `11:` stay as plain text, because the same style is also used for dates (`11: day off for Stuttgart`).
