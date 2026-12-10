import Link from "next/link";
import { text } from "@/lib/text";

export function TimeTabs({ active }: { active: "week" | "report" }) {
  return (
    <nav className="tabs" aria-label={text.time}>
      <Link href="/time" aria-current={active === "week" ? "page" : undefined}>
        {text.myWeek}
      </Link>
      <Link href="/time/report" aria-current={active === "report" ? "page" : undefined}>
        {text.report}
      </Link>
    </nav>
  );
}
