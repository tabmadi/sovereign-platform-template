import Link from "next/link";
import { FieldChip } from "@/components/chip";
import { isOverdue, type Scope, type Task, taskHref } from "@/lib/task";
import { scopeTitle, text } from "@/lib/text";
import type { Label } from "@/lib/types";

export function Due({ task, now }: { task: Task; now: Date }) {
  if (!task.due) {
    return <span className="muted">{text.empty}</span>;
  }
  const late = isOverdue(task, now);
  return (
    <span className={late ? "overdue" : undefined}>
      {task.due.slice(0, 10)}
      {late ? ` ${text.overdue}` : ""}
    </span>
  );
}

export function TaskTable({
  tasks,
  labels,
  scopes,
  now,
}: {
  tasks: readonly Task[];
  labels: readonly Label[];
  scopes: readonly Scope[];
  now: Date;
}) {
  if (tasks.length === 0) {
    return <p className="muted">{text.noTasks}</p>;
  }
  return (
    <div className="scroll">
      <table className="tasks">
        <thead>
          <tr>
            <th>{text.task}</th>
            {scopes.map((scope) => (
              <th key={scope}>{scopeTitle[scope]}</th>
            ))}
            <th>{text.assignee}</th>
            <th>{text.milestone}</th>
            <th>{text.due}</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => (
            <tr key={task.key} className={task.state === "closed" ? "closed" : undefined}>
              <td>
                <Link href={taskHref(task)} className="task-title">
                  {task.title}
                </Link>
                <span className="key">{task.key}</span>
              </td>
              {scopes.map((scope) => (
                <td key={scope}>
                  <FieldChip scope={scope} field={task.fields[scope]} labels={labels} />
                </td>
              ))}
              <td>{task.assignees.join(", ") || <span className="muted">{text.empty}</span>}</td>
              <td>{task.milestone || <span className="muted">{text.empty}</span>}</td>
              <td>
                <Due task={task} now={now} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
