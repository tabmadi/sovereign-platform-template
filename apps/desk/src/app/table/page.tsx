import Link from "next/link";
import { TaskTable } from "@/components/task-table";
import { Unavailable } from "@/components/unavailable";
import { labelGroups, tasksAndLabels } from "@/lib/data";
import { type RawParams, toSearchParams } from "@/lib/params";
import { load } from "@/lib/result";
import { forge } from "@/lib/server";
import { SCOPES } from "@/lib/task";
import { scopeTitle, text } from "@/lib/text";
import {
  applyView,
  GROUP_KEYS,
  groupTasks,
  NONE,
  parseView,
  SORT_KEYS,
  viewToParams,
} from "@/lib/view";

const KEY_TITLE: Record<string, string> = {
  ...scopeTitle,
  title: text.title,
  repo: text.repo,
  assignee: text.assignee,
  milestone: text.milestone,
  due: text.due,
  updated: text.updated,
  created: text.created,
};

export default async function Table({ searchParams }: { searchParams: Promise<RawParams> }) {
  const view = parseView(toSearchParams(await searchParams));
  const query = viewToParams(view).toString();
  const data = await load(async () =>
    tasksAndLabels(await forge(`/table?${query}`), { state: view.state }),
  );
  if (!data.ok) {
    return (
      <main>
        <h1>{text.table}</h1>
        <Unavailable reason={data.reason} />
      </main>
    );
  }
  const { tasks, labels, cut } = data.data;
  const shown = applyView(tasks, view);
  const now = new Date();
  const people = [...new Set(tasks.flatMap((t) => t.assignees))].sort((a, b) => a.localeCompare(b));
  const milestones = [...new Set(tasks.map((t) => t.milestone).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
  return (
    <main>
      <h1>{text.table}</h1>
      <form className="filters" method="get">
        <label className="field">
          <span>{text.search}</span>
          <input name="q" defaultValue={view.q} />
        </label>
        <label className="field">
          <span>{text.state}</span>
          <select name="state" defaultValue={view.state}>
            <option value="open">{text.open}</option>
            <option value="closed">{text.closed}</option>
            <option value="all">{text.all}</option>
          </select>
        </label>
        {labelGroups(labels, SCOPES).map((group) => (
          <label className="field" key={group.scope}>
            <span>{scopeTitle[group.scope]}</span>
            <select
              name={group.scope}
              defaultValue={view.fields[group.scope as (typeof SCOPES)[number]]?.[0] ?? ""}
            >
              <option value="">{text.all}</option>
              <option value={NONE}>{text.none}</option>
              {group.labels.map((l) => (
                <option key={l.id} value={l.name.slice(group.scope.length + 1)}>
                  {l.name.slice(group.scope.length + 1)}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label className="field">
          <span>{text.assignee}</span>
          <select name="assignee" defaultValue={view.assignee[0] ?? ""}>
            <option value="">{text.all}</option>
            <option value={NONE}>{text.none}</option>
            {people.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{text.milestone}</span>
          <select name="milestone" defaultValue={view.milestone[0] ?? ""}>
            <option value="">{text.all}</option>
            <option value={NONE}>{text.none}</option>
            {milestones.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{text.sortBy}</span>
          <select name="sort" defaultValue={view.sort}>
            {SORT_KEYS.map((k) => (
              <option key={k} value={k}>
                {KEY_TITLE[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{text.order}</span>
          <select name="dir" defaultValue={view.dir}>
            <option value="asc">{text.ascending}</option>
            <option value="desc">{text.descending}</option>
          </select>
        </label>
        <label className="field">
          <span>{text.groupBy}</span>
          <select name="group" defaultValue={view.group}>
            <option value="">{text.noGroup}</option>
            {GROUP_KEYS.map((k) => (
              <option key={k} value={k}>
                {KEY_TITLE[k]}
              </option>
            ))}
          </select>
        </label>
        <div className="actions">
          <button type="submit" className="button primary">
            {text.apply}
          </button>
          <Link href="/table" className="button">
            {text.clear}
          </Link>
        </div>
      </form>
      {cut ? <p className="notice">{text.cut}</p> : null}
      <p className="muted">{text.tasks(shown.length)}</p>
      {view.group ? (
        groupTasks(shown, view.group).map((group) => (
          <section key={group.value || "none"} className="group">
            <h2>
              {group.value || text.none} <span className="count">{group.tasks.length}</span>
            </h2>
            <TaskTable tasks={group.tasks} labels={labels} scopes={SCOPES} now={now} />
          </section>
        ))
      ) : (
        <TaskTable tasks={shown} labels={labels} scopes={SCOPES} now={now} />
      )}
    </main>
  );
}
