import { TimeTabs } from "@/components/time-tabs";
import { Unavailable } from "@/components/unavailable";
import { first, type RawParams } from "@/lib/params";
import { reportEntries } from "@/lib/report";
import { load } from "@/lib/result";
import { forge } from "@/lib/server";
import { text } from "@/lib/text";
import { formatDuration, period, report, type Totals } from "@/lib/time";

function TotalsTable({ title, totals, all }: { title: string; totals: Totals; all: number }) {
  return (
    <section className="totals">
      <h3>{title}</h3>
      <table>
        <tbody>
          {totals.map((row) => (
            <tr key={row.key}>
              <td>{row.key || <span className="muted">{text.none}</span>}</td>
              <td className="num">{formatDuration(row.seconds)}</td>
              <td className="bar">
                <span style={{ width: `${all ? Math.round((row.seconds / all) * 100) : 0}%` }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default async function Report({ searchParams }: { searchParams: Promise<RawParams> }) {
  const raw = await searchParams;
  const p = period(first(raw, "from"), first(raw, "to"), new Date());
  const data = await load(async () =>
    reportEntries(await forge("/time/report"), p.since, p.before),
  );
  return (
    <main>
      <h1>{text.time}</h1>
      <TimeTabs active="report" />
      <form className="filters compact" method="get">
        <label className="field">
          <span>{text.from}</span>
          <input type="date" name="from" defaultValue={p.from} />
        </label>
        <label className="field">
          <span>{text.to}</span>
          <input type="date" name="to" defaultValue={p.to} />
        </label>
        <div className="actions">
          <button type="submit" className="button primary">
            {text.apply}
          </button>
          <a className="button" href={`/time/export?from=${p.from}&to=${p.to}`}>
            {text.exportCsv}
          </a>
        </div>
      </form>
      <p className="muted small">{text.timeYouSee}</p>
      {data.ok ? (
        data.data.length === 0 ? (
          <p className="muted">{text.noTime}</p>
        ) : (
          (() => {
            const r = report(data.data);
            return (
              <>
                <p className="stat-line">
                  {text.totalLabel} <strong>{formatDuration(r.allSeconds)}</strong>
                </p>
                <div className="report">
                  <TotalsTable title={text.person} totals={r.person} all={r.allSeconds} />
                  <TotalsTable title={text.client} totals={r.client} all={r.allSeconds} />
                  <TotalsTable title={text.team} totals={r.team} all={r.allSeconds} />
                  <TotalsTable title={text.task} totals={r.task} all={r.allSeconds} />
                </div>
              </>
            );
          })()
        )
      ) : (
        <Unavailable reason={data.reason} />
      )}
    </main>
  );
}
