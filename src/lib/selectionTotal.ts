import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

/**
 * The number a line starts with, for adding up selected lines: "45 for pocket
 * money" is 45, "€1,200 rent" is 1200, "-20 refund" is -20. A time or a date
 * at the start ("15:00 Dentist", "18/19: weekend") is not an amount.
 */
const LEADING_NUMBER = /^\s*(?:[€$£]\s?)?([-+\u2212]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?![\d:/,.])/;

export function leadingNumber(line: string): number | null {
  const match = LEADING_NUMBER.exec(line);
  if (!match) return null;
  const value = Number(`${match[2].replace(/,/g, "")}${match[3] ?? ""}`);
  if (!Number.isFinite(value)) return null;
  return match[1] === "-" || match[1] === "\u2212" ? -value : value;
}

export type SelectionTotal = { total: number; counted: number; lines: number };

/**
 * Adds up the numbers that start each line the selection touches. Only shown
 * for a selection across lines, or a whole line, so selecting a word while
 * editing doesn't pop up a total.
 */
export function selectionTotal(doc: ProseMirrorNode, from: number, to: number): SelectionTotal | null {
  if (from === to) return null;
  const lines: { text: string; start: number; end: number }[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.name === "paragraph") lines.push({ text: node.textContent, start: pos + 1, end: pos + 1 + node.content.size });
    return false;
  });
  if (lines.length === 0) return null;
  if (lines.length === 1) {
    const [line] = lines;
    const wholeLine = from <= line.start + (line.text.length - line.text.trimStart().length)
      && to >= line.end - (line.text.length - line.text.trimEnd().length);
    if (!wholeLine) return null;
  }
  let total = 0;
  let counted = 0;
  for (const line of lines) {
    const value = leadingNumber(line.text);
    if (value === null) continue;
    total += value;
    counted += 1;
  }
  if (counted === 0) return null;
  // Round away floating-point noise such as 0.1 + 0.2.
  return { total: Math.round(total * 1e6) / 1e6, counted, lines: lines.length };
}
