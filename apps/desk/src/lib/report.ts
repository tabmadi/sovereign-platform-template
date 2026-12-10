// The entries of the time report for a period, per DSK-055. Each repository answers with the entries that the forge
// shows to the person.
import "server-only";

import { issueRepos } from "./data";
import type { Forge } from "./forge";
import { type ReportEntry, toReportEntry } from "./time";

export async function reportEntries(f: Forge, since: Date, before: Date): Promise<ReportEntry[]> {
  const repos = await issueRepos(f);
  const lists = await Promise.all(
    repos.map(async (repo) =>
      (await f.repoTimes(repo.name, since.toISOString(), before.toISOString())).map((e) =>
        toReportEntry(e, repo.name),
      ),
    ),
  );
  return lists.flat();
}
