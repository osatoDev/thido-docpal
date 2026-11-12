"use client";

import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { formatDay, todayDay } from "@/lib/documentDays";
import {
  routineAt,
  routineLabel,
  setRoutine,
  stopRoutine,
  weekdayOf,
  type Routine,
  type RoutineRule,
} from "@/lib/planRoutines";
import { dayAtPosition } from "@/lib/scheduleInsert";
import { REPEAT_TASK_EVENT, type MoveTaskToDayDetail } from "./extensions/StyledTaskList";

type Target = { position: number; item: ProseMirrorNode; day: string | null; routine: Routine | null };

/** Monday first, the way a week is usually drawn. */
const WEEK = [
  { day: 1, short: "Mon", label: "Monday" },
  { day: 2, short: "Tue", label: "Tuesday" },
  { day: 3, short: "Wed", label: "Wednesday" },
  { day: 4, short: "Thu", label: "Thursday" },
  { day: 5, short: "Fri", label: "Friday" },
  { day: 6, short: "Sat", label: "Saturday" },
  { day: 0, short: "Sun", label: "Sunday" },
];

/** Opens from a task's repeat button and sets, changes or stops how it repeats. */
export function RepeatTaskDialog({ editor }: { editor: Editor }) {
  const [target, setTarget] = useState<Target | null>(null);
  useEffect(() => {
    const dom = editor.view.dom;
    const open = (event: Event) => {
      const { position } = (event as CustomEvent<MoveTaskToDayDetail>).detail;
      const item = editor.state.doc.nodeAt(position);
      if (item?.type.name !== "taskItem") return;
      setTarget({
        position,
        item,
        day: dayAtPosition(editor.state.doc, position),
        routine: routineAt(editor.state.doc, position),
      });
    };
    dom.addEventListener(REPEAT_TASK_EVENT, open);
    return () => dom.removeEventListener(REPEAT_TASK_EVENT, open);
  }, [editor]);
  return target ? <RepeatTaskForm key={target.position} editor={editor} target={target} onClose={() => setTarget(null)} /> : null;
}

function RepeatTaskForm({ editor, target, onClose }: { editor: Editor; target: Target; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [rule, setRule] = useState<RoutineRule>(target.routine?.rule ?? "weekly");
  const [days, setDays] = useState<number[]>(() =>
    target.routine?.rule === "weekly" ? target.routine.days : [weekdayOf(target.day ?? todayDay())],
  );
  const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  const label = (target.item.firstChild?.textContent ?? "").trim() || "this task";

  const stillThere = () => {
    // The plan may have changed while the dialog was open.
    if (editor.state.doc.nodeAt(target.position) === target.item) return true;
    setError("This task changed. Close this and try again.");
    return false;
  };
  const save = () => {
    if (!stillThere()) return;
    const tr = setRoutine(editor.state, target.position, { rule, days: rule === "weekly" ? days : [] }, todayDay());
    if (!tr) { setError("Thido couldn't make this task repeat."); return; }
    editor.view.dispatch(tr);
    editor.view.focus();
    onClose();
  };
  const stop = () => {
    if (!stillThere()) return;
    const tr = stopRoutine(editor.state, target.position);
    if (!tr) { setError("Thido couldn't stop this task repeating."); return; }
    editor.view.dispatch(tr);
    editor.view.focus();
    onClose();
  };
  const toggleDay = (day: number) =>
    setDays(current => (current.includes(day) ? current.filter(value => value !== day) : [...current, day]));

  const option = (value: RoutineRule, title: string) => (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-[var(--border-strong)] px-3 text-sm has-[:checked]:border-[var(--accent-strong)] has-[:checked]:bg-[var(--accent-tint)]">
      <input type="radio" name="repeat-rule" value={value} checked={rule === value} onChange={() => setRule(value)} className="accent-[var(--accent-strong)]" />
      {title}
    </label>
  );

  return (
    <dialog ref={dialog} onCancel={onClose} onClose={onClose} aria-label="Repeat task" className="app-panel fixed inset-0 m-auto w-[min(90vw,26rem)] rounded-xl p-5 backdrop:bg-black/45">
      {!target.day ? (
        <div>
          <h2 className="text-lg font-semibold">Repeat “{label}”</h2>
          <p className="my-3 text-sm text-[var(--muted)]">Only tasks on a day can repeat. Move this task onto the day it starts, then set it to repeat.</p>
          <div className="mt-4 flex justify-end">
            <button type="button" onClick={onClose} className="app-button-secondary px-3 py-2">Close</button>
          </div>
        </div>
      ) : (
        <form onSubmit={event => { event.preventDefault(); save(); }}>
          <h2 className="truncate text-lg font-semibold">Repeat “{label}”</h2>
          <p className="mt-1 mb-4 text-sm text-[var(--muted)]">
            {target.routine
              ? `Repeats: ${routineLabel(target.routine)}.`
              : `Starts ${formatDay(target.day)}. Thido adds it to each day, a week ahead.`}
          </p>
          <fieldset className="grid gap-2">
            <legend className="sr-only">How often</legend>
            {option("daily", "Every day")}
            {option("weekdays", "Every weekday, Monday to Friday")}
            {option("weekly", "On certain days")}
          </fieldset>
          {rule === "weekly" ? (
            <fieldset className="mt-3">
              <legend className="mb-2 text-sm text-[var(--muted)]">Repeat on</legend>
              <div className="flex flex-wrap gap-1.5">
                {WEEK.map(({ day, short, label: dayLabel }) => (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={days.includes(day)}
                    aria-label={dayLabel}
                    onClick={() => toggleDay(day)}
                    className="min-h-11 min-w-11 rounded-md border border-[var(--border-strong)] px-2 text-sm font-medium aria-pressed:border-[var(--accent-strong)] aria-pressed:bg-[var(--accent-strong)] aria-pressed:text-[var(--accent-contrast)]"
                  >
                    {short}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}
          {error ? <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p> : null}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            {target.routine ? (
              <button type="button" onClick={stop} className="app-button-secondary px-3 py-2 text-[var(--danger)]">Stop repeating</button>
            ) : <span />}
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="app-button-secondary px-3 py-2">Cancel</button>
              <button type="submit" disabled={rule === "weekly" && days.length === 0} className="app-button-primary px-3 py-2 disabled:opacity-50">
                {target.routine ? "Save" : "Repeat"}
              </button>
            </div>
          </div>
        </form>
      )}
    </dialog>
  );
}
