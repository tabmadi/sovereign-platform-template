"use client";

import { type ChangeEvent, useActionState, useCallback, useState, useTransition } from "react";
import { bulkMilestone, quickPlan, setPlan } from "@/app/actions";
import { NO_MILESTONE, type RepoOptions } from "@/lib/plan";
import type { FormState } from "@/lib/result";
import { text } from "@/lib/text";

const EMPTY: FormState = {};

function ErrorText({ error }: { error?: string }) {
  return error ? (
    <span className="form-error" role="alert">
      {error}
    </span>
  ) : null;
}

/** The assignees and milestone of a task on its page, per DSK-065. */
export function PlanForm({
  repo,
  number,
  assignees,
  milestoneId,
  options,
}: {
  repo: string;
  number: number;
  assignees: string[];
  milestoneId: number;
  options: RepoOptions;
}) {
  const [state, action, pending] = useActionState(setPlan, EMPTY);
  const people = [...new Set([...options.people, ...assignees])].sort((a, b) => a.localeCompare(b));
  return (
    <form action={action} className="stack plan">
      <input type="hidden" name="repo" value={repo} />
      <input type="hidden" name="number" value={number} />
      <fieldset className="people-picker">
        <legend>{text.assignee}</legend>
        {people.map((p) => (
          <label key={p} className="check">
            <input
              type="checkbox"
              name="assignee"
              value={p}
              defaultChecked={assignees.includes(p)}
            />
            {p}
          </label>
        ))}
      </fieldset>
      <label className="field">
        <span>{text.milestone}</span>
        <select name="milestone" defaultValue={String(milestoneId)}>
          <option value="0">{text.none}</option>
          {options.milestones.map((m) => (
            <option key={m.id} value={m.id}>
              {m.title}
            </option>
          ))}
        </select>
      </label>
      <div>
        <button type="submit" className="button" disabled={pending}>
          {text.save}
        </button>
      </div>
      <ErrorText error={state.error} />
    </form>
  );
}

/**
 * The compact pickers of a board card or a table row, per DSK-065. Choosing a person makes them the only assignee. A
 * refused change returns the old value with the reason.
 */
export function QuickPlan({
  repo,
  number,
  assignees,
  milestone,
  options,
}: {
  repo: string;
  number: number;
  assignees: string[];
  milestone: string;
  options: RepoOptions;
}) {
  const [who, setWho] = useState(
    assignees.length === 1 ? (assignees[0] ?? "") : assignees.length === 0 ? "" : "*",
  );
  const currentId = options.milestones.find((m) => m.title === milestone)?.id ?? 0;
  const [where, setWhere] = useState(String(currentId));
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const run = useCallback(
    (change: { assignee?: string; milestone?: number }, undo: () => void) => {
      setError("");
      start(async () => {
        const result = await quickPlan(repo, number, change);
        if (!result.ok) {
          undo();
          setError(result.error ?? "");
        }
      });
    },
    [repo, number],
  );
  const onWho = useCallback(
    (e: ChangeEvent<HTMLSelectElement>) => {
      const before = who;
      setWho(e.target.value);
      run({ assignee: e.target.value }, () => setWho(before));
    },
    [who, run],
  );
  const onWhere = useCallback(
    (e: ChangeEvent<HTMLSelectElement>) => {
      const before = where;
      setWhere(e.target.value);
      run({ milestone: Number(e.target.value) }, () => setWhere(before));
    },
    [where, run],
  );
  const people = [...new Set([...options.people, ...assignees])].sort((a, b) => a.localeCompare(b));
  return (
    <div className="quick-plan">
      <label>
        <span className="sr">{text.assignee}</span>
        <select value={who} onChange={onWho} disabled={pending}>
          <option value="">{text.nobody}</option>
          {who === "*" ? (
            <option value="*" disabled={true}>
              {assignees.join(", ")}
            </option>
          ) : null}
          {people.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="sr">{text.milestone}</span>
        <select value={where} onChange={onWhere} disabled={pending}>
          <option value="0">{text.noMilestone}</option>
          {options.milestones.map((m) => (
            <option key={m.id} value={m.id}>
              {m.title}
            </option>
          ))}
        </select>
      </label>
      <ErrorText error={error} />
    </div>
  );
}

/** The bar that moves the checked rows of the table to one sprint, per DSK-066. Rows join it by `form="bulk"`. */
export function BulkMilestone({ titles }: { titles: string[] }) {
  const [state, action, pending] = useActionState(bulkMilestone, EMPTY);
  return (
    <form id="bulk" action={action} className="bulk">
      <label className="field">
        <span>{text.moveToSprint}</span>
        <select name="milestone" defaultValue="">
          <option value="" disabled={true}>
            {text.choose}
          </option>
          {titles.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
          <option value={NO_MILESTONE}>{text.noMilestone}</option>
        </select>
      </label>
      <button type="submit" className="button" disabled={pending}>
        {text.moveChecked}
      </button>
      {state.ok ? <span className="muted">{text.saved}</span> : null}
      <ErrorText error={state.error} />
    </form>
  );
}
