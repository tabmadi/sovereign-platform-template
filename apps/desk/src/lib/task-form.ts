// The input of a new task, per DSK-088 and DSK-061. Labels are chosen by ID from the labels of the organization.

import { LABEL_SCOPES } from "./task";
import type { Label } from "./types";

export type NewTask = { title: string; body: string; labels: number[] };

export function newTaskInput(
  form: FormData,
  orgLabels: readonly Label[],
): { ok: true; value: NewTask } | { ok: false; reason: string } {
  const title = String(form.get("title") ?? "").trim();
  if (title === "") {
    return { ok: false, reason: "Write a title." };
  }
  const known = new Map(orgLabels.map((label) => [label.id, label]));
  const labels: number[] = [];
  for (const scope of LABEL_SCOPES) {
    const raw = String(form.get(scope) ?? "");
    if (raw === "") {
      continue;
    }
    const label = known.get(Number(raw));
    if (!label?.name.startsWith(`${scope}/`)) {
      return { ok: false, reason: "Choose labels from the list." };
    }
    labels.push(label.id);
  }
  return { ok: true, value: { title, body: String(form.get("body") ?? "").trim(), labels } };
}
