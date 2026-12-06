import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { validDay } from "@/lib/documentDays";
import { bodyEnd, taskTime, topLevelBlocks } from "@/lib/scheduleInsert";

/**
 * Reads the plan document as a calendar: each day header is a day, the tasks
 * under it are that day's tasks, and tasks under a project are not on any day.
 * The calendar views write back through the same editor transactions as the
 * list, so this is read-only.
 */

export type PlanView = "list" | "week" | "month";
export const PLAN_VIEWS: PlanView[] = ["list", "week", "month"];

export function isPlanView(value: unknown): value is PlanView {
  return typeof value === "string" && (PLAN_VIEWS as string[]).includes(value);
}

export type CalendarTask = {
  /** Position of the taskItem node in the document. */
  position: number;
  /** The task's own line, without a leading time. */
  text: string;
  time: string | null;
  checked: boolean;
  repeats: boolean;
  subtasks: { done: number; total: number };
};

export type CalendarDay = { date: string; note: string; tasks: CalendarTask[] };
export type CalendarProject = { name: string; tasks: CalendarTask[] };
export type PlanCalendarData = { days: Map<string, CalendarDay>; projects: CalendarProject[] };

const COMPACT_TIME = /^([01]\d|2[0-3])([0-5]\d):/;

/**
 * The time a task starts with, as HH:MM: "15:00 Dentist" and "1730: NLD".
 * Shorter forms like "11:" are left alone, since people also use them for dates.
 */
export function splitTaskTime(line: string): { time: string | null; text: string } {
  const trimmed = line.trim();
  const time = taskTime(trimmed);
  if (time) return { time, text: trimmed.slice(5).replace(/^\s*[:\-]?\s*/, "") || trimmed };
  const compact = COMPACT_TIME.exec(trimmed);
  if (compact) return { time: `${compact[1]}:${compact[2]}`, text: trimmed.slice(5).trim() || trimmed };
  return { time: null, text: trimmed };
}

function countSubtasks(item: ProseMirrorNode) {
  let done = 0;
  let total = 0;
  item.forEach((child, _offset, index) => {
    if (index === 0) return;
    child.descendants(node => {
      if (node.type.name !== "taskItem") return true;
      total += 1;
      if (node.attrs.checked === true) done += 1;
      return true;
    });
  });
  return { done, total };
}

function readTasks(list: ProseMirrorNode, listPosition: number): CalendarTask[] {
  const tasks: CalendarTask[] = [];
  list.forEach((item, offset) => {
    if (item.type.name !== "taskItem") return;
    const line = item.firstChild?.textContent ?? "";
    if (!line.trim()) return;
    const { time, text } = splitTaskTime(line);
    tasks.push({
      position: listPosition + 1 + offset,
      text,
      time,
      checked: item.attrs.checked === true,
      repeats: typeof item.attrs.routine === "string" && item.attrs.routine.length > 0,
      subtasks: countSubtasks(item),
    });
  });
  return tasks;
}

/** Timed tasks first in time order, then the rest in the order they are written. */
export function sortDayTasks(tasks: CalendarTask[]) {
  const timed = tasks.filter(task => task.time).sort((a, b) => a.time!.localeCompare(b.time!));
  return [...timed, ...tasks.filter(task => !task.time)];
}

export function readPlanCalendar(doc: ProseMirrorNode): PlanCalendarData {
  const days = new Map<string, CalendarDay>();
  const projects: CalendarProject[] = [];
  const blocks = topLevelBlocks(doc);
  const end = bodyEnd(blocks, doc);
  let day: CalendarDay | null = null;
  let project: CalendarProject | null = null;
  for (const { node, pos } of blocks) {
    if (pos >= end) break;
    if (node.type.name === "dayHeader") {
      project = null;
      day = null;
      const date = node.attrs.date;
      if (!validDay(date)) continue;
      // A day that appears twice keeps both parts.
      day = days.get(date) ?? { date, note: "", tasks: [] };
      const note = node.textContent.trim();
      if (note && !day.note) day.note = note;
      days.set(date, day);
      continue;
    }
    if (node.type.name === "projectHeader") {
      day = null;
      project = { name: node.textContent.trim() || "Untitled project", tasks: [] };
      projects.push(project);
      continue;
    }
    if (node.type.name !== "taskList") continue;
    const tasks = readTasks(node, pos);
    if (day) day.tasks.push(...tasks);
    else if (project) project.tasks.push(...tasks);
  }
  for (const value of days.values()) value.tasks = sortDayTasks(value.tasks);
  return { days, projects };
}

export function addDays(date: string, amount: number) {
  const next = new Date(`${date}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + amount);
  return next.toISOString().slice(0, 10);
}

/** The Monday of the week holding `date`. */
export function startOfWeek(date: string) {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

export function weekDays(date: string) {
  const start = startOfWeek(date);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

/** Whole weeks, Monday first, covering the month that holds `date`. */
export function monthGridDays(date: string) {
  const first = `${date.slice(0, 7)}-01`;
  const days: string[] = [];
  for (let day = startOfWeek(first); days.length % 7 !== 0 || day.slice(0, 7) <= date.slice(0, 7); day = addDays(day, 1)) {
    days.push(day);
  }
  return days;
}

export function addMonths(date: string, amount: number) {
  const next = new Date(`${date.slice(0, 7)}-01T12:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + amount);
  return next.toISOString().slice(0, 10);
}

function format(date: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
}

/** "Dec 7 to 13, 2026", "Nov 30 to Dec 6, 2026" or "Dec 28, 2026 to Jan 3, 2027". */
export function weekLabel(date: string) {
  const days = weekDays(date);
  const first = days[0];
  const last = days[6];
  if (first.slice(0, 4) !== last.slice(0, 4)) {
    return `${format(first, { month: "short", day: "numeric", year: "numeric" })} to ${format(last, { month: "short", day: "numeric", year: "numeric" })}`;
  }
  const end = first.slice(0, 7) === last.slice(0, 7) ? format(last, { day: "numeric" }) : format(last, { month: "short", day: "numeric" });
  return `${format(first, { month: "short", day: "numeric" })} to ${end}, ${last.slice(0, 4)}`;
}

export function monthLabel(date: string) {
  return format(date, { month: "long", year: "numeric" });
}

export function weekdayShort(date: string) {
  return format(date, { weekday: "short" });
}

export function dayNumber(date: string) {
  return Number(date.slice(8));
}

export function longDayLabel(date: string) {
  return format(date, { weekday: "long", month: "long", day: "numeric" });
}
