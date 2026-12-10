import { Filters } from "@/components/filters";
import { BulkMilestone } from "@/components/plan";
import { TaskTable } from "@/components/task-table";
import { Unavailable } from "@/components/unavailable";
import { planningData } from "@/lib/data";
import { type RawParams, toSearchParams } from "@/lib/params";
import { load } from "@/lib/result";
import { forge } from "@/lib/server";
import { SCOPES } from "@/lib/task";
import { text } from "@/lib/text";
import { applyView, groupTasks, parseView, viewToParams } from "@/lib/view";

export default async function Table({ searchParams }: { searchParams: Promise<RawParams> }) {
  const view = parseView(toSearchParams(await searchParams));
  const query = viewToParams(view).toString();
  const data = await load(async () =>
    planningData(await forge(`/table?${query}`), { state: view.state }),
  );
  if (!data.ok) {
    return (
      <main>
        <h1>{text.table}</h1>
        <Unavailable reason={data.reason} />
      </main>
    );
  }
  const { tasks, labels, cut, milestoneTitles, options } = data.data;
  const shown = applyView(tasks, view);
  const now = new Date();
  const people = [
    ...new Set([
      ...tasks.flatMap((t) => t.assignees),
      ...Object.values(options).flatMap((o) => o.people),
    ]),
  ].sort((a, b) => a.localeCompare(b));
  const openTitles = [
    ...new Set(Object.values(options).flatMap((o) => o.milestones.map((m) => m.title))),
  ].sort((a, b) => a.localeCompare(b));
  return (
    <main>
      <h1>{text.table}</h1>
      <Filters
        view={view}
        labels={labels}
        scopes={SCOPES}
        people={people}
        milestones={milestoneTitles}
        clearHref="/table"
        full={true}
      />
      <BulkMilestone titles={openTitles} />
      {cut ? <p className="notice">{text.cut}</p> : null}
      <p className="muted">{text.tasks(shown.length)}</p>
      {view.group ? (
        groupTasks(shown, view.group).map((group) => (
          <section key={group.value || "none"} className="group">
            <h2>
              {group.value || text.none} <span className="count">{group.tasks.length}</span>
            </h2>
            <TaskTable
              tasks={group.tasks}
              labels={labels}
              scopes={SCOPES}
              now={now}
              options={options}
              selectable={true}
            />
          </section>
        ))
      ) : (
        <TaskTable
          tasks={shown}
          labels={labels}
          scopes={SCOPES}
          now={now}
          options={options}
          selectable={true}
        />
      )}
    </main>
  );
}
