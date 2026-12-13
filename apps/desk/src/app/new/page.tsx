import { NewTaskForm } from "@/components/forms";
import { Unavailable } from "@/components/unavailable";
import { labelGroups } from "@/lib/data";
import { load } from "@/lib/result";
import { forge } from "@/lib/server";
import { LABEL_SCOPES } from "@/lib/task";
import { text } from "@/lib/text";

export default async function NewTask() {
  const labels = await load(async () => (await forge("/new")).orgLabels());
  return (
    <main className="narrow">
      <h1>{text.newTask}</h1>
      <p className="lead">{text.newTaskLead}</p>
      {labels.ok ? (
        <NewTaskForm groups={labelGroups(labels.data, LABEL_SCOPES)} />
      ) : (
        <Unavailable reason={labels.reason} />
      )}
    </main>
  );
}
