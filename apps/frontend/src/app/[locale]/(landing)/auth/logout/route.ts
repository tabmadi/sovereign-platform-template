// Sign-out, per ADR-0304. Kratos gives a logout URL with a token for the session of the cookie, and the browser follows it.
// Only a POST signs out, so a link on another site cannot end a session, per OWASP ASVS 5.0 V3.5.3.
import { type NextRequest, NextResponse } from "next/server";
import { KRATOS_PUBLIC } from "@/lib/auth/kratos-public";
import { requestCookie } from "@/lib/auth/request-cookie";
import { readJson } from "@/lib/json";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const home = new URL("/", request.url);
  const cookie = await requestCookie();
  if (!cookie) {
    return NextResponse.redirect(home, 303);
  }
  const res = await fetch(`${KRATOS_PUBLIC}/self-service/logout/browser`, {
    headers: { cookie },
    cache: "no-store",
  }).catch(() => null);
  if (res === null || !res.ok) {
    return NextResponse.redirect(home, 303);
  }
  const { logout_url: logoutUrl } = await readJson<{ logout_url: string }>(res);
  return NextResponse.redirect(logoutUrl, 303);
}
