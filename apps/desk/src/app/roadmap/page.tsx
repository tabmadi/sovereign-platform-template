import Link from "next/link";
import { Unavailable } from "@/components/unavailable";
import { issueRepos, milestonesByRepo } from "@/lib/data";
import { load } from "@/lib/result";
import { roadmap } from "@/lib/roadmap";
import { forge } from "@/lib/server";
import { text } from "@/lib/text";

export default async function Roadmap() {
  const data = await load(async () => {
    const f = await forge("/roadmap");
    return roadmap(await milestonesByRepo(f, await issueRepos(f)));
  });
  const today = new Date().toISOString();
  return (
    <main>
      <h1>{text.roadmap}</h1>
      {data.ok ? (
        data.data.length === 0 ? (
          <p className="muted">{text.noMilestones}</p>
        ) : (
          <ol className="roadmap">
            {data.data.map((row) => {
              const total = row.open + row.closed;
              const late = row.state === "open" && row.due !== "" && row.due < today;
              return (
                <li key={row.title} className={row.state === "closed" ? "closed" : undefined}>
                  <time className={late ? "overdue" : undefined}>
                    {row.due ? row.due.slice(0, 10) : text.noDate}
                  </time>
                  <div>
                    <Link
                      href={`/table?milestone=${encodeURIComponent(row.title)}&state=all`}
                      className="task-title"
                    >
                      {row.title}
                    </Link>
                    {late ? <span className="overdue"> {text.overdue}</span> : null}
                    <div className="muted small">{row.repos.join(", ")}</div>
                  </div>
                  <div className="progress">
                    <progress value={row.closed} max={Math.max(1, total)} />
                    <span className="small">{text.closedShare(row.closed, total)}</span>
                  </div>
                </li>
              );
            })}
          </ol>
        )
      ) : (
        <Unavailable reason={data.reason} />
      )}
    </main>
  );
}
