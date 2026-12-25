"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { text } from "@/lib/text";

const LINKS = [
  ["/", text.me],
  ["/table", text.table],
  ["/board", text.board],
  ["/sprints", text.sprints],
  ["/report", text.report],
] as const;

export function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Desk">
      {LINKS.map(([href, label]) => {
        const active =
          href === "/" ? path === "/" || path.startsWith("/me/") : path.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            prefetch={false}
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
