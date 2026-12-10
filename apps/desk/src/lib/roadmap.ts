// The roadmap: each milestone name once, at its due date, per DSK-043. Forgejo keeps milestones for each repository.

import type { Milestone } from "./types";

export type RoadmapRow = {
  title: string;
  due: string;
  open: number;
  closed: number;
  repos: string[];
  state: "open" | "closed";
};

export function roadmap(byRepo: ReadonlyMap<string, readonly Milestone[]>): RoadmapRow[] {
  const rows = new Map<string, RoadmapRow>();
  for (const [repo, milestones] of byRepo) {
    for (const m of milestones) {
      const row = rows.get(m.title) ?? {
        title: m.title,
        due: "",
        open: 0,
        closed: 0,
        repos: [],
        state: "closed",
      };
      row.open += m.open_issues;
      row.closed += m.closed_issues;
      row.repos.push(repo);
      if (m.state === "open") {
        row.state = "open";
      }
      const due = m.due_on ?? "";
      if (due !== "" && (row.due === "" || due > row.due)) {
        row.due = due;
      }
      rows.set(m.title, row);
    }
  }
  return [...rows.values()]
    .map((row) => ({ ...row, repos: row.repos.sort() }))
    .sort((a, b) => {
      if (a.due === "" || b.due === "") {
        return a.due === b.due ? a.title.localeCompare(b.title) : a.due === "" ? 1 : -1;
      }
      return a.due.localeCompare(b.due) || a.title.localeCompare(b.title);
    });
}
