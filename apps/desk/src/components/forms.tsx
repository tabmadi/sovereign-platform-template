"use client";

import { useActionState } from "react";
import {
  addComment,
  addTime,
  createTask,
  setTaskState,
  startTimer,
  stopTimer,
} from "@/app/actions";
import type { FormState } from "@/lib/result";
import { scopeTitle, text } from "@/lib/text";
import type { Label } from "@/lib/types";

const EMPTY: FormState = {};

function Message({ state }: { state: FormState }) {
  if (state.error) {
    return (
      <p className="form-error" role="alert">
        {state.error}
      </p>
    );
  }
  return null;
}

function Target({ repo, number }: { repo: string; number: number }) {
  return (
    <>
      <input type="hidden" name="repo" value={repo} />
      <input type="hidden" name="number" value={number} />
    </>
  );
}

export function TimerButton({
  repo,
  number,
  running,
}: {
  repo: string;
  number: number;
  running: boolean;
}) {
  const [state, action, pending] = useActionState(running ? stopTimer : startTimer, EMPTY);
  return (
    <form action={action} className="inline">
      <Target repo={repo} number={number} />
      <button type="submit" className={running ? "button danger" : "button"} disabled={pending}>
        {running ? text.stop : text.start}
      </button>
      <Message state={state} />
    </form>
  );
}

export function StateButton({
  repo,
  number,
  open,
}: {
  repo: string;
  number: number;
  open: boolean;
}) {
  const [state, action, pending] = useActionState(setTaskState, EMPTY);
  return (
    <form action={action} className="inline">
      <Target repo={repo} number={number} />
      <input type="hidden" name="state" value={open ? "closed" : "open"} />
      <button type="submit" className="button" disabled={pending}>
        {open ? text.close : text.reopen}
      </button>
      <Message state={state} />
    </form>
  );
}

export function AddTimeForm({ repo, number }: { repo: string; number: number }) {
  const [state, action, pending] = useActionState(addTime, EMPTY);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form action={action} className="row">
      <Target repo={repo} number={number} />
      <label className="field">
        <span>{text.day}</span>
        <input
          type="date"
          name="day"
          max={today}
          defaultValue={state.ok ? today : (state.values?.day ?? today)}
          key={state.ok ? "saved-day" : (state.values?.day ?? today)}
        />
      </label>
      <label className="field">
        <span>{text.addTime}</span>
        <input
          name="duration"
          placeholder={text.addTimeHint}
          defaultValue={state.ok ? "" : (state.values?.duration ?? "")}
          key={state.ok ? "saved" : (state.values?.duration ?? "")}
          required
        />
      </label>
      <button type="submit" className="button" disabled={pending}>
        {text.add}
      </button>
      <Message state={state} />
    </form>
  );
}

export function CommentForm({ repo, number }: { repo: string; number: number }) {
  const [state, action, pending] = useActionState(addComment, EMPTY);
  return (
    <form action={action} className="stack">
      <Target repo={repo} number={number} />
      <label className="field">
        <span>{text.comment}</span>
        <textarea
          name="body"
          rows={3}
          defaultValue={state.ok ? "" : (state.values?.body ?? "")}
          key={state.ok ? `saved-${Date.now()}` : "draft"}
        />
      </label>
      <div>
        <button type="submit" className="button" disabled={pending}>
          {text.send}
        </button>
      </div>
      <Message state={state} />
    </form>
  );
}

export function NewTaskForm({ groups }: { groups: { scope: string; labels: Label[] }[] }) {
  const [state, action, pending] = useActionState(createTask, EMPTY);
  const v = state.values ?? {};
  return (
    <form action={action} className="stack">
      <label className="field">
        <span>{text.title}</span>
        <input name="title" defaultValue={v.title} />
      </label>
      <label className="field">
        <span>{text.description}</span>
        <textarea name="body" rows={6} defaultValue={v.body} />
      </label>
      <div className="grid">
        {groups.map((group) => (
          <label className="field" key={group.scope}>
            <span>{scopeTitle[group.scope] ?? group.scope}</span>
            <select name={group.scope} defaultValue={v[group.scope] ?? ""}>
              <option value="">{text.none}</option>
              {group.labels.map((label) => (
                <option key={label.id} value={label.id}>
                  {label.name.slice(group.scope.length + 1)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div>
        <button type="submit" className="button primary" disabled={pending}>
          {text.create}
        </button>
      </div>
      <Message state={state} />
    </form>
  );
}
