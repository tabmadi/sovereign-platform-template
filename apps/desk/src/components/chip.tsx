import { cssColor, textOn } from "@/lib/color";
import type { Field, Scope } from "@/lib/task";
import { text } from "@/lib/text";
import type { Label } from "@/lib/types";

export function Chip({ label }: { label: Label }) {
  const bg = cssColor(label.color);
  return (
    <span
      className="chip"
      style={{ background: bg, color: textOn(label.color) }}
      title={label.description === "" ? label.name : label.description}
    >
      {label.name}
    </span>
  );
}

/** The value of one field, in the colour of its label. */
export function FieldChip({
  scope,
  field,
  labels,
}: {
  scope: Scope;
  field: Field;
  labels: readonly Label[];
}) {
  if (field.value === "") {
    return <span className="muted">{text.empty}</span>;
  }
  const label = labels.find((l) => l.name === `${scope}/${field.value}`);
  const color = label?.color ?? "dddddd";
  return (
    <span
      className={field.conflict ? "chip conflict" : "chip"}
      style={{ background: cssColor(color), color: textOn(color) }}
      title={field.conflict ? `More than one ${scope} label` : undefined}
    >
      {field.value}
      {field.conflict ? text.conflictMark : ""}
    </span>
  );
}
