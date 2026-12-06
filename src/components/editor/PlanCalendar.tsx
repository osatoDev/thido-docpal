"use client";

import { useCallback, useEffect, useMemo, useState, type DragEvent, type ReactNode } from "react";
import type { Editor } from "@tiptap/react";
import { todayDay } from "@/lib/documentDays";
import {
  addDays,
  addMonths,
  dayNumber,
  isPlanView,
  longDayLabel,
  monthGridDays,
  monthLabel,
  readPlanCalendar,
  weekDays,
  weekdayShort,
  weekLabel,
  type CalendarTask,
  type PlanView,
} from "@/lib/planCalendar";
import { insertScheduledTask, moveTaskToDay } from "@/lib/scheduleInsert";
import { MOVE_TASK_TO_DAY_EVENT, type MoveTaskToDayDetail } from "./extensions/StyledTaskList";

const PLAN_VIEW_KEY = "thido:plan-view";
const SIDE_PANEL_KEY = "thido:plan-calendar-side-panel";
const TASK_DRAG_TYPE = "application/x-thido-task";
const MONTH_CELL_TASKS = 3;

// Storage can be unavailable (private mode): the view then just isn't remembered.
function readStored(key: string) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function store(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* not remembered */ }
}

/**
 * The plan's view: List (the editor), Week or Month. Remembered per browser
 * and kept in the URL (?view=week), so a link opens the same view.
 */
export function usePlanView(enabled: boolean) {
  const [view, setViewState] = useState<PlanView>("list");
  useEffect(() => {
    if (!enabled) return;
    const fromUrl = new URLSearchParams(window.location.search).get("view");
    const saved = readStored(PLAN_VIEW_KEY);
    const initial = isPlanView(fromUrl) ? fromUrl : isPlanView(saved) ? saved : "list";
    // Read after mount: the server render can't know the saved view.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setViewState(initial);
  }, [enabled]);
  const setView = useCallback((next: PlanView) => {
    setViewState(next);
    store(PLAN_VIEW_KEY, next);
    const url = new URL(window.location.href);
    if (next === "list") url.searchParams.delete("view");
    else url.searchParams.set("view", next);
    window.history.replaceState(window.history.state, "", url);
  }, []);
  return [view, setView] as const;
}

const VIEW_LABELS: Record<PlanView, string> = { list: "List", week: "Week", month: "Month" };

function ViewIcon({ view }: { view: PlanView }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      {view === "list" ? <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" /> : null}
      {view === "week" ? <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M9.2 5v15M14.8 5v15" /></> : null}
      {view === "month" ? <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M3.5 15h17M9.2 10v10M14.8 10v10" /></> : null}
    </svg>
  );
}

export function PlanViewSwitch({ view, onChange }: { view: PlanView; onChange: (view: PlanView) => void }) {
  return (
    <div role="group" aria-label="Plan view" className="flex shrink-0 gap-0.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-raised)] p-0.5">
      {(Object.keys(VIEW_LABELS) as PlanView[]).map(option => (
        <button
          key={option}
          type="button"
          aria-pressed={view === option}
          onClick={() => onChange(option)}
          className={`flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${
            view === option
              ? "bg-[var(--accent-strong)] font-semibold text-[var(--accent-contrast)]"
              : "text-[var(--foreground)] hover:bg-[var(--surface-subtle)]"
          }`}
        >
          <ViewIcon view={option} />
          {VIEW_LABELS[option]}
        </button>
      ))}
    </div>
  );
}

/** Re-reads the plan whenever the document changes. */
function usePlanCalendarData(editor: Editor) {
  const [doc, setDoc] = useState(() => editor.state.doc);
  useEffect(() => {
    const refresh = () => setDoc(editor.state.doc);
    editor.on("update", refresh);
    return () => { editor.off("update", refresh); };
  }, [editor]);
  return useMemo(() => readPlanCalendar(doc), [doc]);
}

type Actions = {
  canEdit: boolean;
  toggle: (task: CalendarTask) => void;
  move: (position: number, date: string) => void;
  openMoveDialog: (task: CalendarTask) => void;
  openInList: (task: CalendarTask) => void;
};

export function PlanCalendar({
  editor,
  view,
  canEdit,
  onViewChange,
}: {
  editor: Editor;
  view: Exclude<PlanView, "list">;
  canEdit: boolean;
  onViewChange: (view: PlanView) => void;
}) {
  const data = usePlanCalendarData(editor);
  const today = todayDay();
  const [anchor, setAnchor] = useState(today);
  const [sideOpen, setSideOpen] = useState(true);
  const [message, setMessage] = useState("");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSideOpen(readStored(SIDE_PANEL_KEY) !== "false");
  }, []);

  const actions: Actions = {
    canEdit,
    toggle(task) {
      const node = editor.state.doc.nodeAt(task.position);
      if (!canEdit || node?.type.name !== "taskItem") return;
      editor.view.dispatch(editor.state.tr.setNodeMarkup(task.position, undefined, { ...node.attrs, checked: !node.attrs.checked }));
    },
    move(position, date) {
      if (!canEdit) return;
      const tr = moveTaskToDay(editor.state, position, date);
      if (!tr) { setMessage("Thido couldn’t move this task."); return; }
      editor.view.dispatch(tr);
      setMessage(`Moved to ${longDayLabel(date)}.`);
    },
    openMoveDialog(task) {
      editor.view.dom.dispatchEvent(new CustomEvent<MoveTaskToDayDetail>(MOVE_TASK_TO_DAY_EVENT, { detail: { position: task.position } }));
    },
    openInList(task) {
      onViewChange("list");
      // Wait for the editor to be shown before scrolling to the task.
      window.requestAnimationFrame(() => {
        const inside = Math.min(task.position + 2, editor.state.doc.content.size);
        editor.chain().focus().setTextSelection(inside).scrollIntoView().run();
      });
    },
  };

  const addTask = (date: string, text: string) => {
    const tr = insertScheduledTask(editor.state, { date, time: null, task: text });
    if (!tr) return false;
    editor.view.dispatch(tr);
    return true;
  };

  const shownDays = view === "week" ? weekDays(anchor) : monthGridDays(anchor);
  const inRange = shownDays
    .filter(date => view === "week" || date.slice(0, 7) === anchor.slice(0, 7))
    .flatMap(date => data.days.get(date)?.tasks ?? []);
  const doneCount = inRange.filter(task => task.checked).length;
  const step = (direction: 1 | -1) => setAnchor(view === "week" ? addDays(anchor, 7 * direction) : addMonths(anchor, direction));
  const projects = data.projects.map(project => ({ ...project, tasks: project.tasks.filter(task => !task.checked) })).filter(project => project.tasks.length);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setAnchor(today)} className="app-button-secondary px-3 py-1.5 text-sm">Today</button>
        <div className="flex">
          <IconButton label={view === "week" ? "Previous week" : "Previous month"} onClick={() => step(-1)}><path d="M15 6l-6 6 6 6" /></IconButton>
          <IconButton label={view === "week" ? "Next week" : "Next month"} onClick={() => step(1)}><path d="M9 6l6 6-6 6" /></IconButton>
        </div>
        <h2 className="font-display text-lg font-medium tracking-tight" aria-live="polite">
          {view === "week" ? weekLabel(anchor) : monthLabel(anchor)}
        </h2>
        <div className="flex-1" />
        <span className="text-sm text-[var(--muted)]">
          {doneCount} of {inRange.length} done this {view}
        </span>
        <button
          type="button"
          aria-pressed={sideOpen}
          onClick={() => {
            setSideOpen(!sideOpen);
            store(SIDE_PANEL_KEY, String(!sideOpen));
          }}
          className={`app-button-secondary px-3 py-1.5 text-sm ${sideOpen ? "!bg-[var(--accent-tint)] !text-[var(--accent-strong)]" : ""}`}
        >
          Not on a day
        </button>
      </div>
      <p className="sr-only" role="status">{message}</p>

      <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row lg:items-start">
        <section aria-label={view === "week" ? weekLabel(anchor) : monthLabel(anchor)} className="app-panel min-w-0 flex-1 overflow-x-auto rounded-xl">
          {view === "week" ? (
            <div className="grid min-h-[32rem] min-w-[56rem] grid-cols-7">
              {shownDays.map((date, index) => (
                <WeekColumn
                  key={date}
                  date={date}
                  first={index === 0}
                  today={date === today}
                  note={data.days.get(date)?.note ?? ""}
                  tasks={data.days.get(date)?.tasks ?? []}
                  actions={actions}
                  onAdd={text => addTask(date, text)}
                />
              ))}
            </div>
          ) : (
            <div className="min-w-[48rem]">
              <div className="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--surface-subtle)]">
                {shownDays.slice(0, 7).map(date => (
                  <span key={date} className="px-3 py-1.5 text-xs font-medium text-[var(--muted)]">{weekdayShort(date)}</span>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {shownDays.map((date, index) => (
                  <MonthCell
                    key={date}
                    date={date}
                    index={index}
                    inMonth={date.slice(0, 7) === anchor.slice(0, 7)}
                    today={date === today}
                    note={data.days.get(date)?.note ?? ""}
                    tasks={data.days.get(date)?.tasks ?? []}
                    actions={actions}
                    onOpenWeek={() => { setAnchor(date); onViewChange("week"); }}
                  />
                ))}
              </div>
            </div>
          )}
        </section>

        {sideOpen ? (
          <aside aria-label="Not on a day" className="app-panel flex flex-col gap-3 rounded-xl p-4 lg:w-72 lg:shrink-0">
            <div>
              <h2 className="font-semibold">Not on a day</h2>
              <p className="text-xs text-[var(--muted)]">
                {canEdit ? "Drag a task onto a day to plan it." : "Tasks in your projects."}
              </p>
            </div>
            {projects.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">No open project tasks. Add a project in the list to keep tasks that have no day yet.</p>
            ) : projects.map(project => (
              <div key={`${project.name}-${project.tasks[0].position}`} className="flex flex-col gap-1">
                <span className="self-start rounded-full bg-[var(--accent-tint)] px-2 py-0.5 text-xs font-medium text-[var(--accent-strong)]">{project.name}</span>
                <ul className="flex flex-col gap-1">
                  {project.tasks.map(task => (
                    <li key={task.position}>
                      <TaskRow task={task} actions={actions} bordered />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </aside>
        ) : null}
      </div>
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="grid size-9 place-items-center rounded-full text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--foreground)]">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
    </button>
  );
}

/** Drop target for a day: a task dragged from the calendar or the side panel moves here. */
function useDayDrop(date: string, actions: Actions) {
  const [over, setOver] = useState(false);
  const accepts = (event: DragEvent) => actions.canEdit && event.dataTransfer.types.includes(TASK_DRAG_TYPE);
  return {
    over,
    handlers: {
      onDragOver(event: DragEvent) {
        if (!accepts(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setOver(true);
      },
      onDragLeave(event: DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as globalThis.Node | null)) setOver(false);
      },
      onDrop(event: DragEvent) {
        setOver(false);
        if (!accepts(event)) return;
        event.preventDefault();
        const position = Number(event.dataTransfer.getData(TASK_DRAG_TYPE));
        if (Number.isInteger(position)) actions.move(position, date);
      },
    },
  };
}

function WeekColumn({ date, first, today, note, tasks, actions, onAdd }: {
  date: string;
  first: boolean;
  today: boolean;
  note: string;
  tasks: CalendarTask[];
  actions: Actions;
  onAdd: (text: string) => boolean;
}) {
  const drop = useDayDrop(date, actions);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  return (
    <div
      {...drop.handlers}
      aria-label={longDayLabel(date)}
      role="group"
      className={`flex min-w-0 flex-col ${first ? "" : "border-l border-[var(--border)]"} ${today ? "bg-[var(--accent-tint)]/40" : ""} ${drop.over ? "outline-2 -outline-offset-2 outline-dashed outline-[var(--accent-strong)]" : ""}`}
    >
      <div className="flex flex-col gap-0.5 border-b border-[var(--border)] px-3 pb-2 pt-3">
        <span className="text-xs font-medium text-[var(--muted)]">{weekdayShort(date)}</span>
        <DayNumber date={date} today={today} />
        {note ? <span className="truncate text-xs text-[var(--muted)]" title={note}>{note}</span> : null}
      </div>
      <ul className="flex flex-col gap-1 p-2">
        {tasks.map(task => (
          <li key={task.position}><TaskRow task={task} actions={actions} /></li>
        ))}
        {tasks.length === 0 && !adding ? <li className="px-1 text-xs text-[var(--muted-soft)]">Nothing planned</li> : null}
        {actions.canEdit ? (
          <li>
            {adding ? (
              <form
                onSubmit={event => {
                  event.preventDefault();
                  if (draft.trim() && onAdd(draft)) setDraft("");
                }}
              >
                <input
                  autoFocus
                  value={draft}
                  onChange={event => setDraft(event.target.value)}
                  onBlur={() => { if (!draft.trim()) setAdding(false); }}
                  onKeyDown={event => { if (event.key === "Escape") { setDraft(""); setAdding(false); } }}
                  aria-label={`New task on ${longDayLabel(date)}`}
                  placeholder="15:00 Dentist"
                  className="app-input w-full rounded-md px-2 py-1 text-[13px]"
                />
              </form>
            ) : (
              <button type="button" onClick={() => setAdding(true)} className="flex w-full items-center gap-1.5 rounded-md px-1 py-1.5 text-left text-xs font-medium text-[var(--muted-soft)] hover:bg-[var(--surface-subtle)] hover:text-[var(--foreground)]">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                Add task
              </button>
            )}
          </li>
        ) : null}
      </ul>
    </div>
  );
}

function DayNumber({ date, today }: { date: string; today: boolean }) {
  return today ? (
    <span className="grid h-8 min-w-8 place-items-center self-start rounded-full bg-[var(--accent-strong)] px-1.5 font-display font-semibold text-[var(--accent-contrast)]">
      {dayNumber(date)}
      <span className="sr-only"> (today)</span>
    </span>
  ) : (
    <span className="font-display font-semibold leading-8">{dayNumber(date)}</span>
  );
}

function TaskRow({ task, actions, bordered = false }: { task: CalendarTask; actions: Actions; bordered?: boolean }) {
  const label = task.time ? `${task.time} ${task.text}` : task.text;
  return (
    <div
      draggable={actions.canEdit}
      onDragStart={event => {
        event.dataTransfer.setData(TASK_DRAG_TYPE, String(task.position));
        event.dataTransfer.setData("text/plain", label);
        event.dataTransfer.effectAllowed = "move";
      }}
      className={`group flex items-start gap-2 rounded-md p-1 text-[13px] leading-[19px] ${bordered ? "border border-[var(--border)] px-2 py-1.5" : ""} ${actions.canEdit ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <input
        type="checkbox"
        checked={task.checked}
        disabled={!actions.canEdit}
        onChange={() => actions.toggle(task)}
        aria-label={`${task.checked ? "Done" : "Not done"}: ${label}`}
        className="mt-0.5 size-[15px] shrink-0 accent-[var(--accent-strong)]"
      />
      <button
        type="button"
        onClick={() => actions.openInList(task)}
        title="Open in the list"
        className="min-w-0 flex-1 break-words text-left hover:underline"
      >
        {task.time ? <span className="mr-1 font-mono text-xs font-medium text-[var(--accent-strong)]">{task.time}</span> : null}
        <span className={task.checked ? "text-[var(--muted)] line-through" : ""}>{task.text}</span>
        {task.repeats ? (
          <svg role="img" aria-label="Repeats" viewBox="0 0 24 24" className="ml-1 inline size-3 align-[-1px] text-[var(--muted)]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4" /></svg>
        ) : null}
        {task.subtasks.total ? (
          <span className="block text-xs text-[var(--muted)]">{task.subtasks.done} of {task.subtasks.total} subtasks</span>
        ) : null}
      </button>
      {actions.canEdit ? (
        <button
          type="button"
          aria-label={`Move to another day: ${label}`}
          title="Move to another day"
          onClick={() => actions.openMoveDialog(task)}
          className="grid size-6 shrink-0 place-items-center rounded-full text-[var(--muted-soft)] opacity-0 hover:bg-[var(--surface-subtle)] hover:text-[var(--foreground)] focus-visible:opacity-100 group-hover:opacity-100"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M8 3v4M16 3v4M3.5 10h17" /></svg>
        </button>
      ) : null}
    </div>
  );
}

function MonthCell({ date, index, inMonth, today, note, tasks, actions, onOpenWeek }: {
  date: string;
  index: number;
  inMonth: boolean;
  today: boolean;
  note: string;
  tasks: CalendarTask[];
  actions: Actions;
  onOpenWeek: () => void;
}) {
  const drop = useDayDrop(date, actions);
  const shown = tasks.slice(0, MONTH_CELL_TASKS);
  const more = tasks.length - shown.length;
  const done = tasks.filter(task => task.checked).length;
  return (
    <div
      {...drop.handlers}
      className={`flex min-h-32 min-w-0 flex-col gap-1 px-2.5 pb-2.5 pt-2 ${index % 7 ? "border-l border-[var(--border)]" : ""} ${index >= 7 ? "border-t border-[var(--border)]" : ""} ${inMonth ? "" : "bg-[var(--surface-subtle)]/50"} ${drop.over ? "outline-2 -outline-offset-2 outline-dashed outline-[var(--accent-strong)]" : ""}`}
    >
      <div className="flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={onOpenWeek}
          aria-label={`Open the week of ${longDayLabel(date)}`}
          className={today
            ? "grid h-7 min-w-7 place-items-center rounded-full bg-[var(--accent-strong)] px-1.5 font-display text-sm font-semibold text-[var(--accent-contrast)]"
            : `rounded-md px-1 font-display text-sm font-semibold leading-7 hover:bg-[var(--surface-subtle)] ${inMonth ? "" : "text-[var(--muted-soft)]"}`}
        >
          {dayNumber(date) === 1 ? new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`)) + " 1" : dayNumber(date)}
        </button>
        {tasks.length ? <span className="text-[11px] font-medium text-[var(--muted)]" aria-label={`${done} of ${tasks.length} done`}>{done}/{tasks.length}</span> : null}
      </div>
      {note ? <span className="self-start truncate rounded-full bg-[var(--accent-tint)] px-2 text-[11px] font-medium leading-4 text-[var(--accent-strong)]" title={note}>{note}</span> : null}
      {shown.map(task => (
        <span
          key={task.position}
          draggable={actions.canEdit}
          onDragStart={event => {
            event.dataTransfer.setData(TASK_DRAG_TYPE, String(task.position));
            event.dataTransfer.effectAllowed = "move";
          }}
          className={`truncate text-xs leading-[17px] ${task.checked ? "text-[var(--muted)] line-through" : ""} ${actions.canEdit ? "cursor-grab" : ""}`}
          title={task.time ? `${task.time} ${task.text}` : task.text}
        >
          {task.time ? <span className="mr-1 font-mono text-[11px] font-medium text-[var(--accent-strong)]">{task.time}</span> : null}
          {task.text}
        </span>
      ))}
      {more > 0 ? (
        <button type="button" onClick={onOpenWeek} className="self-start text-xs font-medium text-[var(--accent-strong)] hover:underline">+{more} more</button>
      ) : null}
    </div>
  );
}
