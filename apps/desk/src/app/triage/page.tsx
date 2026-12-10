import { TaskTable } from "@/components/task-table";
import { Unavailable } from "@/components/unavailable";
import { tasksAndLabels } from "@/lib/data";
import { load } from "@/lib/result";
import { forge } from "@/lib/server";
import { triage } from "@/lib/task";
import { text } from "@/lib/text";

export default async function Triage() {
  const data = await load(async () =>
    tasksAndLabels(await forge("/triage"), { state: "open", labels: ["status/triage"] }),
  );
  return (
    <main>
      <h1>{text.triage}</h1>
      <p className="lead">{text.triageLead}</p>
      {data.ok ? (
        <>
          {data.data.cut ? <p className="notice">{text.cut}</p> : null}
          <p className="muted">{text.tasks(triage(data.data.tasks).length)}</p>
          <TaskTable
            tasks={triage(data.data.tasks)}
            labels={data.data.labels}
            scopes={["kind", "team", "priority", "client"]}
            now={new Date()}
          />
        </>
      ) : (
        <Unavailable reason={data.reason} />
      )}
    </main>
  );
}
