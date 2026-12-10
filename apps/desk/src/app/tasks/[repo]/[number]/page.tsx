import { Chip } from "@/components/chip";
import { AddTimeForm, CommentForm, StateButton, TimerButton } from "@/components/forms";
import { StatusSelect } from "@/components/status-select";
import { Due } from "@/components/task-table";
import { Unavailable } from "@/components/unavailable";
import { statusLabels } from "@/lib/board";
import { loadTaskDetail } from "@/lib/detail";
import { load } from "@/lib/result";
import { config, forge } from "@/lib/server";
import { scopeOf } from "@/lib/task";
import { text } from "@/lib/text";
import { formatDuration } from "@/lib/time";

export default async function TaskPage({
  params,
}: {
  params: Promise<{ repo: string; number: string }>;
}) {
  const p = await params;
  const repo = decodeURIComponent(p.repo);
  const number = Number(p.number);
  const data = await load(async () =>
    loadTaskDetail(await forge(`/tasks/${p.repo}/${p.number}`), repo, number),
  );
  if (!data.ok) {
    return (
      <main>
        <Unavailable reason={data.reason} />
      </main>
    );
  }
  const d = data.data;
  const open = d.task.state === "open";
  const options = [
    ...statusLabels(d.labels, config().statusOrder).map((l) => ({
      value: scopeOf(l.name)?.value ?? "",
      labelId: l.id,
      title: scopeOf(l.name)?.value ?? l.name,
    })),
    { value: "", labelId: null, title: text.noStatus },
  ];
  return (
    <main className="detail">
      <div className="title-row">
        <h1>
          {d.task.title} <span className="key">{d.task.key}</span>
        </h1>
        <a className="button" href={d.forgeUrl} target="_blank" rel="noreferrer">
          {text.openInForge}
        </a>
      </div>
      <div className="split">
        <div className="stack">
          <section>
            <h2>{text.description}</h2>
            {d.body ? (
              <pre className="body">{d.body}</pre>
            ) : (
              <p className="muted">{text.noDescription}</p>
            )}
          </section>
          <section>
            <h2>{text.comments}</h2>
            {d.comments.length === 0 ? <p className="muted">{text.noComments}</p> : null}
            {d.comments.map((c) => (
              <article key={c.id} className="comment">
                <header>
                  <strong>{c.user.login}</strong>{" "}
                  <span className="muted small">{c.created_at.slice(0, 16).replace("T", " ")}</span>
                </header>
                <pre className="body">{c.body}</pre>
              </article>
            ))}
            <CommentForm repo={repo} number={number} />
          </section>
        </div>
        <aside className="stack side">
          <span className={open ? "pill open" : "pill"}>{open ? text.open : text.closed}</span>
          <StatusSelect
            repo={repo}
            number={number}
            value={d.task.fields.status.value}
            options={options}
          />
          <div className="labels">
            {d.task.labels.map((l) => (
              <Chip key={l.id} label={l} />
            ))}
          </div>
          <dl>
            <dt>{text.assignee}</dt>
            <dd>{d.task.assignees.join(", ") || "-"}</dd>
            <dt>{text.milestone}</dt>
            <dd>{d.task.milestone || "-"}</dd>
            <dt>{text.due}</dt>
            <dd>
              <Due task={d.task} now={new Date()} />
            </dd>
          </dl>
          <StateButton repo={repo} number={number} open={open} />
          <section className="stack">
            <h2>
              {text.timer} <span className="count">{formatDuration(d.seconds)}</span>
            </h2>
            <TimerButton repo={repo} number={number} running={d.running} />
            <AddTimeForm repo={repo} number={number} />
            <ul className="entries">
              {d.times.map((t) => (
                <li key={t.id}>
                  <span>{t.created.slice(0, 10)}</span>
                  <span>{t.user_name}</span>
                  <span className="num">{formatDuration(t.time)}</span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </main>
  );
}
