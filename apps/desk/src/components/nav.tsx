"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { text } from "@/lib/text";

const LINKS = [
  ["/", text.myWork],
  ["/triage", text.triage],
  ["/table", text.table],
  ["/board", text.board],
  ["/sprints", text.sprints],
  ["/roadmap", text.roadmap],
  ["/time", text.time],
] as const;

export function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Desk">
      {LINKS.map(([href, label]) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className="nav-link"
            aria-current={active ? "page" : undefined}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
