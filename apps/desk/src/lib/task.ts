// A task is a forge issue with its scoped labels read as fields, per DSK-020 to DSK-023 and DSK-039.

import { isoDate, parseSprint } from "./sprint";
import type { Issue, Label, Milestone } from "./types";

export const SCOPES = ["status", "team", "kind", "priority"] as const;
export type Scope = (typeof SCOPES)[number];

export type Field = { value: string; conflict: boolean };

export type Task = {
  key: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  state: "open" | "closed";
  labels: Label[];
  fields: Record<Scope, Field>;
  assignees: string[];
  milestone: string;
  /** The issue's own due date, else the last day of its sprint, per DSK-023. */
  due: string;
  /** Whether `due` comes from the sprint and not from the issue. */
  dueFromSprint: boolean;
  created: string;
  updated: string;
};

/** The value of a scoped label name, or an empty value when the name has no scope. */
export function scopeValue(name: string): string {
  const parsed = scopeOf(name);
  return parsed ? parsed.value : "";
}

export function scopeOf(name: string): { scope: string; value: string } | null {
  const slash = name.indexOf("/");
  if (slash <= 0 || slash === name.length - 1) {
    return null;
  }
  return { scope: name.slice(0, slash), value: name.slice(slash + 1) };
}

/** The value of a field. Two labels in one scope give the first by name, marked as in conflict. */
export function fieldOf(labels: readonly Label[], scope: Scope): Field {
  const values = labels
    .map((label) => scopeOf(label.name))
    .filter((parsed) => parsed?.scope === scope)
    .map((parsed) => parsed?.value ?? "")
    .sort((a, b) => a.localeCompare(b));
  return { value: values[0] ?? "", conflict: values.length > 1 };
}

export function isPullRequest(issue: Issue): boolean {
  return issue.pull_request !== undefined && issue.pull_request !== null;
}

/** The due date of a task: its own, else the last day of its sprint, per DSK-023. */
export function dueOf(
  due: string | null,
  milestone: Milestone | null,
): { due: string; dueFromSprint: boolean } {
  if (due) {
    return { due, dueFromSprint: false };
  }
  const sprint = milestone ? parseSprint(milestone.title) : null;
  if (!(milestone && sprint)) {
    return { due: "", dueFromSprint: false };
  }
  return { due: milestone.due_on ?? `${isoDate(sprint.end)}T23:59:59Z`, dueFromSprint: true };
}

export function toTask(issue: Issue): Task {
  const { labels } = issue;
  const fields = Object.fromEntries(
    SCOPES.map((scope) => [scope, fieldOf(labels, scope)]),
  ) as Record<Scope, Field>;
  return {
    key: `${issue.repository.name}#${issue.number}`,
    repo: issue.repository.name,
    number: issue.number,
    title: issue.title,
    url: issue.html_url,
    state: issue.state,
    labels,
    fields,
    assignees: (issue.assignees ?? []).map((user) => user.login).sort((a, b) => a.localeCompare(b)),
    milestone: issue.milestone ? issue.milestone.title : "",
    ...dueOf(issue.due_date, issue.milestone),
    created: issue.created_at,
    updated: issue.updated_at,
  };
}

/** The desk page of a task. */
export function taskHref(task: Pick<Task, "repo" | "number">): string {
  return `/tasks/${encodeURIComponent(task.repo)}/${task.number}`;
}

/** The tasks of a list of issues. Pull requests are dropped, per DSK-022. */
export function toTasks(issues: readonly Issue[]): Task[] {
  return issues.filter((issue) => !isPullRequest(issue)).map(toTask);
}

/** Whether an open task is past its due date, per DSK-039. */
export function isOverdue(task: Task, now: Date): boolean {
  return task.state === "open" && task.due !== "" && new Date(task.due).getTime() < now.getTime();
}

const PRIORITY_ORDER = ["critical", "urgent", "high", "medium", "normal", "low"];

/** The sort rank of a priority value. Known values first, then others by name, then no priority. */
export function priorityRank(value: string): [number, string] {
  if (value === "") {
    return [PRIORITY_ORDER.length + 1, ""];
  }
  const known = PRIORITY_ORDER.indexOf(value);
  return known >= 0 ? [known, ""] : [PRIORITY_ORDER.length, value];
}

export function comparePriority(a: string, b: string): number {
  const [ra, na] = priorityRank(a);
  const [rb, nb] = priorityRank(b);
  return ra - rb || na.localeCompare(nb);
}

/** My work, per DSK-030: by priority, then by due date with no date last, then by number. */
export function sortMyWork(tasks: readonly Task[]): Task[] {
  return [...tasks].sort(
    (a, b) =>
      comparePriority(a.fields.priority.value, b.fields.priority.value) ||
      compareText(a.due, b.due) ||
      a.key.localeCompare(b.key),
  );
}

/** Triage, per DSK-031: the open tasks with `status/triage`, oldest first. */
export function triage(tasks: readonly Task[]): Task[] {
  return tasks
    .filter(
      (task) =>
        task.state === "open" && task.labels.some((label) => label.name === "status/triage"),
    )
    .sort((a, b) => a.created.localeCompare(b.created));
}

/** Text order with the empty value last. */
export function compareText(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  if (a === "") {
    return 1;
  }
  if (b === "") {
    return -1;
  }
  return a.localeCompare(b);
}
