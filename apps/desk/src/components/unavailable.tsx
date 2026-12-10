import { text } from "@/lib/text";

/** A failed read, per DSK-014. The page shows the reason and no data. */
export function Unavailable({ reason }: { reason: string }) {
  return (
    <div className="notice error" role="alert">
      <strong>{text.unavailable}</strong>
      <p>{reason}</p>
    </div>
  );
}
