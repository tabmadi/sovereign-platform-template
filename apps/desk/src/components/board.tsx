"use client";

import Link from "next/link";
import {
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useOptimistic,
  useState,
  useTransition,
} from "react";
import { moveTask } from "@/app/actions";
import { FieldChip } from "@/components/chip";
import { QuickPlan } from "@/components/plan";
import type { MilestoneStyle } from "@/lib/milestones";
import type { RepoOptions } from "@/lib/plan";
import type { Task } from "@/lib/task";
import { text } from "@/lib/text";
import type { Label } from "@/lib/types";

export type BoardColumn = {
  value: string;
  labelId: number | null;
  title: string;
  color: string;
  tasks: Task[];
};

type Move = { key: string; to: string };
type MoveFn = (task: Task, to: string) => void;
type Options = Record<string, RepoOptions>;
const NO_OPTIONS: RepoOptions = { people: [], milestones: [] };

function applyMove(state: BoardColumn[], move: Move): BoardColumn[] {
  const task = state.flatMap((c) => c.tasks).find((t) => t.key === move.key);
  if (!task) {
    return state;
  }
  return state.map((c) => {
    const rest = c.tasks.filter((t) => t.key !== move.key);
    return { ...c, tasks: c.value === move.to ? [task, ...rest] : rest };
  });
}

function Card({
  task,
  column,
  columns,
  labels,
  options,
  style,
  now,
  onMove,
}: {
  task: Task;
  column: BoardColumn;
  columns: BoardColumn[];
  labels: Label[];
  options: Options;
  style: MilestoneStyle;
  now: string;
  onMove: MoveFn;
}) {
  const onDragStart = useCallback(
    (e: DragEvent<HTMLElement>) => e.dataTransfer.setData("text/plain", task.key),
    [task.key],
  );
  const onChange = useCallback(
    (e: ChangeEvent<HTMLSelectElement>) => onMove(task, e.target.value),
    [onMove, task],
  );
  const late = task.due !== "" && task.state === "open" && task.due < now;
  const due = task.due ? task.due.slice(0, 10) : "";
  return (
    <article className="card" draggable={true} onDragStart={onDragStart}>
      <Link href={`/tasks/${encodeURIComponent(task.repo)}/${task.number}`} className="task-title">
        {task.title}
      </Link>
      <div className="meta">
        <span className="key">{task.key}</span>
        <FieldChip scope="priority" field={task.fields.priority} labels={labels} />
        <FieldChip scope="team" field={task.fields.team} labels={labels} />
        {due ? (
          <span className={late ? "overdue" : "muted"}>
            {due}
            {task.dueFromSprint ? <span className="hint">{text.sprintHint}</span> : null}
          </span>
        ) : null}
      </div>
      <QuickPlan
        key={`${task.assignees.join(",")}|${task.milestone}`}
        repo={task.repo}
        number={task.number}
        assignees={task.assignees}
        milestone={task.milestone}
        options={options[task.repo] ?? NO_OPTIONS}
        style={style}
      />
      <label className="move">
        <span className="sr">{text.moveTo}</span>
        <select value={column.value} onChange={onChange}>
          {columns.map((c) => (
            <option key={c.value || "none"} value={c.value}>
              {c.title}
            </option>
          ))}
        </select>
      </label>
    </article>
  );
}

function Column({
  column,
  columns,
  labels,
  options,
  style,
  now,
  onMove,
  find,
}: {
  column: BoardColumn;
  columns: BoardColumn[];
  labels: Label[];
  options: Options;
  style: MilestoneStyle;
  now: string;
  onMove: MoveFn;
  find: (key: string) => Task | undefined;
}) {
  const onDragOver = useCallback((e: DragEvent<HTMLElement>) => e.preventDefault(), []);
  const onDrop = useCallback(
    (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      const task = find(e.dataTransfer.getData("text/plain"));
      if (task) {
        onMove(task, column.value);
      }
    },
    [find, onMove, column.value],
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a drop target for the drag shortcut. Each card's status select is the keyboard path.
    <section className="column" onDragOver={onDragOver} onDrop={onDrop}>
      <h2>
        <span className="dot" style={{ background: column.color }} />
        {column.title}
        <span className="count">{column.tasks.length}</span>
      </h2>
      {column.tasks.map((task) => (
        <Card
          key={task.key}
          task={task}
          column={column}
          columns={columns}
          labels={labels}
          options={options}
          style={style}
          now={now}
          onMove={onMove}
        />
      ))}
    </section>
  );
}

/** The board, per DSK-036 and DSK-037. A move shows at once, and a refused move returns the card with the reason. */
export function Board({
  columns,
  labels,
  options,
  style,
  now,
}: {
  columns: BoardColumn[];
  labels: Label[];
  options: Options;
  style: MilestoneStyle;
  now: string;
}) {
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [view, optimisticMove] = useOptimistic(columns, applyMove);

  const onMove = useCallback<MoveFn>(
    (task, to) => {
      const target = view.find((c) => c.value === to);
      if (!target || task.fields.status.value === to) {
        return;
      }
      setError("");
      startTransition(async () => {
        optimisticMove({ key: task.key, to });
        const result = await moveTask(task.repo, task.number, target.labelId);
        if (!result.ok) {
          setError(`${task.key}: ${result.error ?? ""}`);
        }
      });
    },
    [view, optimisticMove],
  );
  const find = useCallback(
    (key: string) => view.flatMap((c) => c.tasks).find((t) => t.key === key),
    [view],
  );

  return (
    <>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className={pending ? "board busy" : "board"}>
        {view.map((column) => (
          <Column
            key={column.value || "none"}
            column={column}
            columns={view}
            labels={labels}
            options={options}
            style={style}
            now={now}
            onMove={onMove}
            find={find}
          />
        ))}
      </div>
    </>
  );
}
