import type { MilestoneStyle } from "@/lib/milestones";
import { splitBySprint } from "@/lib/milestones";
import { text } from "@/lib/text";

/** The options of a milestone select. Both styles in one organization show two groups, per DSK-047. */
export function MilestoneOptions({
  items,
  style,
}: {
  items: readonly { value: string; title: string }[];
  style: MilestoneStyle;
}) {
  const { sprints, others } = splitBySprint(items);
  const options = (list: readonly { value: string; title: string }[]) =>
    list.map((i) => (
      <option key={i.value} value={i.value}>
        {i.title}
      </option>
    ));
  if (style !== "mixed") {
    return <>{options([...sprints, ...others])}</>;
  }
  return (
    <>
      {sprints.length > 0 ? <optgroup label={text.sprints}>{options(sprints)}</optgroup> : null}
      {others.length > 0 ? <optgroup label={text.milestones}>{options(others)}</optgroup> : null}
    </>
  );
}
