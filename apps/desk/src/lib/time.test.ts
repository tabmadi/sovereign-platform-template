import { describe, expect, it } from "vitest";
import {
  buckets,
  filterEntries,
  grid,
  gridCsv,
  parseReport,
  reportParams,
  sprintOfDate,
} from "./report-view";
import { chooseSprint, parseSprint, sprintStats, sprints } from "./sprint";
import { toTasks } from "./task";
import {
  byDay,
  entriesCsv,
  formatDuration,
  parseDuration,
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
});

/** The forge teams of the people in the report, per DSK-089. */
const TEAMS: Record<string, string[]> = {
  ana: ["sales"],
  omid: ["sales"],
  cy: ["product", "sales"],
};
const teamsOf = (login: string) => TEAMS[login] ?? [];
const bug: Label = { id: 3, name: "kind/bug", color: "fff" };
const W46 = parseSprint("Sprint 2026-W46");
const W48 = parseSprint("Sprint 2026-W48");
const list = [W46, W48].filter((s) => s !== null);
const sprintOf = sprintOfDate(list);
const entries = [
  toReportEntry(
    entry(1, "2026-11-09T08:00:00Z", 3600, { labels: [bug] }),
    "app",
    sprintOf,
    teamsOf,
  ),
  toReportEntry(entry(2, "2026-11-10T08:00:00Z", 1800, { user: "omid" }), "api", sprintOf, teamsOf),
  toReportEntry(entry(3, "2026-11-24T09:00:00Z", 900, { user: "zed" }), "api", sprintOf, teamsOf),
  toReportEntry(entry(4, "2026-12-08T09:00:00Z", 60, { user: "zed" }), "api", sprintOf, teamsOf),
];
const at = (q: string, now = "2026-11-11T12:00:00Z") =>
  parseReport(new URLSearchParams(q), new Date(now), list);

describe("time report", () => {
  it("DSK-045 an entry counts in the sprint whose dates hold its date", () => {
    expect(entries.map((e) => e.sprint)).toEqual([
      "Sprint 2026-W46",
      "Sprint 2026-W46",
      "Sprint 2026-W48",
      "",
    ]);
    const sprint = W46;
    if (!sprint) {
      throw new Error("no sprint");
    }
    const outside = toTasks([issue(9, [])]);
    expect(
      sprintStats(
        sprint,
        outside,
        [entry(9, "2026-11-12T10:00:00Z", 600)],
        new Date("2026-11-12T12:00:00Z"),
      ).seconds,
    ).toBe(600);
  });

  it("DSK-080 a period is a preset or a custom range, and this week is the default", () => {
    const span = (q: string, now?: string) => {
      const r = at(q, now);
      return [r.preset, r.from, r.to];
    };
    expect(span("")).toEqual(["this-week", "2026-11-09", "2026-11-15"]);
    expect(span("period=last-week")).toEqual(["last-week", "2026-11-02", "2026-11-08"]);
    expect(span("period=this-sprint")).toEqual(["this-sprint", "2026-11-09", "2026-11-22"]);
    expect(span("period=last-sprint", "2026-11-25T00:00:00Z")).toEqual([
      "last-sprint",
      "2026-11-09",
      "2026-11-22",
    ]);
    expect(span("period=this-month")).toEqual(["this-month", "2026-11-01", "2026-11-30"]);
    expect(span("from=2026-11-03&to=2026-11-05")).toEqual(["custom", "2026-11-03", "2026-11-05"]);
    expect(span("from=2026-11-05&to=2026-11-03")).toEqual([
      "this-week",
      "2026-11-09",
      "2026-11-15",
    ]);
  });

  it("DSK-081 the filters and the grouping live in the URL, and the same URL gives the same view", () => {
    const q = at("period=this-month&team=sales&kind=-&group=task&person=ana");
    expect(q.filters).toEqual({ team: "sales", kind: "-", person: "ana" });
    expect(q.group).toBe("task");
    expect(reportParams(q).toString()).toBe(
      "period=this-month&person=ana&team=sales&kind=-&group=task",
    );
    expect(reportParams(at(reportParams(q).toString()))).toEqual(reportParams(q));
    expect(filterEntries(entries, at("period=this-month&person=omid")).map((e) => e.id)).toEqual([
      2,
    ]);
    expect(filterEntries(entries, at("period=this-month&kind=-")).map((e) => e.id)).toEqual([2, 3]);
    expect(
      filterEntries(entries, at("period=this-month&sprint=Sprint 2026-W48")).map((e) => e.id),
    ).toEqual([3]);
    expect(reportParams(at("")).toString()).toBe("");
  });

  it("DSK-089 the team of an entry is the readable forge teams of its person, and a filter matches each", () => {
    const both = toReportEntry(
      entry(5, "2026-11-11T08:00:00Z", 600, { user: "cy" }),
      "app",
      sprintOf,
      teamsOf,
    );
    expect([both.team, entries.find((e) => e.id === 3)?.team]).toEqual(["product, sales", ""]);
    const month = [...entries, both];
    expect(filterEntries(month, at("period=this-month&team=product")).map((e) => e.id)).toEqual([
      5,
    ]);
    expect(filterEntries(month, at("period=this-month&team=sales")).map((e) => e.id)).toEqual([
      1, 2, 5,
    ]);
    expect(filterEntries(month, at("period=this-month&team=-")).map((e) => e.id)).toEqual([3]);
  });

  it("DSK-082 the chart has one bar for each group, longest first", () => {
    const g = grid(
      filterEntries(entries, at("period=this-month")),
      "person",
      buckets(new Date("2026-11-01T00:00:00Z"), new Date("2026-12-01T00:00:00Z")),
    );
    expect(g.rows.map((r) => [r.key, r.seconds])).toEqual([
      ["ana", 3600],
      ["omid", 1800],
      ["zed", 900],
    ]);
  });

  it("DSK-083 the grid has a column for each day up to 14 days, else for each week, and totals", () => {
    const week = at("");
    expect(buckets(week.since, week.before).map((b) => b.key)).toEqual([
      "2026-11-09",
      "2026-11-10",
      "2026-11-11",
      "2026-11-12",
      "2026-11-13",
      "2026-11-14",
      "2026-11-15",
    ]);
    const month = at("period=this-month");
    const cols = buckets(month.since, month.before);
    expect(cols.map((b) => b.key)).toEqual([
      "2026-11-01",
      "2026-11-02",
      "2026-11-09",
      "2026-11-16",
      "2026-11-23",
      "2026-11-30",
    ]);
    const g = grid(filterEntries(entries, month), "team", cols);
    expect(g.rows.map((r) => [r.key, r.cells, r.seconds])).toEqual([
      ["sales", [0, 0, 5400, 0, 0, 0], 5400],
      ["", [0, 0, 0, 0, 900, 0], 900],
    ]);
    expect(g.rows.at(0)?.children.map((c) => c.key)).toEqual(["app#1 Task 1", "api#2 Task 2"]);
    expect(g.columnSeconds).toEqual([0, 0, 5400, 0, 900, 0]);
    expect(g.seconds).toBe(6300);
    const byTask = grid(filterEntries(entries, month), "task", cols);
    expect(byTask.rows.at(0)?.children.map((c) => c.key)).toEqual(["2026-11-09 ana"]);
  });

  it("DSK-084 the export is the shown entries or the shown grid, and a formula is not run", () => {
    const csv = entriesCsv([
      ...entries.slice(0, 2),
      {
        ...entries[2],
        id: 9,
        task: '=HYPERLINK("x"), "quoted"',
        seconds: 60,
      } as (typeof entries)[number],
    ]);
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe("date,person,team,kind,sprint,repo,task_number,task,hours,seconds");
    expect(lines[1]).toBe("2026-11-09,ana,sales,bug,Sprint 2026-W46,app,1,Task 1,1.00,3600");
    expect(lines.some((l) => l.includes(`"'=HYPERLINK(""x""), ""quoted"""`))).toBe(true);
    const week = at("");
    const cols = buckets(week.since, week.before);
    const g = grid(filterEntries(entries, week), "person", cols);
    expect(gridCsv(g, cols, "person").trimEnd().split("\r\n")).toEqual([
      "person,2026-11-09,2026-11-10,2026-11-11,2026-11-12,2026-11-13,2026-11-14,2026-11-15,total",
      "ana,1.00,0.00,0.00,0.00,0.00,0.00,0.00,1.00",
      "omid,0.00,0.50,0.00,0.00,0.00,0.00,0.00,0.50",
      "total,1.00,0.50,0.00,0.00,0.00,0.00,0.00,1.50",
    ]);
  });
});
