"use client";

import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import { selectionTotal, type SelectionTotal as Total } from "@/lib/selectionTotal";

const formatNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/**
 * Select lines that start with a number ("45 for pocket money") and their
 * total shows in the corner, like a spreadsheet's status bar.
 */
export function SelectionTotal({ editor }: { editor: Editor }) {
  const [total, setTotal] = useState<Total | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const refresh = () => {
      const { from, to } = editor.state.selection;
      setTotal(selectionTotal(editor.state.doc, from, to));
      setCopied(false);
    };
    editor.on("selectionUpdate", refresh);
    editor.on("update", refresh);
    return () => {
      editor.off("selectionUpdate", refresh);
      editor.off("update", refresh);
    };
  }, [editor]);

  if (!total) return <p role="status" className="sr-only" />;
  const value = formatNumber.format(total.total);
  const from = total.counted === total.lines
    ? `${total.lines} ${total.lines === 1 ? "line" : "lines"}`
    : `${total.counted} of ${total.lines} lines`;
  return (
    <div className="print-hidden app-panel fixed bottom-4 right-4 z-40 flex items-center gap-3 rounded-lg px-3 py-2 text-sm shadow-md">
      <p role="status">
        <span className="text-[var(--muted)]">Total </span>
        <span className="font-semibold tabular-nums">{value}</span>
        <span className="text-[var(--muted)]"> from {from}</span>
      </p>
      <button
        type="button"
        // Keep the selection: a mousedown here would otherwise clear it.
        onMouseDown={event => event.preventDefault()}
        onClick={() => {
          void navigator.clipboard?.writeText(String(total.total)).then(() => setCopied(true), () => undefined);
        }}
        className="app-button-secondary px-2 py-1 text-xs"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
