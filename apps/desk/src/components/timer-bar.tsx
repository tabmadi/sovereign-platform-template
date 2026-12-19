"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TimerButton } from "@/components/forms";
import { text } from "@/lib/text";
import type { Stopwatch } from "@/lib/types";

function clock(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** The running timers of the person, per DSK-050. The clock counts from the seconds that the forge returned. */
export function TimerBar({ watches }: { watches: Stopwatch[] }) {
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(since);
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(id);
    };
  }, []);
  if (watches.length === 0) {
    return null;
  }
  return (
    <div className="timers">
      {watches.map((w) => (
        <div className="timer" key={`${w.repo_name}#${w.issue_index}`}>
          <span className="pulse" aria-hidden="true" />
          <span className="sr">{text.running}</span>
          <Link href={`/tasks/${encodeURIComponent(w.repo_name)}/${w.issue_index}`}>
            {w.issue_title}
          </Link>
          <span className="clock">{clock(w.seconds + Math.floor((now - since) / 1000))}</span>
          <TimerButton repo={w.repo_name} number={w.issue_index} running />
        </div>
      ))}
    </div>
  );
}
