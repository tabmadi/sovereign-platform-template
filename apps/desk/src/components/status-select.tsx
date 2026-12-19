"use client";

import { type ChangeEvent, useCallback, useState, useTransition } from "react";
import { moveTask } from "@/app/actions";
import { text } from "@/lib/text";

export type StatusOption = { value: string; labelId: number | null; title: string };

/** The status of one task, as on the board, per DSK-037. A refused change returns the old value with the reason. */
export function StatusSelect({
  repo,
  number,
  value,
  options,
}: {
  repo: string;
  number: number;
  value: string;
  options: StatusOption[];
}) {
  const [current, setCurrent] = useState(value);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const onChange = useCallback(
    (e: ChangeEvent<HTMLSelectElement>) => {
      const to = options.find((o) => o.value === e.target.value);
      if (!to) {
        return;
      }
      const before = current;
      setCurrent(to.value);
      setError("");
      start(async () => {
        const result = await moveTask(repo, number, to.labelId);
        if (result.ok !== true) {
          setCurrent(before);
          setError(result.error ?? "");
        }
      });
    },
    [options, current, repo, number],
  );
  return (
    <label className="field">
      <span>{text.status}</span>
      <select value={current} disabled={pending} onChange={onChange}>
        {options.map((o) => (
          <option key={o.value || "none"} value={o.value}>
            {o.title}
          </option>
        ))}
      </select>
      {error ? (
        <span className="form-error" role="alert">
          {error}
        </span>
      ) : null}
    </label>
  );
}
