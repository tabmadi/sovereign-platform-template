// Sprints are milestones named `Sprint <year>-W<week>`, per ADR-0115 and DSK-040 to DSK-042. Dates are in UTC.

import type { Task } from "./task";
import type { TrackedTime } from "./types";

export type Sprint = { title: string; start: Date; end: Date };

const DAY = 86_400_000;
const NAME = /^Sprint (?<year>\d{4})-W(?<week>\d{2})$/u;

/** The Monday of an ISO week, at 00:00 UTC. */
export function isoWeekMonday(year: number, week: number): Date {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const day = jan4.getUTCDay() || 7;
  return new Date(jan4.getTime() - (day - 1) * DAY + (week - 1) * 7 * DAY);
}

/** The number of ISO weeks in a year: 53 when the year starts or ends on a Thursday. */
function weeksIn(year: number): number {
  const day = (y: number, m: number, d: number): number => new Date(Date.UTC(y, m, d)).getUTCDay();
  return day(year, 0, 1) === 4 || day(year, 11, 31) === 4 ? 53 : 52;
}

export function parseSprint(title: string): Sprint | null {
  const match = NAME.exec(title.trim());
  if (!match) {
    return null;
  }
  const year = Number(match.groups?.["year"]);
  const week = Number(match.groups?.["week"]);
  if (week < 1 || week > weeksIn(year)) {
    return null;
  }
  const start = isoWeekMonday(year, week);
  return { title: title.trim(), start, end: new Date(start.getTime() + 13 * DAY) };
}

/** The sprints of a list of milestone titles, once each, by start date. */
export function sprints(titles: readonly string[]): Sprint[] {
  const seen = new Map<string, Sprint>();
  for (const title of titles) {
    const sprint = parseSprint(title);
    if (sprint && !seen.has(sprint.title)) {
      seen.set(sprint.title, sprint);
    }
  }
  return [...seen.values()].sort((a, b) => a.start.getTime() - b.start.getTime());
}

function endOfDay(date: Date): number {
  return date.getTime() + DAY - 1;
}

export function holds(sprint: Sprint, now: Date): boolean {
  return sprint.start.getTime() <= now.getTime() && now.getTime() <= endOfDay(sprint.end);
}

/** The sprint that holds today, else the next one, else the last one, per DSK-041. */
export function chooseSprint(list: readonly Sprint[], now: Date): Sprint | null {
  return (
    list.find((s) => holds(s, now)) ??
    list.find((s) => s.start.getTime() > now.getTime()) ??
    list[list.length - 1] ??
    null
  );
}

export type SprintStats = {
  daysLeft: number;
  taskCount: number;
  closed: number;
  closedShare: number;
  seconds: number;
};

/** The numbers of the sprint view, per DSK-042 and DSK-045. Time counts the entries made from its first day to its last, whatever the milestone of their task. */
export function sprintStats(
  sprint: Sprint,
  tasks: readonly Task[],
  entries: readonly TrackedTime[],
  now: Date,
): SprintStats {
  const inSprint = tasks.filter((task) => task.milestone === sprint.title);
  const closed = inSprint.filter((task) => task.state === "closed").length;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const daysLeft = Math.max(
    0,
    Math.round((sprint.end.getTime() - Math.max(today, sprint.start.getTime())) / DAY) + 1,
  );
  const seconds = entries
    .filter((entry) => {
      const at = new Date(entry.created).getTime();
      return at >= sprint.start.getTime() && at <= endOfDay(sprint.end);
    })
    .reduce((sum, entry) => sum + entry.time, 0);
  return {
    daysLeft: today > sprint.end.getTime() ? 0 : daysLeft,
    taskCount: inSprint.length,
    closed,
    closedShare: inSprint.length === 0 ? 0 : closed / inSprint.length,
    seconds,
  };
}

export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
