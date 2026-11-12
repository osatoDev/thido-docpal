import { describe, expect, it } from "vitest";
import {
  coachNotesDue,
  dailyPlanSummary,
  localDay,
  planContextText,
  previousDay,
  weeklyReviewDue,
  weekSummary,
} from "@/lib/dailyPlanEmail";

const text = (value: string) => ({ type: "text", text: value });
const paragraph = (value: string) => ({ type: "paragraph", content: [text(value)] });
const day = (date: string, note = "") => ({ type: "dayHeader", attrs: { date }, content: note ? [text(note)] : [] });
const task = (value: string, checked = false, ...children: object[]) => ({
  type: "taskItem",
  attrs: { checked },
  content: [paragraph(value), ...(children.length ? [{ type: "taskList", content: children }] : [])],
});
const tasks = (...items: object[]) => ({ type: "taskList", content: items });

describe("daily plan email days", () => {
  it("uses the person's own calendar day", () => {
    const now = new Date("2026-11-08T05:20:00Z");
    expect(localDay(now, "Europe/Berlin")).toBe("2026-11-08");
    expect(localDay(now, "America/New_York")).toBe("2026-11-08");
    expect(localDay(now, "America/Los_Angeles")).toBe("2026-11-07");
    expect(localDay(now, "Not/AZone")).toBe("2026-11-08");
    expect(localDay(now, null)).toBe("2026-11-08");
  });

  it("steps back a day across months and years", () => {
    expect(previousDay("2026-12-01")).toBe("2026-11-30");
    expect(previousDay("2027-01-01")).toBe("2026-12-31");
  });
});

describe("coach notes by plan", () => {
  const monday = "2026-11-16";
  const tuesday = "2026-11-17";

  it("sends notes every day to everyone while paid plans are not on sale", () => {
    expect(coachNotesDue({ day: tuesday, paid: false, paidPlansLive: false })).toBe(true);
  });

  it("sends Free notes on Mondays only once paid plans are on sale", () => {
    expect(coachNotesDue({ day: monday, paid: false, paidPlansLive: true })).toBe(true);
    expect(coachNotesDue({ day: tuesday, paid: false, paidPlansLive: true })).toBe(false);
  });

  it("sends Pro notes every day", () => {
    expect(coachNotesDue({ day: tuesday, paid: true, paidPlansLive: true })).toBe(true);
  });
});

describe("weekly review", () => {
  const sunday = "2026-11-15";

  it("comes on Sundays, for Pro or for everyone while paid plans are not on sale", () => {
    expect(weeklyReviewDue({ day: sunday, paid: true, paidPlansLive: true })).toBe(true);
    expect(weeklyReviewDue({ day: sunday, paid: false, paidPlansLive: false })).toBe(true);
    expect(weeklyReviewDue({ day: sunday, paid: false, paidPlansLive: true })).toBe(false);
    expect(weeklyReviewDue({ day: "2026-11-16", paid: true, paidPlansLive: true })).toBe(false);
  });

  it("lists done and open tasks from the seven days before today only", () => {
    const content = {
      type: "doc",
      content: [
        day("2026-11-07"), tasks(task("Too early", true)),
        day("2026-11-08"), tasks(task("Gym", true), task("Order boxes", false, task("Measure hall", true))),
        day("2026-11-12"), tasks(task("Call the landlord")),
        { type: "projectHeader", content: [text("Home move")] }, tasks(task("Book movers")),
        day("2026-11-14"), tasks(task("Groceries", true)),
        day("2026-11-15"), tasks(task("Today's task", true)),
      ],
    };
    expect(weekSummary(content, sunday)).toEqual({
      from: "2026-11-08",
      to: "2026-11-14",
      done: [
        { text: "Gym", day: "2026-11-08" },
        { text: "Measure hall", day: "2026-11-08" },
        { text: "Groceries", day: "2026-11-14" },
      ],
      open: [
        { text: "Order boxes", day: "2026-11-08" },
        { text: "Call the landlord", day: "2026-11-12" },
      ],
    });
  });
});

describe("daily plan summary", () => {
  const content = {
    type: "doc",
    content: [
      day("2026-11-07"),
      tasks(task("19:30 Dinner", true), task("Prep interview", false, task("Read site", true), task("Questions"))),
      paragraph("Felt good"),
      day("2026-11-08", "Sunday"),
      tasks(task("10:30 Oatmeal"), task("Park car", true)),
      { type: "bulletList", content: [{ type: "listItem", content: [paragraph("Bring charger")] }] },
      day("2026-11-09"),
      tasks(task("Monday thing")),
      day("2026-11-08"),
      tasks(task("15:00 Sunderland v Chelsea")),
    ],
  };

  it("lists today's lines, including a second header for the same day", () => {
    expect(dailyPlanSummary(content, "2026-11-08").today).toEqual([
      { text: "Sunday", checked: null, depth: 0 },
      { text: "10:30 Oatmeal", checked: false, depth: 0 },
      { text: "Park car", checked: true, depth: 0 },
      { text: "Bring charger", checked: null, depth: 0 },
      { text: "15:00 Sunderland v Chelsea", checked: false, depth: 0 },
    ]);
  });

  it("lists only what was ticked off yesterday, subtasks included", () => {
    expect(dailyPlanSummary(content, "2026-11-08").doneYesterday).toEqual([
      { text: "19:30 Dinner", checked: true, depth: 0 },
      { text: "Read site", checked: true, depth: 0 },
    ]);
  });

  it("copes with an empty or missing plan", () => {
    expect(dailyPlanSummary(null, "2026-11-08")).toEqual({ today: [], doneYesterday: [] });
    expect(dailyPlanSummary(content, "2026-12-25")).toEqual({ today: [], doneYesterday: [] });
  });
});

describe("whole plan as AI context", () => {
  it("lists every day in order with its place in time, then projects", () => {
    const content = {
      type: "doc",
      content: [
        day("2026-11-12"),
        tasks(task("Dentist")),
        day("2026-11-09", "busy"),
        tasks(task("Call landlord")),
        day("2026-11-10"),
        tasks(task("Gym", true), task("Report", false, task("Draft", true))),
        { type: "projectHeader", content: [text("Home move")] },
        tasks(task("Order boxes"), task("Book movers", true)),
        { type: "documentPreferences", attrs: {} },
      ],
    };
    expect(planContextText(content, "2026-11-11")).toBe([
      "Day 2026-11-09 (Monday, past):\n  - Note: busy\n  [ ] Call landlord",
      "Day 2026-11-10 (Tuesday, yesterday):\n  [x] Gym\n  [ ] Report\n    [x] Draft",
      "Day 2026-11-11 (Wednesday, today):\n  (nothing listed)",
      "Day 2026-11-12 (Thursday, upcoming):\n  [ ] Dentist",
      "Project \"Home move\" (no day):\n  [ ] Order boxes\n  [x] Book movers",
    ].join("\n\n"));
  });

  it("keeps notes written before the first day", () => {
    expect(planContextText({ type: "doc", content: [paragraph("Goals: run a 10k")] }, "2026-11-11"))
      .toBe("Notes outside any day:\n  - Goals: run a 10k\n\nDay 2026-11-11 (Wednesday, today):\n  (nothing listed)");
  });
});
