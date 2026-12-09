// @vitest-environment happy-dom
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { getEditorExtensions } from "@/lib/editorExtensions";
import { leadingNumber, selectionTotal } from "@/lib/selectionTotal";

const editors: Editor[] = [];
function make(content: string) {
  const editor = new Editor({ element: document.createElement("div"), extensions: getEditorExtensions(), content });
  editors.push(editor);
  return editor;
}
afterEach(() => editors.splice(0).forEach(editor => editor.destroy()));

const tasks = (...items: string[]) => `<ul data-type="taskList">${items.map(item => `<li data-type="taskItem" data-checked="false"><p>${item}</p></li>`).join("")}</ul>`;

describe("the number a line starts with", () => {
  it("reads only the figure at the start", () => {
    expect(leadingNumber("45 for pocket money on 8 and 9 Dec (minus 5 for QParking)")).toBe(45);
    expect(leadingNumber("100 for pocket money on 14-19 dec")).toBe(100);
    expect(leadingNumber("500 to fix up apartment?")).toBe(500);
    expect(leadingNumber("Book trip for 200")).toBeNull();
  });

  it("handles currency, thousands, decimals and minus signs", () => {
    expect(leadingNumber("€1,200 rent")).toBe(1200);
    expect(leadingNumber("$12.50 lunch")).toBe(12.5);
    expect(leadingNumber("-20 refund")).toBe(-20);
  });

  it("does not treat a time or a date as an amount", () => {
    expect(leadingNumber("15:00 Dentist")).toBeNull();
    expect(leadingNumber("1730: NLD")).toBeNull();
    expect(leadingNumber("18/19: weekend to start moving")).toBeNull();
  });
});

describe("the total of selected lines", () => {
  const lines = [
    "45 for pocket money on 8 and 9 Dec (minus 5 for QParking)",
    "150 for Stuttgart trip 10 Dec to 13 Dec",
    "100 for pocket money on 14-19 dec",
    "50 for storage",
    "100 for pocket money on 20-26 dec",
    "50 for gas on 26 dec",
    "100 for pocket in Berlin 30-31 dec",
    "500 to fix up apartment?",
  ];

  it("adds up every selected row", () => {
    const editor = make(tasks(...lines));
    const { doc } = editor.state;
    expect(selectionTotal(doc, 1, doc.content.size - 1)).toEqual({ total: 1095, counted: 8, lines: 8 });
  });

  it("skips lines that don't start with a number", () => {
    const editor = make(tasks("50 for storage", "Call the landlord", "50 for gas on 26 dec"));
    const { doc } = editor.state;
    expect(selectionTotal(doc, 1, doc.content.size - 1)).toEqual({ total: 100, counted: 2, lines: 3 });
  });

  it("stays quiet for a word selected inside one line, and shows a whole line", () => {
    const editor = make(tasks("150 for Stuttgart trip"));
    const { doc } = editor.state;
    let start = 0;
    doc.descendants((node, pos) => { if (node.type.name === "paragraph") start = pos + 1; });
    expect(selectionTotal(doc, start + 8, start + 17)).toBeNull();
    expect(selectionTotal(doc, start, start + "150 for Stuttgart trip".length)).toEqual({ total: 150, counted: 1, lines: 1 });
    expect(selectionTotal(doc, start, start)).toBeNull();
  });
});
