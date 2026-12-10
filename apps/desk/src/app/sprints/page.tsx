import Link from "next/link";
import { TaskTable } from "@/components/task-table";
import { Unavailable } from "@/components/unavailable";
import { columns } from "@/lib/board";
import { issueRepos, milestonesByRepo } from "@/lib/data";
import { first, type RawParams } from "@/lib/params";
import { load } from "@/lib/result";
import { config, forge } from "@/lib/server";
import { chooseSprint, isoDate, sprintStats, sprints } from "@/lib/sprint";
import { toTasks } from "@/lib/task";
import { text } from "@/lib/text";
import { formatDuration } from "@/lib/time";

export default async function Sprints({ searchParams }: { searchParams: Promise<RawParams> }) {
  const chosen = first(await searchParams, "sprint");
  const now = new Date();
  const data = await load(async () => {
    const f = await forge("/sprints");
    const repos = await issueRepos(f);
    const byRepo = await milestonesByRepo(f, repos);
    const list = sprints([...byRepo.values()].flat().map((m) => m.title));
    const sprint = list.find((s) => s.title === chosen) ?? chooseSprint(list, now);
    if (!sprint) {
      return { list, sprint: null };
    }
    const reposWith = repos.filter((r) =>
      byRepo.get(r.name)?.some((m) => m.title === sprint.title),
    );
    const [open, closed, labels, times] = await Promise.all([
      f.searchIssues({ state: "open" }),
      f.searchIssues({ state: "closed", since: sprint.start.toISOString() }),
      f.orgLabels(),
      Promise.all(
        reposWith.map((r) =>
          f.repoTimes(
            r.name,
            sprint.start.toISOString(),
            new Date(sprint.end.getTime() + 86_400_000).toISOString(),
          ),
        ),
      ),
    ]);
    const tasks = toTasks([...open.items, ...closed.items]).filter(
      (t) => t.milestone === sprint.title,
    );
    return {
      list,
      sprint,
      tasks,
      labels,
      stats: sprintStats(sprint, tasks, times.flat(), now),
      cut: open.cut || closed.cut,
    };
  });
  if (!data.ok) {
    return (
      <main>
        <h1>{text.sprints}</h1>
        <Unavailable reason={data.reason} />
      </main>
    );
  }
  const { list, sprint } = data.data;
  if (!(sprint && "tasks" in data.data)) {
    return (
      <main>
        <h1>{text.sprints}</h1>
        <p className="notice">{text.noSprint}</p>
      </main>
    );
  }
  const { tasks, labels, stats, cut } = data.data;
  const index = list.findIndex((s) => s.title === sprint.title);
  const prev = list[index - 1];
  const next = list[index + 1];
  const href = (title: string) => `/sprints?sprint=${encodeURIComponent(title)}`;
  return (
    <main>
      <div className="title-row">
        <h1>{sprint.title}</h1>
        <nav className="pager" aria-label={text.sprints}>
          {prev ? (
            <Link href={href(prev.title)}>{text.previous}</Link>
          ) : (
            <span className="muted">{text.previous}</span>
          )}
          {next ? (
            <Link href={href(next.title)}>{text.next}</Link>
          ) : (
            <span className="muted">{text.next}</span>
          )}
        </nav>
      </div>
      <div className="stats">
        <div>
          <strong>{text.range(isoDate(sprint.start), isoDate(sprint.end))}</strong>
          <span>{text.daysLeft(stats.daysLeft)}</span>
        </div>
        <div>
          <strong>{text.percent(Math.round(stats.closedShare * 100))}</strong>
          <span>{text.closedShare(stats.closed, stats.taskCount)}</span>
          <progress value={stats.closed} max={Math.max(1, stats.taskCount)} />
        </div>
        <div>
          <strong>{formatDuration(stats.seconds)}</strong>
          <span>{text.timeLogged}</span>
        </div>
      </div>
      <p className="muted small">{text.timeYouSee}</p>
      {cut ? <p className="notice">{text.cut}</p> : null}
      {columns(
        tasks.filter((t) => t.state === "open"),
        labels,
        config().statusOrder,
      )
        .filter((c) => c.tasks.length > 0)
        .map((c) => (
          <section key={c.value || "none"} className="group">
            <h2>
              {c.value || text.noStatus} <span className="count">{c.tasks.length}</span>
            </h2>
            <TaskTable
              tasks={c.tasks}
              labels={labels}
              scopes={["priority", "team", "client"]}
              now={now}
            />
          </section>
        ))}
      {tasks.some((t) => t.state === "closed") ? (
        <section className="group">
          <h2>
            {text.closed}{" "}
            <span className="count">{tasks.filter((t) => t.state === "closed").length}</span>
          </h2>
          <TaskTable
            tasks={tasks.filter((t) => t.state === "closed")}
            labels={labels}
            scopes={["team"]}
            now={now}
          />
        </section>
      ) : null}
    </main>
  );
}
