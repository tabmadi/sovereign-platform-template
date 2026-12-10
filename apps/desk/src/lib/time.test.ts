import { describe, expect, it } from "vitest";
import { roadmap } from "./roadmap";
import { chooseSprint, parseSprint, sprintStats, sprints } from "./sprint";
import { toTasks } from "./task";
import {
  byDay,
  formatDuration,
  parseDuration,
  report,
  toCsv,
  toReportEntry,
  validEntry,
  weekOf,
} from "./time";
import type { Issue, Label, Milestone, TrackedTime } from "./types";

const iso = (d: Date) => d.toISOString().slice(0, 10);

function issue(n: number, labels: Label[], extra: Partial<Issue> = {}): Issue {
  return {
    id: n,
    number: n,
    title: `Task ${n}`,
    body: "",
    html_url: "",
    state: "open",
    labels,
    assignees: [],
    milestone: null,
    due_date: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    repository: { name: "api", owner: "acme", full_name: "acme/api" },
    ...extra,
  };
}

type EntryOf = { user?: string; labels?: Label[] };

function entry(id: number, created: string, time: number, of: EntryOf = {}): TrackedTime {
  const { user = "ana", labels = [] } = of;
  return { id, created, time, user_name: user, issue_id: id, issue: issue(id, labels) };
}

describe("sprints", () => {
  it("DSK-040 a sprint name gives the Monday of its ISO week and the Sunday 13 days later", () => {
    const s = parseSprint("Sprint 2026-W46");
    expect(s && [iso(s.start), iso(s.end), s.start.getUTCDay(), s.end.getUTCDay()]).toEqual([
      "2026-11-09",
      "2026-11-22",
      1,
      0,
    ]);
    const w01 = parseSprint("Sprint 2026-W01");
    expect(w01 ? iso(w01.start) : null).toBe("2025-12-29");
    expect(parseSprint("Sprint 2027-W53")).toBeNull();
    expect(parseSprint("Sprint 2026-W53")).not.toBeNull();
    expect(parseSprint("Release 1")).toBeNull();
  });

  it("DSK-041 the sprint of today, else the next one, else the last one", () => {
    const list = sprints(["Sprint 2026-W46", "Release", "Sprint 2026-W48", "Sprint 2026-W46"]);
    expect(list.map((s) => s.title)).toEqual(["Sprint 2026-W46", "Sprint 2026-W48"]);
    expect(chooseSprint(list, new Date("2026-11-22T23:00:00Z"))?.title).toBe("Sprint 2026-W46");
    expect(chooseSprint(list, new Date("2026-11-01T00:00:00Z"))?.title).toBe("Sprint 2026-W46");
    expect(chooseSprint(list, new Date("2026-11-24T00:00:00Z"))?.title).toBe("Sprint 2026-W48");
    expect(chooseSprint(list, new Date("2027-01-01T00:00:00Z"))?.title).toBe("Sprint 2026-W48");
    expect(chooseSprint([], new Date())).toBeNull();
  });

  it("DSK-042 the sprint numbers: days left, closed share, and time in its dates", () => {
    const sprint = parseSprint("Sprint 2026-W46");
    if (!sprint) {
      throw new Error("no sprint");
    }
    const ms: Milestone = {
      id: 1,
      title: sprint.title,
      state: "open",
      open_issues: 0,
      closed_issues: 0,
      due_on: null,
    };
    const list = toTasks([
      issue(1, [], { milestone: ms }),
      issue(2, [], { milestone: ms, state: "closed" }),
      issue(3, [], { milestone: ms, state: "closed" }),
      issue(4, []),
    ]);
    const entries = [
      entry(1, "2026-11-08T23:59:00Z", 600),
      entry(2, "2026-11-09T00:00:00Z", 3600),
      entry(3, "2026-11-22T23:00:00Z", 1800),
      entry(4, "2026-11-23T00:00:00Z", 900),
    ];
    const stats = sprintStats(sprint, list, entries, new Date("2026-11-20T10:00:00Z"));
    expect(stats).toEqual({
      daysLeft: 3,
      taskCount: 3,
      closed: 2,
      closedShare: 2 / 3,
      seconds: 5400,
    });
    expect(sprintStats(sprint, list, entries, new Date("2026-12-01T00:00:00Z")).daysLeft).toBe(0);
    expect(sprintStats(sprint, list, entries, new Date("2026-11-01T00:00:00Z")).daysLeft).toBe(14);
  });

  it("DSK-043 the roadmap shows each milestone name once with the counts of every repository", () => {
    const m = (
      title: string,
      due: string | null,
      counts: [number, number],
      state: "open" | "closed" = "open",
    ): Milestone => ({
      id: 0,
      title,
      state,
      open_issues: counts[0],
      closed_issues: counts[1],
      due_on: due,
    });
    const rows = roadmap(
      new Map([
        ["web", [m("Release 2", "2026-06-01T00:00:00Z", [2, 1]), m("Someday", null, [1, 0])]],
        [
          "api",
          [
            m("Release 2", "2026-06-03T00:00:00Z", [1, 3]),
            m("Release 1", "2026-03-01T00:00:00Z", [0, 4], "closed"),
          ],
        ],
      ]),
    );
    expect(
      rows.map((r) => [r.title, r.due.slice(0, 10), r.open, r.closed, r.repos.join(","), r.state]),
    ).toEqual([
      ["Release 1", "2026-03-01", 0, 4, "api", "closed"],
      ["Release 2", "2026-06-03", 3, 4, "api,web", "open"],
      ["Someday", "", 1, 0, "web", "open"],
    ]);
  });
});

describe("time", () => {
  it("DSK-052 a typed length becomes seconds", () => {
    expect(parseDuration("1h 30m")).toBe(5400);
    expect(parseDuration("1h30m")).toBe(5400);
    expect(parseDuration("45m")).toBe(2700);
    expect(parseDuration("2h")).toBe(7200);
    expect(parseDuration("1:15")).toBe(4500);
    expect(parseDuration("1.5")).toBe(5400);
    expect(parseDuration("soon")).toBeNull();
    expect(formatDuration(5400)).toBe("1h 30m");
  });

  it("DSK-053 an entry must be more than zero and at most 24 hours", () => {
    expect(validEntry("30m")).toEqual({ ok: true, seconds: 1800 });
    expect(validEntry("0m").ok).toBe(false);
    expect(validEntry("25h").ok).toBe(false);
    expect(validEntry("24h")).toEqual({ ok: true, seconds: 86_400 });
    expect(validEntry("abc").ok).toBe(false);
    expect(validEntry("").ok).toBe(false);
  });

  it("DSK-054 my week runs Monday to Sunday with a total for each day", () => {
    const week = weekOf(new Date("2026-11-12T15:00:00Z"));
    expect([iso(week.start), iso(week.end)]).toEqual(["2026-11-09", "2026-11-16"]);
    expect(iso(weekOf(new Date("2026-11-15T23:00:00Z")).start)).toBe("2026-11-09");
    const days = byDay(
      [
        entry(1, "2026-11-09T08:00:00Z", 600),
        entry(2, "2026-11-09T18:00:00Z", 1200),
        entry(3, "2026-11-15T23:59:00Z", 60),
      ],
      week,
    );
    expect(days.map((d) => [d.date, d.seconds])).toEqual([
      ["2026-11-09", 1800],
      ["2026-11-10", 0],
      ["2026-11-11", 0],
      ["2026-11-12", 0],
      ["2026-11-13", 0],
      ["2026-11-14", 0],
      ["2026-11-15", 60],
    ]);
  });

  const acme: Label = { id: 1, name: "client/acme", color: "fff" };
  const sales: Label = { id: 2, name: "team/sales", color: "fff" };
  const entries = [
    toReportEntry(entry(1, "2026-11-09T08:00:00Z", 3600, { labels: [acme, sales] }), "work"),
    toReportEntry(entry(2, "2026-11-10T08:00:00Z", 1800, { user: "omid", labels: [acme] }), "api"),
    toReportEntry(entry(3, "2026-11-10T09:00:00Z", 900), "api"),
  ];

  it("DSK-055 the report sums the entries by person, client, team, and task", () => {
    const r = report(entries);
    expect(r.allSeconds).toBe(6300);
    expect(r.person).toEqual([
      { key: "ana", seconds: 4500 },
      { key: "omid", seconds: 1800 },
    ]);
    expect(r.team).toEqual([
      { key: "sales", seconds: 3600 },
      { key: "", seconds: 2700 },
    ]);
    expect(r.task.map((t) => t.key)).toEqual(["work#1 Task 1", "api#2 Task 2", "api#3 Task 3"]);
  });

  it("DSK-056 the export has one CSV row for each entry, and a formula is not run", () => {
    const csv = toCsv([
      ...entries,
      {
        ...entries[2],
        id: 9,
        task: '=HYPERLINK("x"), "quoted"',
        seconds: 60,
      } as (typeof entries)[number],
    ]);
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe("date,person,client,team,repo,task_number,task,hours,seconds");
    expect(lines).toHaveLength(5);
    expect(lines[1]).toBe("2026-11-09,ana,acme,sales,work,1,Task 1,1.00,3600");
    expect(lines.some((l) => l.includes(`"'=HYPERLINK(""x""), ""quoted"""`))).toBe(true);
  });

  it("DSK-057 an entry on a task with no client label has no client", () => {
    expect(entries.map((e) => e.client)).toEqual(["acme", "acme", ""]);
    expect(report(entries).client).toEqual([
      { key: "acme", seconds: 5400 },
      { key: "", seconds: 900 },
    ]);
    expect(
      toReportEntry(
        { id: 5, created: "2026-11-09T00:00:00Z", time: 60, user_name: "ana", issue_id: 5 },
        "api",
      ).client,
    ).toBe("");
  });
});
