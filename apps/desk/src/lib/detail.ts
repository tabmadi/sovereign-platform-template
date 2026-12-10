// The detail of one task, per DSK-062.

import type { Forge } from "./forge";
import { type Task, toTask } from "./task";
import type { Comment, Label, TrackedTime } from "./types";

export type TaskDetail = {
  task: Task;
  body: string;
  forgeUrl: string;
  comments: Comment[];
  times: TrackedTime[];
  seconds: number;
  labels: Label[];
  running: boolean;
};

export async function loadTaskDetail(f: Forge, repo: string, number: number): Promise<TaskDetail> {
  const [issue, comments, times, labels, watches] = await Promise.all([
    f.issue(repo, number),
    f.comments(repo, number),
    f.issueTimes(repo, number),
    f.orgLabels(),
    f.stopwatches(),
  ]);
  return {
    task: toTask(issue),
    body: issue.body,
    forgeUrl: issue.html_url,
    comments,
    times: [...times].sort((a, b) => b.created.localeCompare(a.created)),
    seconds: times.reduce((sum, t) => sum + t.time, 0),
    labels,
    running: watches.some((w) => w.repo_name === repo && w.issue_index === number),
  };
}
