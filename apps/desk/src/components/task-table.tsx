import Link from "next/link";
import { FieldChip } from "@/components/chip";
import { QuickPlan } from "@/components/plan";
import type { RepoOptions } from "@/lib/plan";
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
      {task.dueFromSprint ? <span className="hint">{text.sprintHint}</span> : null}
      {late ? ` ${text.overdue}` : ""}
    </span>
  );
}

export function TaskTable({
  tasks,
  labels,
  scopes,
  now,
  options,
  selectable = false,
}: {
  tasks: readonly Task[];
  labels: readonly Label[];
  scopes: readonly Scope[];
  now: Date;
  /** The picker options of each repository. With them, the assignee and milestone cells are pickers, per DSK-065. */
  options?: Record<string, RepoOptions>;
  /** A check box on each row that joins the bulk form, per DSK-066. */
  selectable?: boolean;
}) {
  if (tasks.length === 0) {
    return <p className="muted">{text.noTasks}</p>;
  }
  return (
    <div className="scroll">
      <table className="tasks">
        <thead>
          <tr>
            {selectable ? (
              <th>
                <span className="sr">{text.select}</span>
              </th>
            ) : null}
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
              {selectable ? (
                <td>
                  <input
                    type="checkbox"
                    form="bulk"
                    name="task"
                    value={task.key}
                    aria-label={`${text.select} ${task.key}`}
                  />
                </td>
              ) : null}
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
              {options?.[task.repo] ? (
                <td colSpan={2}>
                  <QuickPlan
                    key={`${task.assignees.join(",")}|${task.milestone}`}
                    repo={task.repo}
                    number={task.number}
                    assignees={task.assignees}
                    milestone={task.milestone}
                    options={options[task.repo] ?? { people: [], milestones: [] }}
                  />
                </td>
              ) : (
                <>
                  <td>
                    {task.assignees.join(", ") || <span className="muted">{text.empty}</span>}
                  </td>
                  <td>{task.milestone || <span className="muted">{text.empty}</span>}</td>
                </>
              )}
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
