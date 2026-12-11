"use server";

// Every write of desk. Each one calls the forge as the signed-in person and keeps nothing, per ADR-0402.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { movedLabels } from "@/lib/board";
import { milestoneIdFor, NO_MILESTONE, planFromForm, taskRefs } from "@/lib/plan";
import { attempt, type FormState, load, reasonOf, valuesOf } from "@/lib/result";
import { forge } from "@/lib/server";
import { newTaskInput } from "@/lib/task-form";
import { entryDay, validEntry } from "@/lib/time";

const REPO_NAME = /^[A-Za-z0-9_.-]+$/u;

function target(form: FormData): { repo: string; number: number } {
  const repo = String(form.get("repo") ?? "");
  const number = Number(form.get("number"));
  if (!(REPO_NAME.test(repo) && Number.isInteger(number)) || number <= 0) {
    throw new Error("desk received no valid task");
  }
  return { repo, number };
}

function refresh(): void {
  revalidatePath("/", "layout");
}

/** A move on the board, per DSK-037. `labelId` is the target status label, or null for no status. */
export async function moveTask(
  repo: string,
  number: number,
  labelId: number | null,
): Promise<FormState> {
  const form = new FormData();
  form.set("repo", repo);
  form.set("number", String(number));
  const t = target(form);
  const state = await attempt(form, async () => {
    const f = await forge();
    const [issue, labels] = await Promise.all([f.issue(t.repo, t.number), f.orgLabels()]);
    const label = labelId === null ? null : (labels.find((l) => l.id === labelId) ?? null);
    if (labelId !== null && !label) {
      throw new Error("desk received no valid status");
    }
    await f.setLabels(t.repo, t.number, movedLabels(issue.labels, label));
  });
  refresh();
  return state;
}

/** The assignees and milestone of a task from its page, per DSK-065. */
export async function setPlan(_: FormState, form: FormData): Promise<FormState> {
  const t = target(form);
  const people = form.getAll("assignee").map(String);
  const parsed = planFromForm(people, String(form.get("milestone") ?? "0"));
  if (!parsed.ok) {
    return { ok: false, error: parsed.reason, values: valuesOf(form) };
  }
  const state = await attempt(form, async () =>
    (await forge()).setPlan(t.repo, t.number, parsed.plan),
  );
  refresh();
  return state;
}

/**
 * One change from a board card or a table row, per DSK-065. A person becomes the only assignee, and `""` removes
 * every assignee. A milestone ID of 0 removes the milestone.
 */
export async function quickPlan(
  repo: string,
  number: number,
  change: { assignee?: string; milestone?: number },
): Promise<FormState> {
  const form = new FormData();
  form.set("repo", repo);
  form.set("number", String(number));
  const t = target(form);
  const people =
    change.assignee === undefined ? [] : change.assignee === "" ? [] : [change.assignee];
  const parsed = planFromForm(people, String(change.milestone ?? 0));
  if (!parsed.ok) {
    return { ok: false, error: parsed.reason };
  }
  const plan = {
    ...(change.assignee === undefined ? {} : { assignees: parsed.plan.assignees }),
    ...(change.milestone === undefined ? {} : { milestone: parsed.plan.milestone }),
  };
  const state = await attempt(form, async () => (await forge()).setPlan(t.repo, t.number, plan));
  refresh();
  return state;
}

/** The checked tasks of the table move to one sprint or milestone by its title, per DSK-066. */
export async function bulkMilestone(_: FormState, form: FormData): Promise<FormState> {
  const tasks = taskRefs(form.getAll("task").map(String));
  const title = String(form.get("milestone") ?? "");
  if (tasks.length === 0 || title === "") {
    return { ok: false, error: "Check tasks and choose a sprint.", values: valuesOf(form) };
  }
  const f = await forge();
  const failed: string[] = [];
  const byRepo = new Map<string, number | null>();
  for (const t of tasks) {
    try {
      if (!byRepo.has(t.repo)) {
        byRepo.set(
          t.repo,
          title === NO_MILESTONE ? 0 : milestoneIdFor(title, await f.milestones(t.repo)),
        );
      }
      const id = byRepo.get(t.repo);
      if (id === null || id === undefined) {
        failed.push(`${t.repo}#${t.number}: ${t.repo} has no ${title}`);
        continue;
      }
      await f.setPlan(t.repo, t.number, { milestone: id });
    } catch (error) {
      failed.push(`${t.repo}#${t.number}: ${reasonOf(error)}`);
    }
  }
  refresh();
  return failed.length > 0 ? { ok: false, error: failed.join(" ") } : { ok: true };
}

export async function setTaskState(_: FormState, form: FormData): Promise<FormState> {
  const t = target(form);
  const next = form.get("state") === "closed" ? "closed" : "open";
  const state = await attempt(form, async () => (await forge()).setState(t.repo, t.number, next));
  refresh();
  return state;
}

export async function startTimer(_: FormState, form: FormData): Promise<FormState> {
  const t = target(form);
  const state = await attempt(form, async () => (await forge()).startStopwatch(t.repo, t.number));
  refresh();
  return state;
}

export async function stopTimer(_: FormState, form: FormData): Promise<FormState> {
  const t = target(form);
  const state = await attempt(form, async () => (await forge()).stopStopwatch(t.repo, t.number));
  refresh();
  return state;
}

export async function addTime(_: FormState, form: FormData): Promise<FormState> {
  const t = target(form);
  const entry = validEntry(String(form.get("duration") ?? ""));
  if (!entry.ok) {
    return { ok: false, error: entry.reason, values: valuesOf(form) };
  }
  const day = entryDay(String(form.get("day") ?? ""), new Date());
  if (!day.ok) {
    return { ok: false, error: day.reason, values: valuesOf(form) };
  }
  const state = await attempt(form, async () =>
    (await forge()).addTime(t.repo, t.number, entry.seconds, day.created),
  );
  refresh();
  return state;
}

export async function addComment(_: FormState, form: FormData): Promise<FormState> {
  const t = target(form);
  const body = String(form.get("body") ?? "").trim();
  if (body === "") {
    return { ok: false, error: "Write a comment.", values: valuesOf(form) };
  }
  const state = await attempt(form, async () => {
    await (await forge()).addComment(t.repo, t.number, body);
  });
  refresh();
  return state;
}

export async function createTask(_: FormState, form: FormData): Promise<FormState> {
  const f = await forge();
  const labels = await load(() => f.orgLabels());
  if (!labels.ok) {
    return { ok: false, error: labels.reason, values: valuesOf(form) };
  }
  const input = newTaskInput(form, labels.data);
  if (!input.ok) {
    return { ok: false, error: input.reason, values: valuesOf(form) };
  }
  let number = 0;
  const state = await attempt(form, async () => {
    const created = await f.createIssue(input.value);
    ({ number } = created);
  });
  if (!state.ok) {
    return state;
  }
  refresh();
  redirect(`/tasks/${encodeURIComponent(f.workRepo)}/${number}`);
}
