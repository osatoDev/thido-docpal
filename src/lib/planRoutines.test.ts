// @vitest-environment happy-dom
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { getEditorExtensions } from "@/lib/editorExtensions";
import { readDays } from "@/lib/documentDays";
import { dailyPlanSummary } from "@/lib/dailyPlanEmail";
import { fillRoutines, readRoutines, routineLabel, routineOnDay, setRoutine, stopRoutine } from "@/lib/planRoutines";

const TODAY = "2026-11-16"; // A Monday.
const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach(editor => editor.destroy()));

function task(text: string, checked = false) {
  return { type: "taskItem", attrs: { checked }, content: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

function make() {
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: getEditorExtensions(),
    content: { type: "doc", content: [
      { type: "dayHeader", attrs: { date: TODAY } },
      { type: "taskList", content: [task("07:00 Gym"), task("Call the landlord")] },
    ] },
  });
  editors.push(editor);
  return editor;
}

/** Position of the first task item whose text is `text`. */
function taskPos(editor: Editor, text: string) {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found === -1 && node.type.name === "taskItem" && node.firstChild?.textContent === text) found = pos;
  });
  return found;
}

/** Day -> task texts, in plan order. */
function plan(editor: Editor) {
  const json = editor.getJSON();
  return Object.fromEntries(readDays(editor.state.doc).map(day => [day.date, dailyPlanSummary(json, day.date).today.map(line => line.text)]));
}

function run(editor: Editor, tr: ReturnType<typeof setRoutine>) {
  expect(tr).not.toBeNull();
  editor.view.dispatch(tr!);
}

describe("routine schedules", () => {
  it("matches days by rule from the start day on", () => {
    const weekly = { rule: "weekly" as const, days: [1, 4], start: TODAY };
    expect(routineOnDay(weekly, "2026-11-19")).toBe(true);
    expect(routineOnDay(weekly, "2026-11-18")).toBe(false);
    expect(routineOnDay(weekly, "2026-11-12")).toBe(false);
    expect(routineOnDay({ rule: "weekdays", days: [], start: TODAY }, "2026-11-21")).toBe(false);
  });

  it("names schedules the way people say them", () => {
    expect(routineLabel({ rule: "daily", days: [] })).toBe("Every day");
    expect(routineLabel({ rule: "weekdays", days: [] })).toBe("Every weekday");
    expect(routineLabel({ rule: "weekly", days: [1, 4] })).toBe("Mondays and Thursdays");
  });
});

describe("repeating tasks", () => {
  it("writes the task onto each matching day a week ahead, in time order", () => {
    const editor = make();
    run(editor, setRoutine(editor.state, taskPos(editor, "07:00 Gym"), { rule: "weekly", days: [1, 3, 5] }, TODAY));
    expect(plan(editor)).toEqual({
      "2026-11-16": ["07:00 Gym", "Call the landlord"],
      "2026-11-18": ["07:00 Gym"],
      "2026-11-20": ["07:00 Gym"],
    });
    expect(readRoutines(editor.state.doc)).toMatchObject([{ text: "07:00 Gym", rule: "weekly", days: [1, 3, 5], start: TODAY, through: "2026-11-22" }]);
  });

  it("tops up later without bringing back a deleted day", () => {
    const editor = make();
    run(editor, setRoutine(editor.state, taskPos(editor, "Call the landlord"), { rule: "daily", days: [] }, TODAY));
    // Skip Tuesday by deleting its copy.
    let tuesdayPos = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "dayHeader" && node.attrs.date === "2026-11-17") tuesdayPos = pos;
    });
    const header = editor.state.doc.nodeAt(tuesdayPos)!;
    const list = editor.state.doc.nodeAt(tuesdayPos + header.nodeSize)!;
    editor.view.dispatch(editor.state.tr.delete(tuesdayPos + header.nodeSize, tuesdayPos + header.nodeSize + list.nodeSize));
    expect(fillRoutines(editor.state, TODAY)).toBeNull();
    // Two days later the week ahead grows by two days; Tuesday stays skipped.
    run(editor, fillRoutines(editor.state, "2026-11-18"));
    const days = plan(editor);
    expect(days["2026-11-17"]).toEqual([]);
    expect(days["2026-11-23"]).toEqual(["Call the landlord"]);
    expect(days["2026-11-24"]).toEqual(["Call the landlord"]);
    expect(Object.keys(days).at(-1)).toBe("2026-11-24");
  });

  it("rewrites later open copies when the schedule changes, keeping done ones", () => {
    const editor = make();
    run(editor, setRoutine(editor.state, taskPos(editor, "07:00 Gym"), { rule: "daily", days: [] }, TODAY));
    run(editor, setRoutine(editor.state, taskPos(editor, "07:00 Gym"), { rule: "weekly", days: [1, 4] }, TODAY));
    const days = plan(editor);
    expect(days["2026-11-19"]).toEqual(["07:00 Gym"]);
    expect(days["2026-11-17"]).toBeUndefined();
    expect(days["2026-11-18"]).toBeUndefined();
    expect(readRoutines(editor.state.doc)).toHaveLength(1);
  });

  it("stops repeating: later open copies go, the task itself stays", () => {
    const editor = make();
    run(editor, setRoutine(editor.state, taskPos(editor, "07:00 Gym"), { rule: "weekdays", days: [] }, TODAY));
    run(editor, stopRoutine(editor.state, taskPos(editor, "07:00 Gym")));
    expect(plan(editor)).toEqual({ "2026-11-16": ["07:00 Gym", "Call the landlord"] });
    expect(readRoutines(editor.state.doc)).toEqual([]);
    expect(editor.state.doc.nodeAt(taskPos(editor, "07:00 Gym"))?.attrs.routine).toBeNull();
  });

  it("needs the task to be on a day", () => {
    const editor = new Editor({
      element: document.createElement("div"),
      extensions: getEditorExtensions(),
      content: { type: "doc", content: [{ type: "projectHeader", content: [{ type: "text", text: "Home move" }] }, { type: "taskList", content: [task("Book movers")] }] },
    });
    editors.push(editor);
    expect(setRoutine(editor.state, taskPos(editor, "Book movers"), { rule: "daily", days: [] }, TODAY)).toBeNull();
  });

  it("survives a save and reload", () => {
    const editor = make();
    run(editor, setRoutine(editor.state, taskPos(editor, "07:00 Gym"), { rule: "daily", days: [] }, TODAY));
    const reloaded = new Editor({ element: document.createElement("div"), extensions: getEditorExtensions(), content: editor.getJSON() });
    editors.push(reloaded);
    expect(readRoutines(reloaded.state.doc)).toEqual(readRoutines(editor.state.doc));
    expect(reloaded.state.doc.nodeAt(taskPos(reloaded, "07:00 Gym"))?.attrs.routine).toBe(readRoutines(editor.state.doc)[0].id);
  });
});
