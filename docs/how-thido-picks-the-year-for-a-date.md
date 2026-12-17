# How thido picks the year when you type "January 4"

## What used to happen

All date guessing goes through `guessDay(text, reference)` in
[src/lib/documentDays.ts](../src/lib/documentDays.ts). `reference` defaults to
`todayDay()`, which is today's date on your computer (2026-12-17 right now).

When the text has a month and a day but no year, the year comes straight from
`reference`:

```ts
add(Number(match[3] || reference.slice(0, 4)), monthIndex, Number(day));
//          ^ year you typed   ^ otherwise: the current year
```

So "January 4" became `2026-01-04`, a date almost a year in the past. thido
never asked whether the date had already passed. The same rule applied to:

- numeric dates without a year, such as `13/1` or `13.01` (same file, the
  `d/m` branch);
- tasks you add by replying to the morning plan email: `parseReplyLine` in
  [src/lib/planReply.ts](../src/lib/planReply.ts) passes "January 4" to
  `guessDay` with the email's "today" as the reference, so it also lands in 2026.

It was easy to miss because the day header only showed `Jan 4 Sun`-style text
(`formatDay` dropped the year), so a 2026 date and a 2027 date looked almost the same
apart from the weekday.

## Ways to be exact

1. **Type the year.** "January 4, 2027", "4 January 2027" or "2027-01-04" are
   all read exactly, with no guessing.
2. **Use the date picker.** If you turn a line into a day header and no date is
   guessed, the Day dialog opens with a normal date input where you choose the
   year yourself. You can also use it to fix a header that got the wrong year.

## How it works now (fixed)

When the year is missing, `guessDay` now picks the **next time that month and
day comes round**, with a 60-day grace window (`YEARLESS_GRACE_DAYS`) for dates
that passed recently. With today as 2026-12-17:

| You type | Read as | Why |
| --- | --- | --- |
| January 4 | 2027-01-04 | Jan 4, 2026 is long past |
| Dec 15 | 2026-12-15 | Only two days ago, within the grace window |
| Oct 20 | 2026-10-20 | 58 days ago, still within the window |
| Oct 15 | 2027-10-15 | 63 days ago, outside the window |
| January 4, 2026 | 2026-01-04 | A typed year is always used as written |

This covers month names ("January 4", "4 Jan"), unambiguous numeric dates
("13/1") and email replies, since they all go through `guessDay`.

Day labels now show the year when it is not the current year, for example
`Jan 4 Mon, 2027`, so a date in another year is visible at a glance in the
document, the outline and the plan emails.
