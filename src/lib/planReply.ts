import { guessDay, validDay } from "@/lib/documentDays";
import type { ScheduledTask } from "@/lib/scheduleInsert";

/**
 * Replying to the morning email adds tasks: one per line, with an optional
 * day and time ("Dentist Thursday 3pm"). Parsing is plain rules, no AI, so it
 * costs nothing and works the same every time.
 */

/** Most tasks one reply can add. */
export const MAX_REPLY_TASKS = 20;

const TOKEN = /^[a-z0-9]{20,64}$/;

/** The personal reply-to address for the morning email. */
export function planReplyAddress(token: string, domain: string) {
  return `plan-${token}@${domain}`;
}

/** The token in a `plan-<token>@domain` address among `addresses`, if any. */
export function planReplyToken(addresses: string[], domain: string) {
  const suffix = `@${domain.toLowerCase()}`;
  for (const raw of addresses) {
    const address = (/<([^>]+)>/.exec(raw)?.[1] ?? raw).trim().toLowerCase();
    if (!address.endsWith(suffix) || !address.startsWith("plan-")) continue;
    const token = address.slice("plan-".length, -suffix.length);
    if (TOKEN.test(token)) return token;
  }
  return null;
}

/** The bare address in `Name <a@b.c>` or `a@b.c`, lowercased. */
export function emailAddress(value: string) {
  return (/<([^>]+)>/.exec(value)?.[1] ?? value).trim().toLowerCase();
}

/** Lines of what they wrote, without the quoted email, signature or blank lines. */
export function replyLines(text: string) {
  const lines: string[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    // Where mail apps start the quoted message or a signature.
    if (/^on\b.+\bwrote:?$/i.test(line) || /^-{2,}\s*(original message|forwarded message)/i.test(line)) break;
    if (/^(from|sent|to|subject|date):\s/i.test(line) && lines.length) break;
    if (line === "--" || line === "-- " || /^sent from my /i.test(line)) break;
    if (line.startsWith(">")) continue;
    if (line) lines.push(line);
  }
  return lines;
}

const WEEKDAYS = "monday|tuesday|wednesday|thursday|friday|saturday|sunday";
const SHORT_WEEKDAYS: Record<string, string> = {
  mon: "monday", tue: "tuesday", tues: "tuesday", wed: "wednesday", thu: "thursday",
  thur: "thursday", thurs: "thursday", fri: "friday", sat: "saturday", sun: "sunday",
};
const MONTHS = "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec";

/** Day phrases, longest first, each resolved by `guessDay`. */
const DAY_PATTERNS = [
  /\b(?:on\s+)?(day after tomorrow)\b/i,
  /\b(?:on\s+)?(today|tonight|tomorrow)\b/i,
  new RegExp(`\\b(?:on\\s+)?((?:next|this)\\s+(?:${WEEKDAYS}))\\b`, "i"),
  new RegExp(`\\b(?:on\\s+)?((?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?)\\b`, "i"),
  new RegExp(`\\b(?:on\\s+)?(\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})\\.?(?:\\s+\\d{4})?)\\b`, "i"),
  /\b(?:on\s+)?(\d{4}-\d{2}-\d{2})\b/,
  new RegExp(`\\b(?:on\\s+)?(${WEEKDAYS})\\b`, "i"),
  new RegExp(`\\b(?:on\\s+)?(${Object.keys(SHORT_WEEKDAYS).join("|")})\\.?(?=\\s|$|,)`, "i"),
];

const TIME_PATTERNS: { pattern: RegExp; read: (match: RegExpExecArray) => string | null }[] = [
  {
    pattern: /\b(?:at\s+)?(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/i,
    read: ([, hour, minute = "00", half]) => {
      const value = Number(hour);
      if (value < 1 || value > 12) return null;
      const hours = (value % 12) + (half.toLowerCase() === "pm" ? 12 : 0);
      return `${String(hours).padStart(2, "0")}:${minute}`;
    },
  },
  {
    pattern: /\b(?:at\s+)?([01]?\d|2[0-3])[:.]([0-5]\d)\b/,
    read: ([, hour, minute]) => `${hour.padStart(2, "0")}:${minute}`,
  },
  { pattern: /\b(?:at\s+)?(noon|midday)\b/i, read: () => "12:00" },
];

function cut(text: string, match: RegExpExecArray) {
  return `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`;
}

/** One reply line as a task for a day, or null if nothing is left to do. */
export function parseReplyLine(line: string, today: string): ScheduledTask | null {
  if (!validDay(today)) return null;
  let text = line.replace(/^\s*(?:[-*•]|\d+[.)]|\[\s?\])\s*/, "");
  let date = today;
  for (const pattern of DAY_PATTERNS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const phrase = match[1].toLowerCase();
    const resolved = phrase === "tonight"
      ? today
      : guessDay(SHORT_WEEKDAYS[phrase.replace(/\.$/, "")] ?? phrase, today);
    if (!resolved) continue;
    date = resolved;
    text = cut(text, match);
    break;
  }
  let time: string | null = null;
  for (const { pattern, read } of TIME_PATTERNS) {
    const match = pattern.exec(text);
    const value = match ? read(match) : null;
    if (!match || !value) continue;
    time = value;
    text = cut(text, match);
    break;
  }
  const task = text.replace(/\s+/g, " ").replace(/\s+([,.;:!?])/g, "$1").replace(/^[\s,.;:-]+|[\s,;:-]+$/g, "").trim();
  return task ? { date, time, task } : null;
}

/** Every task in a reply, at most `MAX_REPLY_TASKS`. */
export function parseReply(text: string, today: string): ScheduledTask[] {
  return replyLines(text)
    .map(line => parseReplyLine(line, today))
    .filter((task): task is ScheduledTask => !!task)
    .slice(0, MAX_REPLY_TASKS);
}
