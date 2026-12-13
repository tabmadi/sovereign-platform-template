// A task is a forge issue with its scoped labels read as fields, per DSK-020 to DSK-023, DSK-039, and DSK-087.

import { isoDate, parseSprint } from "./sprint";
import type { Issue, Label, Milestone } from "./types";

/** The label scopes of ADR-0115. */
export const LABEL_SCOPES = ["status", "kind"] as const;
/** The fields of a task: its label scopes, and its team, which comes from the forge teams of its assignees. */
export const SCOPES = [...LABEL_SCOPES, "team"] as const;
export type Scope = (typeof SCOPES)[number];

/** The forge teams of each person that the signed-in person can read, by login. */
export type TeamsOf = (login: string) => readonly string[];
const NO_TEAMS: TeamsOf = () => [];

/** The teams of a set of people, by name, with no repeat. */
export function teamsOfPeople(people: readonly string[], teamsOf: TeamsOf): string[] {
  return [...new Set(people.flatMap((login) => teamsOf(login)))].sort((a, b) => a.localeCompare(b));
}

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
  /** The forge teams of the assignees, per DSK-087. */
  teams: string[];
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
export function fieldOf(labels: readonly Label[], scope: string): Field {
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

export function toTask(issue: Issue, teamsOf: TeamsOf = NO_TEAMS): Task {
  const { labels } = issue;
  const assignees = (issue.assignees ?? [])
    .map((user) => user.login)
    .sort((a, b) => a.localeCompare(b));
  const teams = teamsOfPeople(assignees, teamsOf);
  const fields = {
    ...Object.fromEntries(LABEL_SCOPES.map((scope) => [scope, fieldOf(labels, scope)])),
    team: { value: teams.join(", "), conflict: false },
  } as Record<Scope, Field>;
  return {
    key: `${issue.repository.name}#${issue.number}`,
    repo: issue.repository.name,
    number: issue.number,
    title: issue.title,
    url: issue.html_url,
    state: issue.state,
    labels,
    fields,
    assignees,
    teams,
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
export function toTasks(issues: readonly Issue[], teamsOf: TeamsOf = NO_TEAMS): Task[] {
  return issues.filter((issue) => !isPullRequest(issue)).map((issue) => toTask(issue, teamsOf));
}

/** Whether an open task is past its due date, per DSK-039. */
export function isOverdue(task: Task, now: Date): boolean {
  return task.state === "open" && task.due !== "" && new Date(task.due).getTime() < now.getTime();
}

/** My work, per DSK-086: by due date with no date last, then by key. */
export function sortMyWork(tasks: readonly Task[]): Task[] {
  return [...tasks].sort((a, b) => compareText(a.due, b.due) || a.key.localeCompare(b.key));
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
