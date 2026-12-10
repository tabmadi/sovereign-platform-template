import { MeTabs } from "@/components/me-tabs";
import { TaskTable } from "@/components/task-table";
import { Unavailable } from "@/components/unavailable";
import { tasksAndLabels } from "@/lib/data";
import { load } from "@/lib/result";
import { forge } from "@/lib/server";
import { sortMyWork } from "@/lib/task";
import { text } from "@/lib/text";

export default async function MyWork() {
  const data = await load(async () =>
    tasksAndLabels(await forge("/"), { state: "open", assigned: true }),
  );
  return (
    <main>
      <h1>{text.me}</h1>
      <MeTabs active="tasks" />
      <p className="lead">{text.myWorkLead}</p>
      {data.ok ? (
        <>
          {data.data.cut ? <p className="notice">{text.cut}</p> : null}
          <p className="muted">{text.tasks(data.data.tasks.length)}</p>
          <TaskTable
            tasks={sortMyWork(data.data.tasks)}
            labels={data.data.labels}
            scopes={["status", "priority", "team"]}
            now={new Date()}
          />
        </>
      ) : (
        <Unavailable reason={data.reason} />
      )}
    </main>
  );
}
