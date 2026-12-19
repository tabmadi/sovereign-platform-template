// Loads browser observability off the critical path, per ADR-0400 and ADR-0500.
"use client";

import { useEffect } from "react";

export function ObservabilityInit() {
  useEffect(() => {
    let cancelled = false;
    const load = () => {
      if (cancelled) {
        return;
      }
      // A RUM load failure must never break the page that RUM measures. So the rejection is ignored on purpose:
      // there is nowhere to report it when the reporter itself failed to load.
      import("@/lib/observability/client")
        .then(({ initBrowserObservability }) => {
          if (!cancelled) {
            initBrowserObservability();
          }
        })
        .catch(() => undefined);
    };

    let idleHandle: number | undefined;
    let timer: number | undefined;
    const schedule = () => {
      const idle = window.requestIdleCallback;
      if (typeof idle === "function") {
        idleHandle = idle(load, { timeout: 5000 });
      } else {
        timer = window.setTimeout(load, 2000);
      }
    };

    if (document.readyState === "complete") {
      schedule();
    } else {
      window.addEventListener("load", schedule, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener("load", schedule);
      // Safari has no cancelIdleCallback, though the DOM types always declare it.
      if (idleHandle !== undefined && "cancelIdleCallback" in window) {
        window.cancelIdleCallback(idleHandle);
      }
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, []);
  return null;
}
