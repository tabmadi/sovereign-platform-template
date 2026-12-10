// How desk names milestones, by the style that it detects in the organization, per DSK-047 and ADR-0115.

import { parseSprint } from "./sprint";
import { text } from "./text";

/** `sprint` when every milestone is a sprint, `flow` when none is, `mixed` when both appear. */
export type MilestoneStyle = "sprint" | "flow" | "mixed";

export function milestoneStyle(titles: readonly string[]): MilestoneStyle {
  const sprintCount = titles.filter((t) => parseSprint(t) !== null).length;
  if (sprintCount === 0) {
    return "flow";
  }
  return sprintCount === titles.length ? "sprint" : "mixed";
}

/** Items split into sprints, by start, and other milestones, by title, for grouped options. */
export function splitBySprint<T extends { title: string }>(
  items: readonly T[],
): { sprints: T[]; others: T[] } {
  const sprints = items
    .filter((i) => parseSprint(i.title) !== null)
    .sort((a, b) => a.title.localeCompare(b.title));
  const others = items
    .filter((i) => parseSprint(i.title) === null)
    .sort((a, b) => a.title.localeCompare(b.title));
  return { sprints, others };
}

/** Whether a milestone is a sprint whose last day is before today. A picker does not offer one, per DSK-047. */
export function isEndedSprint(title: string, now: Date): boolean {
  const sprint = parseSprint(title);
  return sprint !== null && sprint.end.getTime() + 86_400_000 <= now.getTime();
}

/** The last sprint that ended before today, for the leftover filter of DSK-049. */
export function lastEndedSprint(titles: readonly string[], now: Date): string | null {
  const ended = titles
    .map((t) => parseSprint(t))
    .filter((s) => s !== null && s.end.getTime() + 86_400_000 <= now.getTime())
    .sort((a, b) => (a && b ? b.start.getTime() - a.start.getTime() : 0));
  return ended.at(0)?.title ?? null;
}

/** The name of a milestone field in the detected style, per DSK-047. */
export function milestoneNoun(style: MilestoneStyle): string {
  if (style === "sprint") {
    return text.sprint;
  }
  return style === "flow" ? text.milestone : text.sprintOrMilestone;
}
