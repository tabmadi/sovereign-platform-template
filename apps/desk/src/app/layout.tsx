// The frame of every desk page: the navigation and the running timers.
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Nav } from "@/components/nav";
import { TimerBar } from "@/components/timer-bar";
import { load } from "@/lib/result";
import { config, currentSession, forge } from "@/lib/server";
import { text } from "@/lib/text";
import "./styles.css";

export const metadata: Metadata = { title: text.brand };
// Every page reads the forge at request time, so nothing renders at build time.
export const dynamic = "force-dynamic";

async function Account() {
  const session = await currentSession();
  if (!session) {
    return null;
  }
  const watches = await load(async () => await (await forge()).stopwatches());
  return (
    <div className="account">
      {watches.ok ? (
        // A new key with each answer of the forge restarts the clock from the seconds in that answer.
        <TimerBar
          key={watches.data.map((w) => `${w.repo_name}#${w.issue_index}:${w.seconds}`).join(",")}
          watches={watches.data}
        />
      ) : null}
      <span className="login">{session.login}</span>
      {config().fixtures ? (
        <span className="pill">{text.designData}</span>
      ) : (
        <form action="/auth/sign-out" method="post">
          <button type="submit" className="link">
            {text.signOut}
          </button>
        </form>
      )}
    </div>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {/* No prefetch here: the header also shows to a person with no session, and a prefetch would follow the sign-in
        redirect to the forge, which the CSP blocks. */}
        <header className="top">
          <Link href="/" prefetch={false} className="brand">
            {text.brand}
          </Link>
          <Nav />
          <Link href="/new" prefetch={false} className="button primary small">
            {text.newTask}
          </Link>
          <Account />
        </header>
        {children}
      </body>
    </html>
  );
}
