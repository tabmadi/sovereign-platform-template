// The history of a task as short lines, from the forge's issue timeline, per DSK-068.

import { scopeOf } from "./task";
import type { TimelineEvent } from "./types";

export type HistoryLine = { id: number; who: string; text: string; at: string };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const REF_TYPES = new Set(["issue_ref", "pull_ref", "comment_ref"]);

function sameMoment(a: TimelineEvent, b: TimelineEvent): boolean {
  return a.created_at === b.created_at && a.user?.login === b.user?.login;
}

function labelName(event: TimelineEvent): string {
  return event.label ? event.label.name : "";
}

/** The part of a label name after its scope, or the whole name. */
function afterScope(name: string): string {
  const parsed = scopeOf(name);
  return parsed ? parsed.value : name;
}

function isStatus(event: TimelineEvent): boolean {
  const parsed = scopeOf(labelName(event));
  return event.type === "label" && parsed !== null && parsed.scope === "status";
}

function added(event: TimelineEvent): boolean {
  return event.body === "1";
}

function lineText(event: TimelineEvent): string | null {
  switch (event.type) {
    case "label": {
      const name = labelName(event);
      if (isStatus(event)) {
        return added(event)
          ? `moved it to ${afterScope(name)}`
          : `cleared the status ${afterScope(name)}`;
      }
      return added(event) ? `added ${name}` : `removed ${name}`;
    }
    case "assignees": {
      const login = event.assignee ? event.assignee.login : "";
      return event.removed_assignee ? `unassigned ${login}` : `assigned ${login}`;
    }
    case "milestone": {
      const to = event.milestone?.title;
      const from = event.old_milestone?.title;
      if (to && from) {
        return `moved it from ${from} to ${to}`;
      }
      if (to) {
        return `added it to ${to}`;
      }
      return from ? `removed it from ${from}` : null;
    }
    case "close":
      return "closed it";
    case "reopen":
      return "reopened it";
    case "comment":
      return "commented";
    case "commit_ref":
      return event.ref_commit_sha
        ? `referenced it in commit ${event.ref_commit_sha.slice(0, 7)}`
        : null;
    default: {
      if (!(REF_TYPES.has(event.type) && event.ref_issue)) {
        return null;
      }
      const repo = event.ref_issue.repository?.name ?? "";
      return `referenced it in ${repo}#${event.ref_issue.number}`;
    }
  }
}

/**
 * The lines of a timeline, newest first, per DSK-068. Only label, assignee, milestone, close, reopen, comment, and
 * reference events show. A status change shows once, as the move to the new status.
 */
export function history(events: readonly TimelineEvent[]): HistoryLine[] {
  const lines: HistoryLine[] = [];
  for (const event of events) {
    if (
      isStatus(event) &&
      !added(event) &&
      events.some((e) => e !== event && isStatus(e) && added(e) && sameMoment(e, event))
    ) {
      continue;
    }
    const text = lineText(event);
    if (text !== null) {
      lines.push({ id: event.id, who: event.user?.login ?? "", text, at: event.created_at });
    }
  }
  return lines.sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id);
}

/** How long ago a time was, in the largest whole unit. */
export function ago(at: string, now: Date): string {
  const span = now.getTime() - new Date(at).getTime();
  if (span < MINUTE) {
    return "just now";
  }
  if (span < HOUR) {
    return `${Math.floor(span / MINUTE)}m ago`;
  }
  if (span < DAY) {
    return `${Math.floor(span / HOUR)}h ago`;
  }
  if (span < 30 * DAY) {
    return `${Math.floor(span / DAY)}d ago`;
  }
  return at.slice(0, 10);
}
