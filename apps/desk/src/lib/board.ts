// The board: one column for each `status/` label, per DSK-036 and DSK-037.

import { scopeOf, type Task } from "./task";
import type { Label } from "./types";

export type Column = { value: string; label: Label | null; tasks: Task[] };

/**
 * The status labels in column order. The values that `order` names come first, in its order. The rest follow by name.
 * `order` is the `DESK_STATUS_ORDER` setting, such as `triage,todo,doing,review`.
 */
export function statusLabels(labels: readonly Label[], order: readonly string[]): Label[] {
  const status = labels.filter((label) => scopeOf(label.name)?.scope === "status");
  const rank = (label: Label): number => {
    const index = order.indexOf(scopeOf(label.name)?.value ?? "");
    return index >= 0 ? index : order.length;
  };
  return status.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export function columns(
  tasks: readonly Task[],
  labels: readonly Label[],
  order: readonly string[],
): Column[] {
  const status = statusLabels(labels, order);
  const out: Column[] = status.map((label) => ({
    value: scopeOf(label.name)?.value ?? "",
    label,
    tasks: [],
  }));
  const none: Column = { value: "", label: null, tasks: [] };
  for (const task of tasks) {
    const column = out.find((c) => c.value === task.fields.status.value) ?? none;
    column.tasks.push(task);
  }
  return [...out, none];
}

/** The label IDs of a task after a move: every `status/` label is replaced by the target, and the rest stay. */
export function movedLabels(current: readonly Label[], target: Label | null): number[] {
  const kept = current
    .filter((label) => scopeOf(label.name)?.scope !== "status")
    .map((label) => label.id);
  return target ? [...kept, target.id] : kept;
}
