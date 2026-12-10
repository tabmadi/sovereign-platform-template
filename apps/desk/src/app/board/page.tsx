import { Board, type BoardColumn } from "@/components/board";
import { Unavailable } from "@/components/unavailable";
import { columns } from "@/lib/board";
import { labelGroups, tasksAndLabels } from "@/lib/data";
import { type RawParams, toSearchParams } from "@/lib/params";
import { load } from "@/lib/result";
import { config, forge } from "@/lib/server";
import { scopeTitle, text } from "@/lib/text";
import { filterTasks, NONE, parseView, sortTasks } from "@/lib/view";

export default async function BoardPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const view = { ...parseView(toSearchParams(await searchParams)), state: "open" as const };
  const data = await load(async () => tasksAndLabels(await forge("/board"), { state: "open" }));
  if (!data.ok) {
    return (
      <main>
        <h1>{text.board}</h1>
        <Unavailable reason={data.reason} />
      </main>
    );
  }
  const { tasks, labels, cut } = data.data;
  const shown = sortTasks(filterTasks(tasks, view), "priority", "asc");
  const cols: BoardColumn[] = columns(shown, labels, config().statusOrder).map((c) => ({
    value: c.value,
    labelId: c.label?.id ?? null,
    title: c.value || text.noStatus,
    color: c.label ? `#${c.label.color}` : "#bbb",
    tasks: c.tasks,
  }));
  return (
    <main className="wide">
      <h1>{text.board}</h1>
      <p className="lead">{text.boardLead}</p>
      <form className="filters compact" method="get">
        {labelGroups(labels, ["team", "client"]).map((group) => (
          <label className="field" key={group.scope}>
            <span>{scopeTitle[group.scope]}</span>
            <select
              name={group.scope}
              defaultValue={view.fields[group.scope as "team" | "client"]?.[0] ?? ""}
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
        <div className="actions">
          <button type="submit" className="button">
            {text.apply}
          </button>
        </div>
      </form>
      {cut ? <p className="notice">{text.cut}</p> : null}
      <Board columns={cols} labels={labels} now={new Date().toISOString()} />
    </main>
  );
}
