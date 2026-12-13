// The reads that several pages share.
import "server-only";

import { milestoneOptions } from "./detail";
import type { Forge, IssueQuery } from "./forge";
import { type MilestoneStyle, milestoneStyle } from "./milestones";
import type { RepoOptions } from "./plan";
import { type Task, type TeamsOf, toTasks } from "./task";
import type { Label, Milestone, Repo } from "./types";

/** The color of a team in a chip. A team is not a label, so it has no color of its own. */
const TEAM_COLOR = "dddddd";

/**
 * The forge teams of each person, per DSK-087. Each team also joins the labels as a `team/` entry, so a filter or a
 * chip lists it like a field. These entries never reach a write to the forge.
 */
export async function teamsAndLabels(f: Forge): Promise<{ teamsOf: TeamsOf; labels: Label[] }> {
  const [byPerson, labels] = await Promise.all([f.teams(), f.orgLabels()]);
  const names = [...new Set(Object.values(byPerson).flat())].sort((a, b) => a.localeCompare(b));
  return {
    teamsOf: (login) => byPerson[login] ?? [],
    labels: [
      ...labels,
      ...names.map((name, i) => ({ id: -1 - i, name: `team/${name}`, color: TEAM_COLOR })),
    ],
  };
}

export async function tasksAndLabels(
  f: Forge,
  query: IssueQuery,
): Promise<{ tasks: Task[]; labels: Label[]; cut: boolean }> {
  const [page, { teamsOf, labels }] = await Promise.all([f.searchIssues(query), teamsAndLabels(f)]);
  return { tasks: toTasks(page.items, teamsOf), labels, cut: page.cut };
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
