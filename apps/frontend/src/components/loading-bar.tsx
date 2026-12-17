/** The loading signal: a thin bar along the top edge that covers no control. The label is for screen readers only. */
export function LoadingBar({ label }: { label: string }) {
  return (
    <div
      data-slot="loading-bar"
      className="pointer-events-none fixed inset-x-0 top-0 z-[90] h-0.5 overflow-hidden bg-primary/20"
    >
      <div className="h-full w-1/3 bg-primary motion-safe:animate-[loading-bar_1.2s_ease-in-out_infinite] rtl:-scale-x-100" />
      <span role="status" className="sr-only">
        {label}
      </span>
    </div>
  );
}
