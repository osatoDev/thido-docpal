import { Extension, Node } from "@tiptap/core";

import { sanitizeRoutines } from "@/lib/planRoutines";

/**
 * Repeating tasks. Each routine is kept once in this hidden node at the end of
 * the plan; every copy of the task on a day points back to it through the
 * task's `routine` attribute.
 */
export const PlanRoutinesNode = Node.create({
  name: "planRoutines",
  group: "block",
  atom: true,
  selectable: false,

  addAttributes() {
    return {
      routines: {
        default: [],
        parseHTML: (element: HTMLElement) => {
          try {
            return sanitizeRoutines(JSON.parse(element.getAttribute("data-routines") ?? "[]"));
          } catch {
            return [];
          }
        },
        renderHTML: (attributes: Record<string, unknown>) => ({
          "data-routines": JSON.stringify(sanitizeRoutines(attributes.routines)),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="plan-routines"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", { ...HTMLAttributes, "data-type": "plan-routines", hidden: "hidden" }];
  },
});

export const TaskRoutineAttribute = Extension.create({
  name: "taskRoutineAttribute",

  addGlobalAttributes() {
    return [
      {
        types: ["taskItem"],
        attributes: {
          routine: {
            default: null,
            // A new task made by pressing Enter is not part of the routine.
            keepOnSplit: false,
            parseHTML: (element: HTMLElement) => element.getAttribute("data-routine") || null,
            renderHTML: (attributes: Record<string, unknown>) =>
              typeof attributes.routine === "string" && attributes.routine
                ? { "data-routine": attributes.routine }
                : {},
          },
        },
      },
    ];
  },
});
