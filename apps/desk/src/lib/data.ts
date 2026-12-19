// The reads that several pages share.
import "server-only";

import { milestoneOptions } from "./detail";
import type { Forge, IssueQuery } from "./forge";
import { type MilestoneStyle, milestoneStyle } from "./milestones";
import type { RepoOptions } from "./plan";
import { type Task, toTasks } from "./task";
import type { Label, Milestone, Repo } from "./types";

export async function tasksAndLabels(
  f: Forge,
  query: IssueQuery,
): Promise<{ tasks: Task[]; labels: Label[]; cut: boolean }> {
  const [page, labels] = await Promise.all([f.searchIssues(query), f.orgLabels()]);
  return { tasks: toTasks(page.items), labels, cut: page.cut };
}

/** The repositories that hold issues. */
export async function issueRepos(f: Forge): Promise<Repo[]> {
  return (await f.repos()).filter((repo) => repo.has_issues !== false && repo.archived !== true);
}

export async function milestonesByRepo(
  f: Forge,
  repos: readonly Repo[],
): Promise<Map<string, Milestone[]>> {
  const lists = await Promise.all(
    repos.map(async (repo) => [repo.name, await f.milestones(repo.name)] as const),
  );
  return new Map(lists);
}

/** The labels of the organization, grouped by scope, for a form. */
export function labelGroups<S extends string>(
  labels: readonly Label[],
  scopes: readonly S[],
): { scope: S; labels: Label[] }[] {
  return scopes.map((scope) => ({
    scope,
    labels: labels
      .filter((l) => l.name.startsWith(`${scope}/`))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));
}

/** The picker options of each repository that holds a task, per DSK-065. */
export async function planOptions(
  f: Forge,
  repos: readonly string[],
  byRepo: ReadonlyMap<string, readonly Milestone[]> = new Map(),
): Promise<Record<string, RepoOptions>> {
  const entries = await Promise.all(
    [...new Set(repos)].map(async (repo) => {
      const [people, milestones] = await Promise.all([
        f.assignees(repo),
        byRepo.get(repo) ?? f.milestones(repo),
      ]);
      const options: RepoOptions = {
        people: people.map((p) => p.login).sort((a, b) => a.localeCompare(b)),
        milestones: milestoneOptions(milestones, 0, new Date()),
      };
      return [repo, options] as const;
    }),
  );
  return Object.fromEntries(entries);
}

/** Every task with its labels, the milestones of each repository, and the picker options, for the table and board. */
export async function planningData(
  f: Forge,
  query: IssueQuery,
): Promise<{
  tasks: Task[];
  labels: Label[];
  cut: boolean;
  milestoneTitles: string[];
  style: MilestoneStyle;
  options: Record<string, RepoOptions>;
}> {
  const [{ tasks, labels, cut }, repos] = await Promise.all([
    tasksAndLabels(f, query),
    issueRepos(f),
  ]);
  const byRepo = await milestonesByRepo(f, repos);
  const options = await planOptions(
    f,
    tasks.map((t) => t.repo),
    byRepo,
  );
  const milestoneTitles = [...new Set([...byRepo.values()].flat().map((m) => m.title))].sort(
    (a, b) => a.localeCompare(b),
  );
  return { tasks, labels, cut, milestoneTitles, style: milestoneStyle(milestoneTitles), options };
}
