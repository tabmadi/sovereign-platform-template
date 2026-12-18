// The assignees and the milestone of a task, per DSK-015, DSK-065, and DSK-066.

import type { Plan } from "./forge";
import type { Milestone } from "./types";

const LOGIN = /^[A-Za-z0-9_.-]+$/u;
const REPO_NAME = /^[A-Za-z0-9_.-]+$/u;
const TASK_KEY = /^(?<repo>[A-Za-z0-9_.-]+)#(?<number>[1-9]\d*)$/u;

/** The value of a milestone choice that removes the milestone. */
export const NO_MILESTONE = "-";

export type TaskRef = { repo: string; number: number };

/** The people and the open milestones that one repository offers to the pickers. */
export type RepoOptions = { people: string[]; milestones: { id: number; title: string }[] };

/** The plan of a form: the checked people and the chosen milestone ID, or the reason it is refused. */
export function planFromForm(
  people: readonly string[],
  milestone: string,
): { ok: true; plan: Plan } | { ok: false; reason: string } {
  if (!people.every((p) => LOGIN.test(p))) {
    return { ok: false, reason: "Choose people from the list." };
  }
  const id = Number(milestone);
  if (!Number.isInteger(id) || id < 0) {
    return { ok: false, reason: "Choose a milestone from the list." };
  }
  return { ok: true, plan: { assignees: [...new Set(people)], milestone: id } };
}

/** The tasks that a bulk form names as `repo#number`. A bad key is dropped. */
export function taskRefs(keys: readonly string[]): TaskRef[] {
  const out = new Map<string, TaskRef>();
  for (const key of keys) {
    const match = TASK_KEY.exec(key.trim());
    const repo = match?.groups?.["repo"] ?? "";
    if (match && REPO_NAME.test(repo)) {
      out.set(key.trim(), { repo, number: Number(match.groups?.["number"]) });
    }
  }
  return [...out.values()];
}

/**
 * The milestone ID for a title in one repository, per DSK-066. Forgejo keeps milestones for each repository, so the
 * same sprint has another ID in each. `-` removes the milestone, and a repository without that title gives null.
 */
export function milestoneIdFor(title: string, milestones: readonly Milestone[]): number | null {
  if (title === NO_MILESTONE) {
    return 0;
  }
  return milestones.find((m) => m.title === title)?.id ?? null;
}
