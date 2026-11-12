import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { EditorState, type Transaction } from "@tiptap/pm/state";

import { validDay } from "@/lib/documentDays";
import { dayAtPosition, daySection, insertTaskItem, topLevelBlocks } from "@/lib/scheduleInsert";

/**
 * Repeating tasks. A routine is stored once, in the plan's hidden
 * `planRoutines` node; Thido writes a copy of the task onto each matching day
 * up to a week ahead. `through` is the last day already written, so a copy
 * someone deletes to skip a day never comes back.
 */
export type RoutineRule = "daily" | "weekdays" | "weekly";

export type Routine = {
  id: string;
  text: string;
  rule: RoutineRule;
  /** Weekdays for a weekly routine, 0 = Sunday. */
  days: number[];
  /** The first day it repeats on. */
  start: string;
  /** The last day a copy has been written for. */
  through: string;
};

export type RoutineSchedule = { rule: RoutineRule; days: number[] };

/** Copies are written for today and this many days after it. */
export const ROUTINE_DAYS_AHEAD = 6;

const RULES = new Set<RoutineRule>(["daily", "weekdays", "weekly"]);
const HIDDEN_TYPES = new Set(["planRoutines", "planProjects", "documentPreferences", "footnote"]);

export function addDays(day: string, amount: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function weekdayOf(day: string) {
  return new Date(`${day}T12:00:00Z`).getUTCDay();
}

/** Only well-formed routines survive a load; anything else is dropped. */
export function sanitizeRoutines(value: unknown): Routine[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): Routine[] => {
    if (!entry || typeof entry !== "object") return [];
    const { id, text, rule, days, start, through } = entry as Record<string, unknown>;
    if (typeof id !== "string" || !id || typeof text !== "string" || !text.trim()) return [];
    if (typeof rule !== "string" || !RULES.has(rule as RoutineRule)) return [];
    if (!validDay(start) || !validDay(through)) return [];
    const weekdays = Array.isArray(days)
      ? [...new Set(days.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6))].sort()
      : [];
    if (rule === "weekly" && weekdays.length === 0) return [];
    return [{ id, text: text.trim(), rule: rule as RoutineRule, days: rule === "weekly" ? weekdays : [], start, through }];
  });
}

export function routineOnDay(routine: Pick<Routine, "rule" | "days" | "start">, day: string) {
  if (day < routine.start) return false;
  const weekday = weekdayOf(day);
  if (routine.rule === "daily") return true;
  if (routine.rule === "weekdays") return weekday >= 1 && weekday <= 5;
  return routine.days.includes(weekday);
}

const WEEKDAY_NAMES = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

/** "Every day", "Every weekday" or "Mondays and Thursdays". */
export function routineLabel(schedule: RoutineSchedule) {
  if (schedule.rule === "daily") return "Every day";
  if (schedule.rule === "weekdays") return "Every weekday";
  const names = schedule.days.map(day => WEEKDAY_NAMES[day]);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "Every week";
}

function routinesNode(doc: ProseMirrorNode) {
  return topLevelBlocks(doc).find(block => block.node.type.name === "planRoutines") ?? null;
}

export function readRoutines(doc: ProseMirrorNode): Routine[] {
  return sanitizeRoutines(routinesNode(doc)?.node.attrs.routines);
}

/** Replaces the stored routines, adding or removing the hidden node as needed. */
function writeRoutines(tr: Transaction, routines: Routine[]) {
  const existing = routinesNode(tr.doc);
  if (existing) {
    if (routines.length) tr.setNodeMarkup(existing.pos, undefined, { routines });
    else tr.delete(existing.pos, existing.pos + existing.node.nodeSize);
  } else if (routines.length && tr.doc.type.schema.nodes.planRoutines) {
    tr.insert(tr.doc.content.size, tr.doc.type.schema.nodes.planRoutines.create({ routines }));
  }
}

/** Runs a transaction builder on the current document and adds its steps to `tr`. */
function apply(tr: Transaction, build: (state: EditorState) => Transaction | null) {
  const current = EditorState.create({ doc: tr.doc, schema: tr.doc.type.schema });
  const next = build(current);
  if (!next) return false;
  next.steps.forEach(step => tr.step(step));
  return true;
}

function routineTask(schema: EditorState["schema"], routine: Routine) {
  return schema.nodes.taskItem.create(
    { checked: false, routine: routine.id },
    schema.nodes.paragraph.create(null, schema.text(routine.text)),
  );
}

/** Writes the copies due from the day after `through` up to a week from `today`. */
function fillInto(tr: Transaction, routines: Routine[], today: string) {
  const until = addDays(today, ROUTINE_DAYS_AHEAD);
  let changed = false;
  const updated = routines.map(routine => {
    if (routine.through >= until) return routine;
    // A routine left alone for a while picks up from today, not from the past.
    let day = [routine.start, addDays(routine.through, 1), today].sort().at(-1)!;
    for (; day <= until; day = addDays(day, 1)) {
      if (!routineOnDay(routine, day)) continue;
      apply(tr, state => insertTaskItem(state, day, routineTask(state.schema, routine)));
    }
    changed = true;
    return { ...routine, through: until };
  });
  if (changed) writeRoutines(tr, updated);
  return changed;
}

/**
 * Tops up every routine to a week ahead. Kept out of undo history: undoing
 * must not remove a routine's copies. Null when nothing was due.
 */
export function fillRoutines(state: EditorState, today: string): Transaction | null {
  const routines = readRoutines(state.doc);
  if (!routines.length || !validDay(today)) return null;
  const tr = state.tr;
  if (!fillInto(tr, routines, today)) return null;
  return tr.setMeta("addToHistory", false);
}

type RoutineCopy = { pos: number; node: ProseMirrorNode; day: string | null };

function routineCopies(doc: ProseMirrorNode, id: string): RoutineCopy[] {
  const copies: RoutineCopy[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "taskItem" && node.attrs.routine === id) copies.push({ pos, node, day: dayAtPosition(doc, pos) });
  });
  return copies;
}

/** Deletes a task item, or its whole list when it is the only item. */
function deleteTask(tr: Transaction, pos: number) {
  const item = tr.doc.nodeAt(pos);
  if (!item) return;
  const $pos = tr.doc.resolve(pos);
  if ($pos.parent.type.name === "taskList" && $pos.parent.childCount === 1) {
    const start = $pos.before($pos.depth);
    tr.delete(start, start + $pos.parent.nodeSize);
  } else {
    tr.delete(pos, pos + item.nodeSize);
  }
}

/** Removes day headers after `after` that were left with nothing under them. */
function dropEmptyDays(tr: Transaction, days: Set<string>) {
  for (const day of [...days].sort().reverse()) {
    const section = daySection(tr.doc, day);
    if (!section || section.header.node.textContent.trim()) continue;
    // Hidden blocks at the end of the plan are not part of the day.
    const trailing = section.members.findIndex(block => HIDDEN_TYPES.has(block.node.type.name));
    const members = trailing === -1 ? section.members : section.members.slice(0, trailing);
    if (members.some(block => block.node.type.name !== "paragraph" || block.node.textContent.trim())) continue;
    const last = members.at(-1) ?? section.header;
    tr.delete(section.header.pos, last.pos + last.node.nodeSize);
  }
}

/** Deletes the open copies after `after`, and their days if that left them empty. */
function removeLaterCopies(tr: Transaction, id: string, after: string, keep?: (day: string) => boolean) {
  const days = new Set<string>();
  const doomed = routineCopies(tr.doc, id).filter(
    copy => copy.day && copy.day > after && copy.node.attrs.checked !== true && !keep?.(copy.day),
  );
  for (const copy of doomed.reverse()) {
    deleteTask(tr, copy.pos);
    days.add(copy.day!);
  }
  dropEmptyDays(tr, days);
}

/**
 * Makes the task at `position` repeat, or changes how an existing routine
 * repeats. The task must sit under a day: that day is where the routine
 * starts. Its open copies after that day are rewritten for the new schedule.
 */
export function setRoutine(state: EditorState, position: number, schedule: RoutineSchedule, today: string): Transaction | null {
  const item = state.doc.nodeAt(position);
  const start = dayAtPosition(state.doc, position);
  const text = item?.firstChild?.textContent.trim().replace(/\s+/g, " ") ?? "";
  if (item?.type.name !== "taskItem" || !start || !text || !validDay(today)) return null;
  const routines = sanitizeRoutines([{ id: "check", text, ...schedule, start, through: start }]);
  if (!routines.length) return null;

  const tr = state.tr;
  const existingId = typeof item.attrs.routine === "string" && item.attrs.routine ? item.attrs.routine : null;
  const id = existingId ?? crypto.randomUUID();
  const routine: Routine = { ...routines[0], id };
  tr.setNodeMarkup(position, undefined, { ...item.attrs, routine: id });
  const kept = readRoutines(tr.doc).filter(entry => entry.id !== id);
  if (existingId) {
    // Copies that still fit the new schedule stay, with any edits made to them.
    removeLaterCopies(tr, id, start, day => routineOnDay(routine, day));
    const latest = routineCopies(tr.doc, id).map(copy => copy.day).filter((day): day is string => !!day).sort().at(-1);
    routine.through = latest && latest > start ? latest : start;
  }
  writeRoutines(tr, [...kept, routine]);
  fillInto(tr, readRoutines(tr.doc), today);
  return tr;
}

/** Stops the routine of the task at `position`: later open copies go, done ones stay as plain tasks. */
export function stopRoutine(state: EditorState, position: number): Transaction | null {
  const item = state.doc.nodeAt(position);
  const id = item?.type.name === "taskItem" ? item.attrs.routine : null;
  if (typeof id !== "string" || !id) return null;
  const from = dayAtPosition(state.doc, position) ?? "";
  const tr = state.tr;
  removeLaterCopies(tr, id, from);
  for (const copy of routineCopies(tr.doc, id)) {
    tr.setNodeMarkup(copy.pos, undefined, { ...copy.node.attrs, routine: null });
  }
  writeRoutines(tr, readRoutines(tr.doc).filter(entry => entry.id !== id));
  return tr;
}

/** The routine the task at `position` belongs to, if any. */
export function routineAt(doc: ProseMirrorNode, position: number): Routine | null {
  const id = doc.nodeAt(position)?.attrs.routine;
  return typeof id === "string" ? readRoutines(doc).find(routine => routine.id === id) ?? null : null;
}
