"use server";

// Every write of desk. Each one calls the forge as the signed-in person and keeps nothing, per ADR-0402.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { movedLabels } from "@/lib/board";
import { attempt, type FormState, load, valuesOf } from "@/lib/result";
import { forge } from "@/lib/server";
import { newTaskInput } from "@/lib/task-form";
import { validEntry } from "@/lib/time";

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
  const state = await attempt(form, async () =>
    (await forge()).addTime(t.repo, t.number, entry.seconds),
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
