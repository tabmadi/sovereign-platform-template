import Link from "next/link";
import { MilestoneOptions } from "@/components/milestone-options";
import { labelGroups } from "@/lib/data";
import { type MilestoneStyle, milestoneNoun } from "@/lib/milestones";
import type { Scope } from "@/lib/task";
import { scopeTitle, text } from "@/lib/text";
import type { Label } from "@/lib/types";
import { CLOSED, DEFAULT_VIEW, GROUP_KEYS, NONE, type View } from "@/lib/view";

/**
 * The filters of the table and the board, per DSK-044 and DSK-046: search, the field scopes, assignee, and milestone.
 * The table adds grouping with `full`, and keeps the sort that its column headers set, per DSK-048.
 */
export function Filters({
  view,
  labels,
  scopes,
  people,
  milestones,
  style,
  clearHref,
  groupTitles = {},
  full = false,
}: {
  view: View;
  labels: readonly Label[];
  scopes: readonly Scope[];
  people: readonly string[];
  milestones: readonly string[];
  style: MilestoneStyle;
  clearHref: string;
  groupTitles?: Record<string, string>;
  full?: boolean;
}) {
  return (
    <form className={full ? "filters" : "filters compact"} method="get">
      <label className="field">
        <span>{text.search}</span>
        <input name="q" defaultValue={view.q} />
      </label>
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
            {group.scope === "status" ? <option value={CLOSED}>{text.closedStatus}</option> : null}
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
        <span>{milestoneNoun(style)}</span>
        <select name="milestone" defaultValue={view.milestone[0] ?? ""}>
          <option value="">{text.all}</option>
          <option value={NONE}>{text.none}</option>
          <MilestoneOptions items={milestones.map((m) => ({ value: m, title: m }))} style={style} />
        </select>
      </label>
      {full ? (
        <>
          {view.sort === DEFAULT_VIEW.sort && view.dir === DEFAULT_VIEW.dir ? null : (
            <>
              <input type="hidden" name="sort" value={view.sort} />
              <input type="hidden" name="dir" value={view.dir} />
            </>
          )}
          <label className="field">
            <span>{text.groupBy}</span>
            <select name="group" defaultValue={view.group}>
              <option value="">{text.noGroup}</option>
              {GROUP_KEYS.map((k) => (
                <option key={k} value={k}>
                  {groupTitles[k] ?? k}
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
