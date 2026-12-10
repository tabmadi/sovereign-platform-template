// The reads that several pages share.
import "server-only";

import type { Forge, IssueQuery } from "./forge";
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
  return (await f.repos()).filter((repo) => repo.has_issues !== false && !repo.archived);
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
export function labelGroups(
  labels: readonly Label[],
  scopes: readonly string[],
): { scope: string; labels: Label[] }[] {
  return scopes.map((scope) => ({
    scope,
    labels: labels
      .filter((l) => l.name.startsWith(`${scope}/`))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));
}
