"use client";

import { useCallback, useState } from "react";
import type { GridRow } from "@/lib/report-view";
import { text } from "@/lib/text";
import { formatDuration } from "@/lib/time";

function Cells({ row }: { row: GridRow }) {
  return (
    <>
      {row.cells.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a cell's place is its column, and the columns never reorder.
        <td key={i} className="num">
          {s ? formatDuration(s) : ""}
        </td>
      ))}
      <td className="num total">{formatDuration(row.seconds)}</td>
    </>
  );
}

/** One group of the timesheet grid. It opens to show its tasks or entries, per DSK-083. */
export function GridGroup({ row }: { row: GridRow }) {
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => {
    setOpen((o) => !o);
  }, []);
  return (
    <tbody>
      <tr className="group-row">
        <th scope="row">
          {row.children.length > 0 ? (
            <button type="button" className="expand" aria-expanded={open} onClick={toggle}>
              {open ? "-" : "+"}
            </button>
          ) : null}
          {row.key || <span className="muted">{text.none}</span>}
        </th>
        <Cells row={row} />
      </tr>
      {open
        ? row.children.map((child) => (
            <tr key={child.key || "none"} className="child-row">
              <th scope="row">{child.key || <span className="muted">{text.none}</span>}</th>
              <Cells row={child} />
            </tr>
          ))
        : null}
    </tbody>
  );
}
