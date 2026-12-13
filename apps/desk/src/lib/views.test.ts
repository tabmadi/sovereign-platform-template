import { describe, expect, it } from "vitest";
import { columns, movedLabels, statusLabels } from "./board";
import { milestoneOptions } from "./detail";
import { lastEndedSprint, milestoneStyle, splitBySprint } from "./milestones";
import { isOverdue, sortMyWork, type Task, toTasks } from "./task";
import type { Issue, Label } from "./types";
import {
  applyView,
  boardView,
  DEFAULT_VIEW,
  filterTasks,
  groupTasks,
  parseView,
  sortHref,
  sortTasks,
  stateOf,
  viewToParams,
} from "./view";

let nextId = 1;
const label = (name: string): Label => ({ id: nextId++, name, color: "cccccc" });
const L = {
  todo: label("status/todo"),
  doing: label("status/doing"),
  triage: label("status/triage"),
  bug: label("kind/bug"),
  chore: label("kind/chore"),
};

/** The forge teams of the people in these tests, per DSK-087. */
const TEAMS: Record<string, string[]> = {
  ana: ["sales"],
  bo: ["product"],
  cy: ["product", "sales"],
};
const person = (login: string) => ({ id: login.length, login });
const SALES = { assignees: [person("ana")] };
const PRODUCT = { assignees: [person("bo")] };

function issue(n: number, labels: Label[], extra: Partial<Issue> = {}): Issue {
  return {
    id: n,
    number: n,
    title: `Task ${n}`,
    body: "",
    html_url: `https://forge.test/acme/api/issues/${n}`,
    state: "open",
    labels,
    assignees: [],
    milestone: null,
    due_date: null,
    created_at: `2026-01-${String(n).padStart(2, "0")}T00:00:00Z`,
    updated_at: `2026-02-${String(n).padStart(2, "0")}T00:00:00Z`,
    repository: { name: "api", owner: "acme", full_name: "acme/api" },
    ...extra,
  };
}

const tasks = (...issues: Issue[]): Task[] => toTasks(issues, (login) => TEAMS[login] ?? []);

describe("fields", () => {
  it("DSK-020 a scoped label is the value of its field", () => {
    const [t] = tasks(issue(1, [L.doing, L.bug, label("team/sales"), label("misc")]));
    expect(t?.fields.status).toEqual({ value: "doing", conflict: false });
    expect(t?.fields.kind.value).toBe("bug");
    expect(t?.fields.team.value).toBe("");
    expect(Object.keys(t?.fields ?? {})).toEqual(["status", "kind", "team"]);
  });

  it("DSK-087 the team of a task is the readable forge teams of its assignees", () => {
    const [one, two, unknown, none] = tasks(
      issue(1, [], SALES),
      issue(2, [], { assignees: [person("ana"), person("bo")] }),
      issue(3, [], { assignees: [person("zed")] }),
      issue(4, []),
    );
    expect(one?.fields.team).toEqual({ value: "sales", conflict: false });
    expect(two?.teams).toEqual(["product", "sales"]);
    expect(two?.fields.team.value).toBe("product, sales");
    expect(unknown?.fields.team.value).toBe("");
    expect(none?.teams).toEqual([]);
  });

  it("DSK-021 two labels in one scope give the first by name, in conflict", () => {
    const [t] = tasks(issue(1, [L.todo, L.doing]));
    expect(t?.fields.status).toEqual({ value: "doing", conflict: true });
  });

  it("DSK-023 a task with no due date shows the last day of its sprint, marked as from the sprint", () => {
    const sprint = {
      id: 1,
      title: "Sprint 2026-W46",
      state: "open" as const,
      open_issues: 0,
      closed_issues: 0,
    };
    const [own, fromDue, fromName, release, none] = tasks(
      issue(1, [], {
        due_date: "2026-11-12T00:00:00Z",
        milestone: { ...sprint, due_on: "2026-11-22T23:59:59Z" },
      }),
      issue(2, [], { milestone: { ...sprint, due_on: "2026-11-22T23:59:59Z" } }),
      issue(3, [], { milestone: { ...sprint, due_on: null } }),
      issue(4, [], {
        milestone: { ...sprint, title: "Release 2", due_on: "2026-12-01T00:00:00Z" },
      }),
      issue(5, []),
    );
    expect([own, fromDue, fromName, release, none].map((t) => [t?.due, t?.dueFromSprint])).toEqual([
      ["2026-11-12T00:00:00Z", false],
      ["2026-11-22T23:59:59Z", true],
      ["2026-11-22T23:59:59Z", true],
      ["", false],
      ["", false],
    ]);
    expect(fromDue && isOverdue(fromDue, new Date("2026-11-23T08:00:00Z"))).toBe(true);
    expect(
      sortMyWork([none, fromDue, own].filter((t) => t !== undefined)).map((t) => t.number),
    ).toEqual([1, 2, 5]);
  });

  it("DSK-022 a pull request is never a task", () => {
    const list = tasks(
      issue(1, []),
      issue(2, [], { pull_request: { merged: false } }),
      issue(3, [], { pull_request: null }),
    );
    expect(list.map((t) => t.number)).toEqual([1, 3]);
  });
});

describe("views", () => {
  it("DSK-086 my work is ordered by due date, with no due date last", () => {
    const list = tasks(
      issue(1, [], { due_date: "2026-03-01T00:00:00Z" }),
      issue(2, []),
      issue(3, [], { due_date: "2026-04-01T00:00:00Z" }),
      issue(4, [], { due_date: "2026-03-15T00:00:00Z" }),
      issue(5, []),
    );
    expect(sortMyWork(list).map((t) => t.number)).toEqual([1, 4, 3, 2, 5]);
  });

  it("DSK-046 the table filters by status with Closed, field, assignee, milestone, and text", () => {
    const list = tasks(
      issue(1, [], {
        assignees: [person("ana")],
        milestone: {
          id: 1,
          title: "M1",
          state: "open",
          open_issues: 0,
          closed_issues: 0,
          due_on: null,
        },
      }),
      issue(2, [], { title: "Fix login" }),
      issue(3, [L.doing], { state: "closed" }),
      issue(4, [L.doing]),
    );
    const view = (q: string) => parseView(new URLSearchParams(q));
    expect(filterTasks(list, view("")).map((t) => t.number)).toEqual([1, 2, 4]);
    expect(filterTasks(list, view("status=doing")).map((t) => t.number)).toEqual([4]);
    expect(filterTasks(list, view("status=closed")).map((t) => t.number)).toEqual([3]);
    expect(filterTasks(list, view("status=doing,closed")).map((t) => t.number)).toEqual([3, 4]);
    expect(filterTasks(list, view("status=-")).map((t) => t.number)).toEqual([1, 2]);
    expect(
      [view(""), view("status=doing"), view("status=closed"), view("status=doing,closed")].map(
        stateOf,
      ),
    ).toEqual(["open", "open", "closed", "all"]);
    expect(filterTasks(list, view("team=sales")).map((t) => t.number)).toEqual([1]);
    expect(filterTasks(list, view("team=-")).map((t) => t.number)).toEqual([2, 4]);
    expect(filterTasks(list, view("team=-&status=closed")).map((t) => t.number)).toEqual([3]);
    expect(filterTasks(list, view("assignee=ana")).map((t) => t.number)).toEqual([1]);
    expect(filterTasks(list, view("assignee=-")).map((t) => t.number)).toEqual([2, 4]);
    expect(filterTasks(list, view("milestone=M1")).map((t) => t.number)).toEqual([1]);
    expect(filterTasks(list, view("q=LOGIN")).map((t) => t.number)).toEqual([2]);
  });

  it("DSK-048 a column header sorts by its column, and a second click reverses it", () => {
    const view = parseView(new URLSearchParams("team=sales&q=x"));
    expect(sortHref(view, "due", "/table")).toEqual({
      href: "/table?team=sales&q=x&sort=due&dir=asc",
      active: null,
    });
    const byDue = parseView(new URLSearchParams("team=sales&q=x&sort=due&dir=asc"));
    expect(sortHref(byDue, "due", "/table")).toEqual({
      href: "/table?team=sales&q=x&sort=due&dir=desc",
      active: "asc",
    });
    expect(sortHref(byDue, "title", "/table").active).toBeNull();
  });

  it("DSK-033 a sort orders every task, and an empty value is last in both directions", () => {
    const list = tasks(issue(1, [], SALES), issue(2, []), issue(3, [], PRODUCT));
    expect(sortTasks(list, "team", "asc").map((t) => t.number)).toEqual([3, 1, 2]);
    expect(sortTasks(list, "team", "desc").map((t) => t.number)).toEqual([1, 3, 2]);
  });

  it("DSK-034 a grouping has one section for each value with the empty value last", () => {
    const list = tasks(
      issue(1, [], SALES),
      issue(2, []),
      issue(3, [], PRODUCT),
      issue(4, [], SALES),
      issue(5, [], { assignees: [person("cy")] }),
    );
    expect(groupTasks(list, "team").map((g) => [g.value, g.tasks.length])).toEqual([
      ["product", 2],
      ["sales", 3],
      ["", 1],
    ]);
  });

  it("DSK-035 the URL holds the whole view, and the same URL gives the same view", () => {
    const view = parseView(
      new URLSearchParams(
        "team=sales,product&status=closed&sort=due&dir=desc&group=kind&q=api&assignee=-",
      ),
    );
    expect(view).toMatchObject({
      fields: { team: ["sales", "product"], status: ["closed"] },
      sort: "due",
      dir: "desc",
      group: "kind",
      q: "api",
      assignee: ["-"],
    });
    expect(parseView(viewToParams(view))).toEqual(view);
    expect(viewToParams(DEFAULT_VIEW).toString()).toBe("");
    const list = tasks(issue(1, [], SALES), issue(2, [], PRODUCT));
    expect(applyView(list, parseView(viewToParams(view)))).toEqual(applyView(list, view));
  });

  it("DSK-039 an open task past its due date is overdue, and a closed one is not", () => {
    const now = new Date("2026-05-10T12:00:00Z");
    const [late, later, closed, none] = tasks(
      issue(1, [], { due_date: "2026-05-09T00:00:00Z" }),
      issue(2, [], { due_date: "2026-05-11T00:00:00Z" }),
      issue(3, [], { due_date: "2026-05-01T00:00:00Z", state: "closed" }),
      issue(4, []),
    );
    expect([late, later, closed, none].map((t) => t && isOverdue(t, now))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });
});

describe("board", () => {
  const labels = [L.todo, L.doing, L.triage, L.bug, label("status/review")];

  it("DSK-036 the columns follow the status order setting, then names, then no status", () => {
    expect(statusLabels(labels, ["triage", "todo", "doing"]).map((l) => l.name)).toEqual([
      "status/triage",
      "status/todo",
      "status/doing",
      "status/review",
    ]);
    const cols = columns(tasks(issue(1, [L.doing]), issue(2, [])), labels, []);
    expect(cols.map((c) => [c.value, c.tasks.map((t) => t.number)])).toEqual([
      ["doing", [1]],
      ["review", []],
      ["todo", []],
      ["triage", []],
      ["", [2]],
    ]);
  });

  it("DSK-037 a move leaves the target as the only status label and keeps the rest", () => {
    expect(movedLabels([L.todo, L.doing, L.bug, L.chore], L.triage)).toEqual([
      L.bug.id,
      L.chore.id,
      L.triage.id,
    ]);
    expect(movedLabels([L.todo, L.bug], null)).toEqual([L.bug.id]);
  });
});

describe("board filters", () => {
  const titles = ["Sprint 2026-W46", "Sprint 2026-W48", "Release 2"];
  const now = new Date("2026-11-12T10:00:00Z");

  it("DSK-044 the board filters like the table without status, and shows the current sprint first", () => {
    const view = boardView(
      new URLSearchParams("status=doing&team=sales&q=x&sort=title&group=team"),
      titles,
      now,
    );
    expect(view).toMatchObject({
      fields: { team: ["sales"] },
      q: "x",
      sort: "due",
      dir: "asc",
      group: "",
      milestone: ["Sprint 2026-W46"],
    });
    expect(boardView(new URLSearchParams("milestone="), titles, now).milestone).toEqual([]);
    expect(boardView(new URLSearchParams("milestone=Release 2"), titles, now).milestone).toEqual([
      "Release 2",
    ]);
    expect(boardView(new URLSearchParams(""), ["Release 2"], now).milestone).toEqual([]);
  });
});

describe("milestone styles", () => {
  const now = new Date("2026-11-25T10:00:00Z");

  it("DSK-047 desk names milestones by the style it finds, and pickers offer no ended sprint", () => {
    expect(milestoneStyle(["Sprint 2026-W46", "Sprint 2026-W48"])).toBe("sprint");
    expect(milestoneStyle(["Release 2", "Q1 goals"])).toBe("flow");
    expect(milestoneStyle(["Sprint 2026-W46", "Release 2"])).toBe("mixed");
    expect(milestoneStyle([])).toBe("flow");
    expect(splitBySprint([{ title: "Release 2" }, { title: "Sprint 2026-W48" }])).toEqual({
      sprints: [{ title: "Sprint 2026-W48" }],
      others: [{ title: "Release 2" }],
    });
    const list = [
      { id: 1, title: "Sprint 2026-W46", state: "open" as const },
      { id: 2, title: "Sprint 2026-W48", state: "open" as const },
      { id: 3, title: "Release 2", state: "open" as const },
      { id: 4, title: "Release 1", state: "closed" as const },
    ];
    expect(milestoneOptions(list, 0, now).map((m) => m.id)).toEqual([3, 2]);
    expect(milestoneOptions(list, 1, now).map((m) => m.id)).toEqual([3, 1, 2]);
  });

  it("DSK-049 the leftover filter finds the last sprint that ended", () => {
    expect(
      lastEndedSprint(["Sprint 2026-W44", "Sprint 2026-W46", "Sprint 2026-W48", "Release 2"], now),
    ).toBe("Sprint 2026-W46");
    expect(lastEndedSprint(["Sprint 2026-W48"], now)).toBeNull();
  });
});
