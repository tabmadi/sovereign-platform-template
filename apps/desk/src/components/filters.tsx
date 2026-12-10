import Link from "next/link";
import { labelGroups } from "@/lib/data";
import type { Scope } from "@/lib/task";
import { scopeTitle, text } from "@/lib/text";
import type { Label } from "@/lib/types";
import { GROUP_KEYS, NONE, SORT_KEYS, type View } from "@/lib/view";

const KEY_TITLE: Record<string, string> = {
  ...scopeTitle,
  title: text.title,
  repo: text.repo,
  assignee: text.assignee,
  milestone: text.milestone,
  due: text.due,
  updated: text.updated,
  created: text.created,
};

/**
 * The filters of the table and the board, per DSK-032 and DSK-044: search, the field scopes, assignee, and milestone.
 * The table adds state, sort, and grouping with `full`.
 */
export function Filters({
  view,
  labels,
  scopes,
  people,
  milestones,
  clearHref,
  full = false,
}: {
  view: View;
  labels: readonly Label[];
  scopes: readonly Scope[];
  people: readonly string[];
  milestones: readonly string[];
  clearHref: string;
  full?: boolean;
}) {
  return (
    <form className={full ? "filters" : "filters compact"} method="get">
      <label className="field">
        <span>{text.search}</span>
        <input name="q" defaultValue={view.q} />
      </label>
      {full ? (
        <label className="field">
          <span>{text.state}</span>
          <select name="state" defaultValue={view.state}>
            <option value="open">{text.open}</option>
            <option value="closed">{text.closed}</option>
            <option value="all">{text.all}</option>
          </select>
        </label>
      ) : null}
      {labelGroups(labels, scopes).map((group) => (
        <label className="field" key={group.scope}>
          <span>{scopeTitle[group.scope]}</span>
          <select name={group.scope} defaultValue={view.fields[group.scope as Scope]?.[0] ?? ""}>
            <option value="">{text.all}</option>
            <option value={NONE}>{text.none}</option>
            {group.labels.map((l) => (
              <option key={l.id} value={l.name.slice(group.scope.length + 1)}>
                {l.name.slice(group.scope.length + 1)}
              </option>
            ))}
          </select>
        </label>
      ))}
      <label className="field">
        <span>{text.assignee}</span>
        <select name="assignee" defaultValue={view.assignee[0] ?? ""}>
          <option value="">{text.all}</option>
          <option value={NONE}>{text.none}</option>
          {people.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{text.milestone}</span>
        <select name="milestone" defaultValue={view.milestone[0] ?? ""}>
          <option value="">{text.all}</option>
          <option value={NONE}>{text.none}</option>
          {milestones.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
      </label>
      {full ? (
        <>
          <label className="field">
            <span>{text.sortBy}</span>
            <select name="sort" defaultValue={view.sort}>
              {SORT_KEYS.map((k) => (
                <option key={k} value={k}>
                  {KEY_TITLE[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{text.order}</span>
            <select name="dir" defaultValue={view.dir}>
              <option value="asc">{text.ascending}</option>
              <option value="desc">{text.descending}</option>
            </select>
          </label>
          <label className="field">
            <span>{text.groupBy}</span>
            <select name="group" defaultValue={view.group}>
              <option value="">{text.noGroup}</option>
              {GROUP_KEYS.map((k) => (
                <option key={k} value={k}>
                  {KEY_TITLE[k]}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : null}
      <div className="actions">
        <button type="submit" className="button primary">
          {text.apply}
        </button>
        <Link href={clearHref} className="button">
          {text.clear}
        </Link>
      </div>
    </form>
  );
}
