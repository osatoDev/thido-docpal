// @vitest-environment happy-dom
import { Editor, type JSONContent } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { getEditorExtensions } from "@/lib/editorExtensions";
import {
  monthGridDays,
  readPlanCalendar,
  splitTaskTime,
  startOfWeek,
  weekLabel,
} from "@/lib/planCalendar";
import { moveTaskToDay } from "@/lib/scheduleInsert";

const editors: Editor[] = [];
function make(content: JSONContent[]) {
  const editor = new Editor({ element: document.createElement("div"), extensions: getEditorExtensions(), content: { type: "doc", content } });
  editors.push(editor);
  return editor;
}
afterEach(() => editors.splice(0).forEach(editor => editor.destroy()));

const text = (value: string) => ({ type: "text", text: value });
const day = (date: string, note = ""): JSONContent => ({ type: "dayHeader", attrs: { date }, content: note ? [text(note)] : [] });
const task = (line: string, checked = false, subtasks: JSONContent[] = [], attrs: Record<string, unknown> = {}): JSONContent => ({
  type: "taskItem",
  attrs: { checked, ...attrs },
  content: [{ type: "paragraph", content: [text(line)] }, ...(subtasks.length ? [{ type: "taskList", content: subtasks }] : [])],
});
const list = (...items: JSONContent[]): JSONContent => ({ type: "taskList", content: items });

describe("reading the plan as a calendar", () => {
  it("puts each task on its day, timed tasks first in time order", () => {
    const editor = make([
      day("2026-12-07", "Leipzig"),
      list(task("Respond to Dine", true), task("21:00 United v LEJ"), task("06:00 Head to Leipzig")),
      day("2026-12-08"),
      list(task("Launder sheets")),
    ]);
    const { days } = readPlanCalendar(editor.state.doc);
    const monday = days.get("2026-12-07")!;
    expect(monday.note).toBe("Leipzig");
    expect(monday.tasks.map(item => [item.time, item.text, item.checked])).toEqual([
      ["06:00", "Head to Leipzig", false],
      ["21:00", "United v LEJ", false],
      [null, "Respond to Dine", true],
    ]);
    expect(days.get("2026-12-08")!.tasks.map(item => item.text)).toEqual(["Launder sheets"]);
  });

  it("counts subtasks and keeps them off the day itself", () => {
    const editor = make([
      day("2026-12-07"),
      list(task("Put stuff for sale", false, [task("Washer", true), task("Sofa"), task("Desk")])),
    ]);
    const [item] = readPlanCalendar(editor.state.doc).days.get("2026-12-07")!.tasks;
    expect(item.text).toBe("Put stuff for sale");
    expect(item.subtasks).toEqual({ done: 1, total: 3 });
  });

  it("keeps project tasks off every day, and merges a day written twice", () => {
    const editor = make([
      day("2026-12-07"),
      list(task("First")),
      { type: "projectHeader", content: [text("Home move")] },
      list(task("Book movers")),
      day("2026-12-07"),
      list(task("Second")),
    ]);
    const { days, projects } = readPlanCalendar(editor.state.doc);
    expect(days.get("2026-12-07")!.tasks.map(item => item.text)).toEqual(["First", "Second"]);
    expect(projects).toEqual([expect.objectContaining({ name: "Home move", tasks: [expect.objectContaining({ text: "Book movers" })] })]);
  });

  it("marks repeating tasks", () => {
    const editor = make([day("2026-12-07"), list(task("2 push-ups", false, [], { routine: "r1" }))]);
    expect(readPlanCalendar(editor.state.doc).days.get("2026-12-07")!.tasks[0].repeats).toBe(true);
  });

  it("gives positions the editor can tick and move", () => {
    const editor = make([day("2026-12-07"), list(task("Book trip"), task("Call the landlord"))]);
    const [, landlord] = readPlanCalendar(editor.state.doc).days.get("2026-12-07")!.tasks;
    expect(editor.state.doc.nodeAt(landlord.position)?.firstChild?.textContent).toBe("Call the landlord");
    editor.view.dispatch(moveTaskToDay(editor.state, landlord.position, "2026-12-09")!);
    const { days } = readPlanCalendar(editor.state.doc);
    expect(days.get("2026-12-07")!.tasks.map(item => item.text)).toEqual(["Book trip"]);
    expect(days.get("2026-12-09")!.tasks.map(item => item.text)).toEqual(["Call the landlord"]);
  });
});

describe("task times", () => {
  it("reads HH:MM and HHMM: but not a bare number, which may be a date", () => {
    expect(splitTaskTime("15:00 Dentist")).toEqual({ time: "15:00", text: "Dentist" });
    expect(splitTaskTime("1730: NLD")).toEqual({ time: "17:30", text: "NLD" });
    expect(splitTaskTime("11: day off for Stuttgart")).toEqual({ time: null, text: "11: day off for Stuttgart" });
    expect(splitTaskTime("2 push-ups")).toEqual({ time: null, text: "2 push-ups" });
  });
});

describe("calendar dates", () => {
  it("starts weeks on Monday", () => {
    expect(startOfWeek("2026-12-06")).toBe("2026-11-30");
    expect(startOfWeek("2026-12-07")).toBe("2026-12-07");
  });

  it("covers the month in whole weeks", () => {
    const days = monthGridDays("2026-12-15");
    expect(days[0]).toBe("2026-11-30");
    expect(days.at(-1)).toBe("2027-01-03");
    expect(days).toHaveLength(35);
  });

  it("labels weeks across months and years", () => {
    expect(weekLabel("2026-12-09")).toBe("Dec 7 to 13, 2026");
    expect(weekLabel("2026-12-02")).toBe("Nov 30 to Dec 6, 2026");
    expect(weekLabel("2026-12-30")).toBe("Dec 28, 2026 to Jan 3, 2027");
  });
});
