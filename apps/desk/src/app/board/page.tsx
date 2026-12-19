import { Board, type BoardColumn } from "@/components/board";
import { Filters } from "@/components/filters";
import { Unavailable } from "@/components/unavailable";
import { columns } from "@/lib/board";
import { planningData } from "@/lib/data";
import { type RawParams, toSearchParams } from "@/lib/params";
import { load } from "@/lib/result";
import { config, forge } from "@/lib/server";
import { text } from "@/lib/text";
import { BOARD_SCOPES, boardView, filterTasks, sortTasks } from "@/lib/view";

export default async function BoardPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const params = toSearchParams(await searchParams);
  const data = await load(
    async () => await planningData(await forge(`/board?${params.toString()}`), { state: "open" }),
  );
  if (!data.ok) {
    return (
      <main>
        <h1>{text.board}</h1>
        <Unavailable reason={data.reason} />
      </main>
    );
  }
  const now = new Date();
  const { tasks, labels, cut, milestoneTitles, style, options } = data.data;
  const view = boardView(params, milestoneTitles, now);
  const shown = sortTasks(filterTasks(tasks, view), view.sort, view.dir);
  const cols: BoardColumn[] = columns(shown, labels, config().statusOrder).map((c) => ({
    value: c.value,
    labelId: c.label?.id ?? null,
    title: c.value || text.noStatus,
    color: c.label ? `#${c.label.color}` : "#bbb",
    tasks: c.tasks,
  }));
  const people = [...new Set(Object.values(options).flatMap((o) => o.people))].sort((a, b) =>
    a.localeCompare(b),
  );
  return (
    <main className="wide">
      <h1>{text.board}</h1>
      <p className="lead">{text.boardLead}</p>
      <Filters
        view={view}
        labels={labels}
        scopes={BOARD_SCOPES}
        people={people}
        milestones={milestoneTitles}
        style={style}
        clearHref="/board?milestone="
      />
      {cut ? <p className="notice">{text.cut}</p> : null}
      <Board
        columns={cols}
        labels={labels}
        options={options}
        style={style}
        now={now.toISOString()}
      />
    </main>
  );
}
