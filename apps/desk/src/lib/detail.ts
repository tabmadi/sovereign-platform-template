// The detail of one task, per DSK-062, DSK-065, DSK-067, and DSK-068.

import type { Forge } from "./forge";
import { type HistoryLine, history } from "./history";
import { isEndedSprint, type MilestoneStyle, milestoneStyle } from "./milestones";
import { type Task, toTask } from "./task";
import type { Comment, Label, TrackedTime } from "./types";

export type MilestoneOption = { id: number; title: string };

export type TaskDetail = {
  task: Task;
  /** The description as HTML that the forge rendered and sanitized. */
  bodyHtml: string;
  forgeUrl: string;
  comments: (Comment & { html: string })[];
  history: HistoryLine[];
  times: TrackedTime[];
  seconds: number;
  labels: Label[];
  running: boolean;
  /** The people that the repository lets a person assign. */
  people: string[];
  /** The open milestones of the repository, and the current one even when it is closed. */
  milestones: MilestoneOption[];
  milestoneId: number;
  /** How the repository names its milestones, per DSK-047. */
  style: MilestoneStyle;
};

export async function loadTaskDetail(f: Forge, repo: string, number: number): Promise<TaskDetail> {
  const [issue, comments, events, times, labels, watches, people, milestones, teams] =
    await Promise.all([
      f.issue(repo, number),
      f.comments(repo, number),
      f.timeline(repo, number),
      f.issueTimes(repo, number),
      f.orgLabels(),
      f.stopwatches(),
      f.assignees(repo),
      f.milestones(repo),
      f.teams(),
    ]);
  const [bodyHtml, ...commentHtml] = await Promise.all([
    issue.body ? f.markdown(issue.body, repo) : Promise.resolve(""),
    ...comments.map((c) => f.markdown(c.body, repo)),
  ]);
  const current = issue.milestone;
  return {
    task: toTask(issue, (login) => teams[login] ?? []),
    bodyHtml: bodyHtml ?? "",
    forgeUrl: issue.html_url,
    comments: comments.map((c, i) => ({ ...c, html: commentHtml[i] ?? "" })),
    history: history(events),
    times: [...times].sort((a, b) => b.created.localeCompare(a.created)),
    seconds: times.reduce((sum, t) => sum + t.time, 0),
    labels,
    running: watches.some((w) => w.repo_name === repo && w.issue_index === number),
    people: people.map((p) => p.login).sort((a, b) => a.localeCompare(b)),
    milestones: milestoneOptions(milestones, current?.id ?? 0, new Date()),
    milestoneId: current?.id ?? 0,
    style: milestoneStyle(milestones.map((m) => m.title)),
  };
}

/**
 * The milestones that a person can choose: the open ones by title, and the current one even when it is closed. An
 * ended sprint is not offered, so no task moves into one, per DSK-047.
 */
export function milestoneOptions(
  list: readonly { id: number; title: string; state: "open" | "closed" }[],
  currentId: number,
  now: Date,
): MilestoneOption[] {
  return list
    .filter((m) => m.id === currentId || (m.state === "open" && !isEndedSprint(m.title, now)))
    .map((m) => ({ id: m.id, title: m.title }))
    .sort((a, b) => a.title.localeCompare(b.title));
}
