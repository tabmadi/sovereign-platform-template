// The other sessions of the signed-in person, through the Kratos public API, per ADR-0304 and OWASP ASVS 5.0 V7.5.2.
// Every call forwards the cookie of the request, so Kratos answers only for that identity.
import "server-only";
import { KRATOS_PUBLIC } from "@/lib/auth/kratos-public";
import { readJson } from "@/lib/json";

export type OtherSession = { id: string; authenticatedAt: string; device: string };

type KratosSession = { id: string; authenticated_at?: string; devices?: { user_agent?: string }[] };

export async function otherSessions(cookie: string): Promise<OtherSession[]> {
  const res = await fetch(`${KRATOS_PUBLIC}/sessions`, { headers: { cookie }, cache: "no-store" });
  if (!res.ok) {
    return [];
  }
  return (await readJson<KratosSession[]>(res)).map((s) => ({
    id: s.id,
    authenticatedAt: s.authenticated_at ?? "",
    device: s.devices?.[0]?.user_agent ?? "",
  }));
}

/** Ends one other session. Kratos refuses an id that is not a session of this identity. */
export async function endSession(cookie: string, id: string): Promise<void> {
  await fetch(`${KRATOS_PUBLIC}/sessions/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { cookie },
  });
}

export async function endOtherSessions(cookie: string): Promise<void> {
  await fetch(`${KRATOS_PUBLIC}/sessions`, { method: "DELETE", headers: { cookie } });
}
