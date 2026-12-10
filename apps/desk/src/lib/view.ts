// A view of the table: its filters, sort, and grouping, held in the URL, per DSK-032 to DSK-035.

import { holds, sprints } from "./sprint";
import { comparePriority, compareText, SCOPES, type Scope, type Task } from "./task";

export const SORT_KEYS = [
  "title",
  "repo",
  ...SCOPES,
  "assignee",
  "milestone",
  "due",
  "updated",
  "created",
] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export const GROUP_KEYS = [...SCOPES, "assignee", "milestone", "repo"] as const;
export type GroupKey = (typeof GROUP_KEYS)[number];

/** The value `-` in a filter means the field is empty. */
export const NONE = "-";

export type View = {
  state: "open" | "closed" | "all";
  fields: Partial<Record<Scope, string[]>>;
  assignee: string[];
  milestone: string[];
  q: string;
  sort: SortKey;
  dir: "asc" | "desc";
  group: GroupKey | "";
};

export const DEFAULT_VIEW: View = {
  state: "open",
  fields: {},
  assignee: [],
  milestone: [],
  q: "",
  sort: "updated",
  dir: "desc",
  group: "",
};

function list(params: URLSearchParams, key: string): string[] {
  return params
    .getAll(key)
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter((value) => value !== "");
}

function oneOf<T extends string>(value: string | null, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

export function parseView(params: URLSearchParams): View {
  const fields: Partial<Record<Scope, string[]>> = {};
  for (const scope of SCOPES) {
    const values = list(params, scope);
    if (values.length > 0) {
      fields[scope] = values;
    }
  }
  return {
    state: oneOf(params.get("state"), ["open", "closed", "all"], DEFAULT_VIEW.state),
    fields,
    assignee: list(params, "assignee"),
    milestone: list(params, "milestone"),
    q: (params.get("q") ?? "").trim(),
    sort: oneOf(params.get("sort"), SORT_KEYS, DEFAULT_VIEW.sort),
    dir: oneOf(params.get("dir"), ["asc", "desc"], params.get("sort") ? "asc" : DEFAULT_VIEW.dir),
    group: oneOf(params.get("group"), [...GROUP_KEYS, ""], ""),
  };
}

/** The query string of a view. Defaults are left out, so a short URL is a plain view. */
export function viewToParams(view: View): URLSearchParams {
  const params = new URLSearchParams();
  if (view.state !== DEFAULT_VIEW.state) {
    params.set("state", view.state);
  }
  for (const scope of SCOPES) {
    const values = view.fields[scope];
    if (values && values.length > 0) {
      params.set(scope, values.join(","));
    }
  }
  if (view.assignee.length > 0) {
    params.set("assignee", view.assignee.join(","));
  }
  if (view.milestone.length > 0) {
    params.set("milestone", view.milestone.join(","));
  }
  if (view.q) {
    params.set("q", view.q);
  }
  if (view.sort !== DEFAULT_VIEW.sort || view.dir !== DEFAULT_VIEW.dir) {
    params.set("sort", view.sort);
    params.set("dir", view.dir);
  }
  if (view.group) {
    params.set("group", view.group);
  }
  return params;
}

function matches(values: string[] | undefined, actual: string[]): boolean {
  if (!values || values.length === 0) {
    return true;
  }
  if (actual.length === 0) {
    return values.includes(NONE);
  }
  return actual.some((value) => values.includes(value));
}

export function filterTasks(tasks: readonly Task[], view: View): Task[] {
  const q = view.q.toLowerCase();
  return tasks.filter(
    (task) =>
      (view.state === "all" || task.state === view.state) &&
      SCOPES.every((scope) =>
        matches(view.fields[scope], task.fields[scope].value ? [task.fields[scope].value] : []),
      ) &&
      matches(view.assignee, task.assignees) &&
      matches(view.milestone, task.milestone ? [task.milestone] : []) &&
      (q === "" || task.title.toLowerCase().includes(q) || task.key.toLowerCase().includes(q)),
  );
}

export function fieldValue(task: Task, key: SortKey | GroupKey): string {
  switch (key) {
    case "title":
      return task.title;
    case "repo":
      return task.repo;
    case "assignee":
      return task.assignees[0] ?? "";
    case "milestone":
      return task.milestone;
    case "due":
      return task.due;
    case "updated":
      return task.updated;
    case "created":
      return task.created;
    default:
      return task.fields[key].value;
  }
}

/** Every matching task in the order of one column, with the empty value last in both directions, per DSK-033. */
export function sortTasks(tasks: readonly Task[], key: SortKey, dir: "asc" | "desc"): Task[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...tasks].sort((a, b) => {
    const va = fieldValue(a, key);
    const vb = fieldValue(b, key);
    if (va === "" || vb === "") {
      return compareText(va, vb) || a.key.localeCompare(b.key);
    }
    const order = key === "priority" ? comparePriority(va, vb) : va.localeCompare(vb);
    return sign * order || a.key.localeCompare(b.key);
  });
}

export function applyView(tasks: readonly Task[], view: View): Task[] {
  return sortTasks(filterTasks(tasks, view), view.sort, view.dir);
}

export type Group = { value: string; tasks: Task[] };

/** One section for each value, in order, and the empty value last, per DSK-034. Order inside a group is kept. */
export function groupTasks(tasks: readonly Task[], key: GroupKey): Group[] {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    const values =
      key === "assignee"
        ? task.assignees.length > 0
          ? task.assignees
          : [""]
        : [fieldValue(task, key)];
    for (const value of values) {
      groups.set(value, [...(groups.get(value) ?? []), task]);
    }
  }
  const order = key === "priority" ? comparePriority : compareText;
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "" || b === "" ? compareText(a, b) : order(a, b)))
    .map(([value, items]) => ({ value, tasks: items }));
}

/** The scopes that the board filters by. Status is its columns, so it is not a filter, per DSK-044. */
export const BOARD_SCOPES: readonly Scope[] = ["kind", "team", "priority"];

/**
 * The view of the board, per DSK-044: open tasks, ordered by priority, and no status filter. With no `milestone` in
 * the URL, it shows the sprint that holds today. An empty `milestone` shows every milestone.
 */
export function boardView(
  params: URLSearchParams,
  milestoneTitles: readonly string[],
  now: Date,
): View {
  const view = parseView(params);
  const { status: _status, ...fields } = view.fields;
  const current = sprints(milestoneTitles).find((s) => holds(s, now));
  return {
    ...view,
    fields,
    state: "open",
    sort: "priority",
    dir: "asc",
    group: "",
    milestone: params.has("milestone") || !current ? view.milestone : [current.title],
  };
}
