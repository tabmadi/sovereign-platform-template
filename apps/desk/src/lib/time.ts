// Time from the forge's tracked time, per DSK-052 to DSK-057. Desk stores no entry. Weeks and days are in UTC.

import { fieldOf } from "./task";
import type { TrackedTime } from "./types";

const DAY = 86_400_000;
export const MAX_ENTRY_SECONDS = 24 * 3600;
const CLOCK = /^(?<h>\d{1,2}):(?<m>[0-5]\d)$/u;
const HOURS = /^(?<h>\d+(?:\.\d+)?)$/u;
const PARTS = /^(?:(?<h>\d+(?:\.\d+)?)\s*h)?\s*(?:(?<m>\d+)\s*m)?$/u;
const FORMULA_START = /^[=+\-@\t\r]/u;
const NEEDS_QUOTES = /[",\n\r]/u;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/u;

/** Monday 00:00 to the next Monday 00:00 of the week that holds a date. */
export function weekOf(date: Date): { start: Date; end: Date } {
  const day = date.getUTCDay() || 7;
  const start = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - (day - 1) * DAY,
  );
  return { start, end: new Date(start.getTime() + 7 * DAY) };
}

/** A length typed by a person: `1h 30m`, `1h`, `45m`, `1:30`, or `1.5`, which means hours. Null when it does not parse. */
export function parseDuration(text: string): number | null {
  const value = text.trim().toLowerCase();
  if (value === "") {
    return null;
  }
  const clock = CLOCK.exec(value);
  if (clock) {
    return Number(clock.groups?.h) * 3600 + Number(clock.groups?.m) * 60;
  }
  const hours = HOURS.exec(value);
  if (hours) {
    return Math.round(Number(hours.groups?.h) * 3600);
  }
  const parts = PARTS.exec(value);
  if (parts && (parts.groups?.h !== undefined || parts.groups?.m !== undefined)) {
    return Math.round(Number(parts.groups?.h ?? 0) * 3600) + Number(parts.groups?.m ?? 0) * 60;
  }
  return null;
}

/** The seconds of a new entry, or the reason it is refused, per DSK-053. */
export function validEntry(
  text: string,
): { ok: true; seconds: number } | { ok: false; reason: string } {
  const seconds = parseDuration(text);
  if (seconds === null) {
    return { ok: false, reason: "Write the time as 1h 30m, 45m, or 1:30." };
  }
  if (seconds <= 0) {
    return { ok: false, reason: "The time must be more than zero." };
  }
  if (seconds > MAX_ENTRY_SECONDS) {
    return { ok: false, reason: "One entry can be at most 24 hours." };
  }
  return { ok: true, seconds };
}

export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) {
    return `${m}m`;
  }
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** The entries of a week by day, Monday first, with a total for each day, per DSK-054. */
export function byDay(
  entries: readonly TrackedTime[],
  week: { start: Date },
): { date: string; entries: TrackedTime[]; seconds: number }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const start = week.start.getTime() + i * DAY;
    const inDay = entries.filter((entry) => {
      const at = new Date(entry.created).getTime();
      return at >= start && at < start + DAY;
    });
    return {
      date: new Date(start).toISOString().slice(0, 10),
      entries: inDay,
      seconds: inDay.reduce((acc, e) => acc + e.time, 0),
    };
  });
}

export type ReportEntry = {
  id: number;
  date: string;
  person: string;
  client: string;
  team: string;
  repo: string;
  number: number;
  task: string;
  seconds: number;
};

/** An entry with the fields of its task. A task with no `client/` label has no client, per DSK-057. */
export function toReportEntry(entry: TrackedTime, repo: string): ReportEntry {
  const labels = entry.issue ? entry.issue.labels : [];
  return {
    id: entry.id,
    date: entry.created.slice(0, 10),
    person: entry.user_name,
    client: fieldOf(labels, "client").value,
    team: fieldOf(labels, "team").value,
    repo,
    number: entry.issue ? entry.issue.number : 0,
    task: entry.issue ? entry.issue.title : "",
    seconds: entry.time,
  };
}

export type Totals = { key: string; seconds: number }[];

function sum(entries: readonly ReportEntry[], key: (e: ReportEntry) => string): Totals {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    totals.set(key(entry), (totals.get(key(entry)) ?? 0) + entry.seconds);
  }
  return [...totals.entries()]
    .map(([k, seconds]) => ({ key: k, seconds }))
    .sort((a, b) => b.seconds - a.seconds || a.key.localeCompare(b.key));
}

/** The sums of the time report, per DSK-055. */
export function report(entries: readonly ReportEntry[]): {
  allSeconds: number;
  person: Totals;
  client: Totals;
  team: Totals;
  task: Totals;
} {
  return {
    allSeconds: entries.reduce((s, e) => s + e.seconds, 0),
    person: sum(entries, (e) => e.person),
    client: sum(entries, (e) => e.client),
    team: sum(entries, (e) => e.team),
    task: sum(entries, (e) => (e.number ? `${e.repo}#${e.number} ${e.task}` : "")),
  };
}

function cell(value: string | number): string {
  const text = String(value);
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** The report as CSV, one row for each entry, per DSK-056. A cell that a spreadsheet would run as a formula is quoted. */
export function toCsv(entries: readonly ReportEntry[]): string {
  const header = [
    "date",
    "person",
    "client",
    "team",
    "repo",
    "task_number",
    "task",
    "hours",
    "seconds",
  ];
  const rows = [...entries]
    .sort((a, b) => a.date.localeCompare(b.date) || a.person.localeCompare(b.person) || a.id - b.id)
    .map((e) => [
      e.date,
      e.person,
      e.client,
      e.team,
      e.repo,
      e.number,
      e.task,
      (e.seconds / 3600).toFixed(2),
      e.seconds,
    ]);
  return `${[header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}

/** A period from two `YYYY-MM-DD` values. The end day is included. A bad value gives the current week. */
export function period(
  from: string | null,
  to: string | null,
  now: Date,
): { since: Date; before: Date; from: string; to: string } {
  if (from && to && ISO_DAY.test(from) && ISO_DAY.test(to) && from <= to) {
    const since = new Date(`${from}T00:00:00Z`);
    const before = new Date(new Date(`${to}T00:00:00Z`).getTime() + DAY);
    if (!(Number.isNaN(since.getTime()) || Number.isNaN(before.getTime()))) {
      return { since, before, from, to };
    }
  }
  const week = weekOf(now);
  return {
    since: week.start,
    before: week.end,
    from: week.start.toISOString().slice(0, 10),
    to: new Date(week.end.getTime() - DAY).toISOString().slice(0, 10),
  };
}
