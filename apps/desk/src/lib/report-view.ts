// The time report as one view held in the URL, per DSK-080 to DSK-084: a period, filters, a grouping, a chart, and a
// timesheet grid. Days and weeks are in UTC.

import { holds, isoDate, type Sprint } from "./sprint";
import { csvRows, period, type ReportEntry, toHours, weekOf } from "./time";

const DAY = 86_400_000;
/** A period of up to this many days shows one column for each day, and a longer one shows weeks. */
const MAX_DAY_COLUMNS = 14;

export const PRESETS = [
  "this-week",
  "last-week",
  "this-sprint",
  "last-sprint",
  "this-month",
] as const;
export type Preset = (typeof PRESETS)[number];

export const REPORT_GROUPS = ["person", "team", "kind", "task", "repo", "sprint"] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];

export const REPORT_FILTERS = ["person", "team", "kind", "sprint"] as const;
export type ReportFilter = (typeof REPORT_FILTERS)[number];

/** The value `-` in a filter means the field is empty. */
export const EMPTY_VALUE = "-";

export type ReportQuery = {
  preset: Preset | "custom";
  from: string;
  to: string;
  since: Date;
  before: Date;
  filters: Partial<Record<ReportFilter, string>>;
  group: ReportGroup;
};

type Span = { since: Date; before: Date };

function days(since: Date, before: Date): Span & { from: string; to: string } {
  return { since, before, from: isoDate(since), to: isoDate(new Date(before.getTime() - DAY)) };
}

function sprintSpan(sprint: Sprint): Span {
  return { since: sprint.start, before: new Date(sprint.end.getTime() + DAY) };
}

/** The dates of a preset. A sprint preset with no such sprint gives this week. */
export function presetSpan(preset: Preset, now: Date, list: readonly Sprint[]): Span {
  const week = weekOf(now);
  const index = list.findIndex((s) => holds(s, now));
  switch (preset) {
    case "last-week":
      return { since: new Date(week.start.getTime() - 7 * DAY), before: week.start };
    case "this-sprint":
      return index >= 0 && list[index]
        ? sprintSpan(list[index])
        : { since: week.start, before: week.end };
    case "last-sprint": {
      const before =
        index >= 0
          ? list[index - 1]
          : [...list].reverse().find((s) => s.end.getTime() < now.getTime());
      return before ? sprintSpan(before) : { since: week.start, before: week.end };
    }
    case "this-month": {
      const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      return { since, before: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)) };
    }
    default:
      return { since: week.start, before: week.end };
  }
}

/** The report view of a URL, per DSK-080 and DSK-081. A custom `from` and `to` win over a preset. The default is this week. */
export function parseReport(
  params: URLSearchParams,
  now: Date,
  list: readonly Sprint[],
): ReportQuery {
  const filters: Partial<Record<ReportFilter, string>> = {};
  for (const key of REPORT_FILTERS) {
    const value = (params.get(key) ?? "").trim();
    if (value !== "") {
      filters[key] = value;
    }
  }
  const groupParam = params.get("group");
  const group = REPORT_GROUPS.includes(groupParam as ReportGroup)
    ? (groupParam as ReportGroup)
    : "person";
  const from = params.get("from");
  const to = params.get("to");
  if (from && to) {
    const p = period(from, to, now);
    if (p.from === from && p.to === to) {
      return { preset: "custom", ...days(p.since, p.before), filters, group };
    }
  }
  const presetParam = params.get("period");
  const preset = PRESETS.includes(presetParam as Preset) ? (presetParam as Preset) : "this-week";
  const span = presetSpan(preset, now, list);
  return { preset, ...days(span.since, span.before), filters, group };
}

/** The query string of a report view. Defaults are left out. */
export function reportParams(q: ReportQuery, change: Partial<ReportQuery> = {}): URLSearchParams {
  const v = { ...q, ...change };
  const params = new URLSearchParams();
  if (v.preset === "custom") {
    params.set("from", v.from);
    params.set("to", v.to);
  } else if (v.preset !== "this-week") {
    params.set("period", v.preset);
  }
  for (const key of REPORT_FILTERS) {
    const value = v.filters[key];
    if (value) {
      params.set(key, value);
    }
  }
  if (v.group !== "person") {
    params.set("group", v.group);
  }
  return params;
}

/** The sprint whose dates hold a day, per DSK-045. */
export function sprintOfDate(list: readonly Sprint[]): (date: string) => string {
  return (date) => list.find((s) => holds(s, new Date(`${date}T12:00:00Z`)))?.title ?? "";
}

/** The entries of the period that match every filter. `-` matches an empty value. */
export function filterEntries(entries: readonly ReportEntry[], q: ReportQuery): ReportEntry[] {
  const since = isoDate(q.since);
  const before = isoDate(q.before);
  return entries.filter(
    (e) =>
      e.date >= since &&
      e.date < before &&
      REPORT_FILTERS.every((key) => {
        const want = q.filters[key];
        if (want === undefined) {
          return true;
        }
        if (want === EMPTY_VALUE) {
          return e[key] === "";
        }
        // A person in two teams counts in each, per DSK-089.
        return key === "team" ? e.team.split(", ").includes(want) : e[key] === want;
      }),
  );
}

export type Bucket = { key: string; label: string; start: Date; end: Date };

/** The columns of the grid: one for each day up to 14 days, else one for each week that the period touches. */
export function buckets(since: Date, before: Date): Bucket[] {
  const out: Bucket[] = [];
  const span = Math.round((before.getTime() - since.getTime()) / DAY);
  if (span <= MAX_DAY_COLUMNS) {
    for (let i = 0; i < span; i++) {
      const start = new Date(since.getTime() + i * DAY);
      out.push({
        key: isoDate(start),
        label: isoDate(start).slice(5),
        start,
        end: new Date(start.getTime() + DAY),
      });
    }
    return out;
  }
  let start = since;
  while (start.getTime() < before.getTime()) {
    const end = new Date(Math.min(weekOf(start).end.getTime(), before.getTime()));
    out.push({ key: isoDate(start), label: `${isoDate(start).slice(5)}+`, start, end });
    start = end;
  }
  return out;
}

export type GridRow = { key: string; cells: number[]; seconds: number; children: GridRow[] };
export type Grid = { rows: GridRow[]; columnSeconds: number[]; seconds: number };

function taskKey(e: ReportEntry): string {
  return e.number ? `${e.repo}#${e.number} ${e.task}` : "";
}

function groupKey(e: ReportEntry, group: ReportGroup): string {
  return group === "task" ? taskKey(e) : e[group];
}

function rowsOf(
  entries: readonly ReportEntry[],
  keyOf: (e: ReportEntry) => string,
  cols: readonly Bucket[],
  childOf: ((group: readonly ReportEntry[]) => GridRow[]) | null,
): GridRow[] {
  const groups = new Map<string, ReportEntry[]>();
  for (const e of entries) {
    groups.set(keyOf(e), [...(groups.get(keyOf(e)) ?? []), e]);
  }
  return [...groups.entries()]
    .map(([key, list]) => {
      const cells = cols.map((b) =>
        list
          .filter((e) => e.date >= isoDate(b.start) && e.date < isoDate(b.end))
          .reduce((sum, e) => sum + e.seconds, 0),
      );
      return {
        key,
        cells,
        seconds: list.reduce((sum, e) => sum + e.seconds, 0),
        children: childOf ? childOf(list) : [],
      };
    })
    .sort(
      (a, b) =>
        b.seconds - a.seconds ||
        (a.key === "" ? 1 : b.key === "" ? -1 : a.key.localeCompare(b.key)),
    );
}

/**
 * The timesheet grid, per DSK-082 and DSK-083. Each row is a group with a cell for each column and a total. A row holds its tasks,
 * or its entries when the grouping is by task.
 */
export function grid(
  entries: readonly ReportEntry[],
  group: ReportGroup,
  cols: readonly Bucket[],
): Grid {
  const child =
    group === "task"
      ? (list: readonly ReportEntry[]) =>
          rowsOf(list, (e) => `${e.date} ${e.person}`, cols, null).sort((a, b) =>
            a.key.localeCompare(b.key),
          )
      : (list: readonly ReportEntry[]) => rowsOf(list, taskKey, cols, null);
  const rows = rowsOf(entries, (e) => groupKey(e, group), cols, child);
  return {
    rows,
    columnSeconds: cols.map((_, i) => rows.reduce((sum, r) => sum + (r.cells[i] ?? 0), 0)),
    seconds: rows.reduce((sum, r) => sum + r.seconds, 0),
  };
}

/** The grid as CSV: one row for each group, a column for each day or week, a total column, and a total row. */
export function gridCsv(g: Grid, cols: readonly Bucket[], group: ReportGroup): string {
  return csvRows([
    [group, ...cols.map((b) => b.key), "total"],
    ...g.rows.map((r) => [r.key, ...r.cells.map((s) => toHours(s)), toHours(r.seconds)]),
    ["total", ...g.columnSeconds.map((s) => toHours(s)), toHours(g.seconds)],
  ]);
}
