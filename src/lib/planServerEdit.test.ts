import { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const { planSchema } = await import("@/lib/planServerEdit");
const { fillRoutines } = await import("@/lib/planRoutines");
const { dailyPlanSummary } = await import("@/lib/dailyPlanEmail");

describe("plan edits on the server", () => {
  it("tops up a routine without a browser", () => {
    const routine = { id: "r1", text: "07:00 Gym", rule: "daily", days: [], start: "2026-11-16", through: "2026-11-16" };
    const content = {
      type: "doc",
      content: [
        { type: "dayHeader", attrs: { date: "2026-11-16" } },
        { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true, routine: "r1" }, content: [{ type: "paragraph", content: [{ type: "text", text: "07:00 Gym" }] }] }] },
        { type: "planRoutines", attrs: { routines: [routine] } },
      ],
    };
    const state = EditorState.create({ doc: ProseMirrorNode.fromJSON(planSchema(), content) });
    const tr = fillRoutines(state, "2026-11-17");
    expect(tr?.docChanged).toBe(true);
    const saved = tr!.doc.toJSON();
    expect(dailyPlanSummary(saved, "2026-11-17").today.map(line => line.text)).toEqual(["07:00 Gym"]);
    expect(dailyPlanSummary(saved, "2026-11-23").today.map(line => line.text)).toEqual(["07:00 Gym"]);
  });
});
