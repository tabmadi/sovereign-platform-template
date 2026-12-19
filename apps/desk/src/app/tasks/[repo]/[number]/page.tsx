import { Chip } from "@/components/chip";
import { AddTimeForm, CommentForm, StateButton, TimerButton } from "@/components/forms";
import { PlanForm } from "@/components/plan";
import { StatusSelect } from "@/components/status-select";
import { Due } from "@/components/task-table";
import { Unavailable } from "@/components/unavailable";
import { statusLabels } from "@/lib/board";
import { loadTaskDetail } from "@/lib/detail";
import { ago } from "@/lib/history";
import { load } from "@/lib/result";
import { config, forge } from "@/lib/server";
import { scopeValue } from "@/lib/task";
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
  const data = await load(
    async () => await loadTaskDetail(await forge(`/tasks/${p.repo}/${p.number}`), repo, number),
  );
  if (!data.ok) {
    return (
      <main>
        <Unavailable reason={data.reason} />
      </main>
    );
  }
  const d = data.data;
  const now = new Date();
  const open = d.task.state === "open";
  const options = [
    ...statusLabels(d.labels, config().statusOrder).map((l) => ({
      value: scopeValue(l.name),
      labelId: l.id,
      title: scopeValue(l.name) || l.name,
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
            {d.bodyHtml ? (
              <Rendered html={d.bodyHtml} />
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
                <Rendered html={c.html} />
              </article>
            ))}
            <CommentForm repo={repo} number={number} />
          </section>
          <section>
            <h2>{text.history}</h2>
            {d.history.length === 0 ? <p className="muted">{text.noHistory}</p> : null}
            <ul className="history">
              {d.history.map((h) => (
                <li key={h.id}>
                  <strong>{h.who}</strong> {text.historyLine(h.text)}
                  <time dateTime={h.at} title={h.at.slice(0, 16).replace("T", " ")}>
                    {ago(h.at, now)}
                  </time>
                </li>
              ))}
            </ul>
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
          <PlanForm
            repo={repo}
            number={number}
            assignees={d.task.assignees}
            milestoneId={d.milestoneId}
            options={{ people: d.people, milestones: d.milestones }}
            style={d.style}
            key={`${d.task.assignees.join(",")}|${d.milestoneId}`}
          />
          <dl>
            <dt>{text.due}</dt>
            <dd>
              <Due task={d.task} now={now} />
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

/** HTML that the forge rendered and sanitized, per DSK-067. */
function Rendered({ html }: { html: string }) {
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the forge's Markdown API sanitizes this HTML, as it does for its own pages.
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}
