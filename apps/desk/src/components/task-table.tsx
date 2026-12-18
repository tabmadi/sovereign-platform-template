import Link from "next/link";
import { FieldChip } from "@/components/chip";
import { QuickPlan } from "@/components/plan";
import { type MilestoneStyle, milestoneNoun } from "@/lib/milestones";
import type { RepoOptions } from "@/lib/plan";
import { isOverdue, type Scope, type Task, taskHref } from "@/lib/task";
import { scopeTitle, text } from "@/lib/text";
import type { Label } from "@/lib/types";
import { type SortKey, sortHref, type View } from "@/lib/view";

/** A column header. With a view, it is a link that sorts by its column, per DSK-048. */
function Head({
  title,
  column,
  sorting,
}: {
  title: string;
  column: SortKey;
  sorting?: { view: View; path: string } | undefined;
}) {
  if (!sorting) {
    return <th scope="col">{title}</th>;
  }
  const { href, active } = sortHref(sorting.view, column, sorting.path);
  return (
    <th
      scope="col"
      aria-sort={active === "asc" ? "ascending" : active === "desc" ? "descending" : undefined}
    >
      <Link href={href} className="sort-link">
        {title}
        {active ? <span aria-hidden="true">{active === "asc" ? " ^" : " v"}</span> : null}
      </Link>
    </th>
  );
}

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
  sorting,
  style = "flow",
}: {
  tasks: readonly Task[];
  labels: readonly Label[];
  scopes: readonly Scope[];
  now: Date;
  /** The picker options of each repository. With them, the assignee and milestone cells are pickers, per DSK-065. */
  options?: Record<string, RepoOptions>;
  /** A check box on each row that joins the bulk form, per DSK-066. */
  selectable?: boolean;
  /** The view and the page path that the headers sort, per DSK-048. */
  sorting?: { view: View; path: string };
  /** How the organization names its milestones, per DSK-047. */
  style?: MilestoneStyle;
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
            <Head title={text.task} column="title" sorting={sorting} />
            {scopes.map((scope) => (
              <Head
                key={scope}
                title={scopeTitle[scope] ?? scope}
                column={scope}
                sorting={sorting}
              />
            ))}
            <Head title={text.assignee} column="assignee" sorting={sorting} />
            <Head title={milestoneNoun(style)} column="milestone" sorting={sorting} />
            <Head title={text.due} column="due" sorting={sorting} />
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
                    style={style}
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
