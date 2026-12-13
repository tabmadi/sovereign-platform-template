// The entries of the time report for a view, per DSK-080 and DSK-045. Each repository answers with the entries that
// the forge shows to the person.
import "server-only";

import { issueRepos, milestonesByRepo, teamsAndLabels } from "./data";
import type { Forge } from "./forge";
import { filterEntries, parseReport, type ReportQuery, sprintOfDate } from "./report-view";
import { type Sprint, sprints } from "./sprint";
import { type ReportEntry, toReportEntry } from "./time";
import type { Label } from "./types";

export type ReportData = {
  query: ReportQuery;
  /** Every entry of the period, before the filters, so the filter lists show every value. */
  all: ReportEntry[];
  /** The entries that match the filters. */
  shown: ReportEntry[];
  sprints: Sprint[];
  labels: Label[];
};

export async function loadReport(
  f: Forge,
  params: URLSearchParams,
  now: Date,
): Promise<ReportData> {
  const [repos, { teamsOf, labels }] = await Promise.all([issueRepos(f), teamsAndLabels(f)]);
  const byRepo = await milestonesByRepo(f, repos);
  const list = sprints([...byRepo.values()].flat().map((m) => m.title));
  const query = parseReport(params, now, list);
  const sprintOf = sprintOfDate(list);
  const lists = await Promise.all(
    repos.map(async (repo) =>
      (await f.repoTimes(repo.name, query.since.toISOString(), query.before.toISOString())).map(
        (e) => toReportEntry(e, repo.name, sprintOf, teamsOf),
      ),
    ),
  );
  const all = lists.flat();
  return { query, all, shown: filterEntries(all, query), sprints: list, labels };
}
