// A view of the table: its filters, sort, and grouping, held in the URL, per DSK-033 to DSK-035 and DSK-046 to DSK-048.

import { holds, sprints } from "./sprint";
import { compareText, SCOPES, type Scope, type Task } from "./task";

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

/** The status filter value for closed tasks, per DSK-046. A closed task is done, whatever its labels. */
export const CLOSED = "closed";

export type View = {
  fields: Partial<Record<Scope, string[]>>;
  assignee: string[];
  milestone: string[];
  q: string;
  sort: SortKey;
  dir: "asc" | "desc";
  group: GroupKey | "";
};

export const DEFAULT_VIEW: View = {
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

/** Whether a value is one of the options. */
export function isOneOf<T extends string>(options: readonly T[], value: string | null): value is T {
  return value !== null && (options as readonly string[]).includes(value);
}

function oneOf<T extends string>(value: string | null, options: readonly T[], fallback: T): T {
  return isOneOf(options, value) ? value : fallback;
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

/**
 * The forge state that a view needs, per DSK-046. With no status chosen, a view shows open tasks. `closed` adds the
 * closed tasks, and any other status value means open tasks with that status.
 */
export function stateOf(view: View): "open" | "closed" | "all" {
  const status = view.fields.status ?? [];
  if (!status.includes(CLOSED)) {
    return "open";
  }
  return status.length === 1 ? "closed" : "all";
}

function statusMatches(values: string[] | undefined, task: Task): boolean {
  if (task.state === "closed") {
    return values?.includes(CLOSED) ?? false;
  }
  const open = (values ?? []).filter((v) => v !== CLOSED);
  if (values && values.length > 0 && open.length === 0) {
    return false;
  }
  return matches(open, task.fields.status.value ? [task.fields.status.value] : []);
}

function valuesOf(task: Task, scope: Scope): string[] {
  return task.fields[scope].value ? [task.fields[scope].value] : [];
}

export function filterTasks(tasks: readonly Task[], view: View): Task[] {
  const q = view.q.toLowerCase();
  return tasks.filter(
    (task) =>
      statusMatches(view.fields.status, task) &&
      SCOPES.filter((scope) => scope !== "status").every((scope) =>
        matches(view.fields[scope], valuesOf(task, scope)),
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
    return sign * va.localeCompare(vb) || a.key.localeCompare(b.key);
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
  return [...groups.entries()]
    .sort(([a], [b]) => compareText(a, b))
    .map(([value, items]) => ({ value, tasks: items }));
}

/** The scopes that the board filters by. Status is its columns, so it is not a filter, per DSK-044. */
export const BOARD_SCOPES: readonly Scope[] = ["kind"];

/**
 * The view of the board, per DSK-044: open tasks, ordered by due date, and no status filter. With no `milestone` in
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
    sort: "due",
    dir: "asc",
    group: "",
    milestone: params.has("milestone") || !current ? view.milestone : [current.title],
  };
}

/**
 * The URL of a column header, per DSK-048. A new column sorts ascending. The column that sorts the view now reverses its
 * order. Every filter of the view stays.
 */
export function sortHref(
  view: View,
  key: SortKey,
  path: string,
): { href: string; active: "asc" | "desc" | null } {
  const active = view.sort === key ? view.dir : null;
  const dir = active === "asc" ? "desc" : "asc";
  const params = viewToParams({ ...view, sort: key, dir });
  if (!params.has("sort")) {
    params.set("sort", key);
    params.set("dir", dir);
  }
  return { href: `${path}?${params.toString()}`, active };
}
