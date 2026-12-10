import Link from "next/link";
import { GridGroup } from "@/components/time-grid";
import { TimeTabs } from "@/components/time-tabs";
import { Unavailable } from "@/components/unavailable";
import { labelGroups } from "@/lib/data";
import { type RawParams, toSearchParams } from "@/lib/params";
import { loadReport } from "@/lib/report";
import {
  buckets,
  EMPTY_VALUE,
  grid,
  PRESETS,
  REPORT_GROUPS,
  type ReportQuery,
  reportParams,
} from "@/lib/report-view";
import { load } from "@/lib/result";
import { forge } from "@/lib/server";
import { text } from "@/lib/text";
import { formatDuration } from "@/lib/time";

const PRESET_TITLE: Record<string, string> = {
  "this-week": text.thisWeek,
  "last-week": text.lastWeek,
  "this-sprint": text.thisSprint,
  "last-sprint": text.lastSprint,
  "this-month": text.thisMonth,
};

const GROUP_TITLE: Record<string, string> = {
  person: text.person,
  team: text.team,
  kind: text.kind,
  task: text.task,
  repo: text.repo,
  sprint: text.sprint,
};

function href(q: ReportQuery, change: Partial<ReportQuery> = {}, path = "/time/report"): string {
  const query = reportParams(q, change).toString();
  return query ? `${path}?${query}` : path;
}

function Select({
  name,
  title,
  value,
  options,
}: {
  name: string;
  title: string;
  value: string;
  options: readonly string[];
}) {
  return (
    <label className="field">
      <span>{title}</span>
      <select name={name} defaultValue={value}>
        <option value="">{text.all}</option>
        <option value={EMPTY_VALUE}>{text.none}</option>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}

/** The time report, per DSK-080 to DSK-084: one view whose period, filters, and grouping live in the URL. */
export default async function Report({ searchParams }: { searchParams: Promise<RawParams> }) {
  const params = toSearchParams(await searchParams);
  const data = await load(async () => loadReport(await forge("/time/report"), params, new Date()));
  if (!data.ok) {
    return (
      <main>
        <h1>{text.time}</h1>
        <TimeTabs active="report" />
        <Unavailable reason={data.reason} />
      </main>
    );
  }
  const { query: q, all, shown, sprints, labels } = data.data;
  const cols = buckets(q.since, q.before);
  const g = grid(shown, q.group, cols);
  const max = Math.max(1, ...g.rows.map((r) => r.seconds));
  const people = [...new Set(all.map((e) => e.person))].sort((a, b) => a.localeCompare(b));
  const value = (scope: string) => (l: { name: string }) => l.name.slice(scope.length + 1);
  const [teams, kinds] = labelGroups(labels, ["team", "kind"]).map((group) =>
    group.labels.map(value(group.scope)),
  );
  return (
    <main className="wide">
      <h1>{text.time}</h1>
      <TimeTabs active="report" />
      <nav className="presets" aria-label={text.period}>
        {PRESETS.map((p) => (
          <Link
            key={p}
            href={href(q, { preset: p })}
            aria-current={q.preset === p ? "page" : undefined}
          >
            {PRESET_TITLE[p]}
          </Link>
        ))}
      </nav>
      <form className="filters compact" method="get">
        <label className="field">
          <span>{text.from}</span>
          <input type="date" name="from" defaultValue={q.from} />
        </label>
        <label className="field">
          <span>{text.to}</span>
          <input type="date" name="to" defaultValue={q.to} />
        </label>
        <Select name="person" title={text.person} value={q.filters.person ?? ""} options={people} />
        <Select name="team" title={text.team} value={q.filters.team ?? ""} options={teams ?? []} />
        <Select name="kind" title={text.kind} value={q.filters.kind ?? ""} options={kinds ?? []} />
        <Select
          name="sprint"
          title={text.sprint}
          value={q.filters.sprint ?? ""}
          options={sprints.map((s) => s.title)}
        />
        <label className="field">
          <span>{text.groupBy}</span>
          <select name="group" defaultValue={q.group}>
            {REPORT_GROUPS.map((k) => (
              <option key={k} value={k}>
                {GROUP_TITLE[k]}
              </option>
            ))}
          </select>
        </label>
        <div className="actions">
          <button type="submit" className="button primary">
            {text.apply}
          </button>
        </div>
      </form>
      <p className="stat-line">
        {text.reportRange(q.from, q.to)} <strong>{formatDuration(g.seconds)}</strong>
      </p>
      <p className="muted small">{text.timeYouSee}</p>
      {shown.length === 0 ? (
        <p className="muted">{text.noTime}</p>
      ) : (
        <>
          <section className="chart" aria-label={text.chart}>
            {g.rows.map((r) => (
              <div key={r.key || "none"} className="chart-row">
                <span className="chart-key">{r.key || text.none}</span>
                <span className="chart-bar">
                  <span style={{ width: `${Math.round((r.seconds / max) * 100)}%` }} />
                </span>
                <span className="num">{formatDuration(r.seconds)}</span>
              </div>
            ))}
          </section>
          <div className="scroll">
            <table className="timesheet">
              <thead>
                <tr>
                  <th scope="col">{GROUP_TITLE[q.group]}</th>
                  {cols.map((b) => (
                    <th key={b.key} scope="col" className="num">
                      {b.label}
                    </th>
                  ))}
                  <th scope="col" className="num">
                    {text.total}
                  </th>
                </tr>
              </thead>
              {g.rows.map((r) => (
                <GridGroup key={r.key || "none"} row={r} />
              ))}
              <tfoot>
                <tr>
                  <th scope="row">{text.total}</th>
                  {g.columnSeconds.map((s, i) => (
                    <td key={cols[i]?.key} className="num">
                      {s ? formatDuration(s) : ""}
                    </td>
                  ))}
                  <td className="num total">{formatDuration(g.seconds)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
      <div className="actions">
        <a
          className="button"
          href={`${href(q, {}, "/time/export")}${reportParams(q).toString() ? "&" : "?"}as=entries`}
        >
          {text.exportEntries}
        </a>
        <a
          className="button"
          href={`${href(q, {}, "/time/export")}${reportParams(q).toString() ? "&" : "?"}as=grid`}
        >
          {text.exportGrid}
        </a>
      </div>
    </main>
  );
}
