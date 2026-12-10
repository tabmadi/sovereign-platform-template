import Link from "next/link";
import { text } from "@/lib/text";

/** The two views of Me: the person's open tasks and their week of time, per DSK-030 and DSK-054. */
export function MeTabs({ active }: { active: "tasks" | "time" }) {
  return (
    <nav className="tabs" aria-label={text.me}>
      <Link href="/" aria-current={active === "tasks" ? "page" : undefined}>
        {text.myTasks}
      </Link>
      <Link href="/me/time" aria-current={active === "time" ? "page" : undefined}>
        {text.myTime}
      </Link>
    </nav>
  );
}
