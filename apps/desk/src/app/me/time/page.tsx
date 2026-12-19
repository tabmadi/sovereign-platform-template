import Link from "next/link";
import { MeTabs } from "@/components/me-tabs";
import { Unavailable } from "@/components/unavailable";
import { first, type RawParams } from "@/lib/params";
import { load } from "@/lib/result";
import { forge } from "@/lib/server";
import { text } from "@/lib/text";
import { byDay, formatDuration, weekOf } from "@/lib/time";

const DAY = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/u;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default async function MyWeek({ searchParams }: { searchParams: Promise<RawParams> }) {
  const raw = first(await searchParams, "week");
  const at = raw && ISO_DAY.test(raw) ? new Date(`${raw}T00:00:00Z`) : new Date();
  const week = weekOf(Number.isNaN(at.getTime()) ? new Date() : at);
  const data = await load(
    async () =>
      await (await forge("/me/time")).myTimes(week.start.toISOString(), week.end.toISOString()),
  );
  const day = (offset: number) =>
    new Date(week.start.getTime() + offset * DAY).toISOString().slice(0, 10);
  return (
    <main>
      <h1>{text.me}</h1>
      <MeTabs active="time" />
      <div className="title-row">
        <h2>{text.range(day(0), day(6))}</h2>
        <nav className="pager" aria-label={text.myWeek}>
          <Link href={`/me/time?week=${day(-7)}`}>{text.previous}</Link>
          <Link href="/me/time">{text.thisWeek}</Link>
          <Link href={`/me/time?week=${day(7)}`}>{text.next}</Link>
        </nav>
      </div>
      {data.ok ? (
        <>
          <p className="stat-line">
            {text.totalLabel}{" "}
            <strong>{formatDuration(data.data.reduce((s, e) => s + e.time, 0))}</strong>
          </p>
          <div className="week">
            {byDay(data.data, week).map((d, i) => (
              <section key={d.date} className="day">
                <h3>
                  {WEEKDAYS[i]} <span className="muted">{d.date.slice(5)}</span>
                  <span className="count">{formatDuration(d.seconds)}</span>
                </h3>
                {d.entries.map((e) => (
                  <p key={e.id} className="entry">
                    {e.issue ? (
                      <Link
                        href={`/tasks/${encodeURIComponent(e.issue.repository.name)}/${e.issue.number}`}
                      >
                        {e.issue.title}
                      </Link>
                    ) : (
                      <span className="muted">{text.empty}</span>
                    )}
                    <span>{formatDuration(e.time)}</span>
                  </p>
                ))}
              </section>
            ))}
          </div>
        </>
      ) : (
        <Unavailable reason={data.reason} />
      )}
    </main>
  );
}
