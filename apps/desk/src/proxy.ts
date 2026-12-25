// Every page passes here first, per DSK-001, DSK-006, and DSK-007. A person with no session goes to sign in, and a
// session near its end is renewed before the page reads the forge.

import { contentSecurityPolicy, newNonce, withNonce } from "@libs/csp";
import { type NextRequest, NextResponse } from "next/server";
import { oauthConfig, readConfig } from "./lib/config";
import { refreshTokens } from "./lib/oauth";
import { importKey, seal, unseal } from "./lib/seal";
import {
  cookieOptions,
  ensureFresh,
  isOpenPath,
  SESSION_COOKIE,
  type Session,
} from "./lib/session";

function toSignIn(request: NextRequest): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = "/auth/sign-in";
  url.search = `?returnTo=${encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search)}`;
  const res = NextResponse.redirect(url);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}

async function gate(request: NextRequest, headers: Headers): Promise<NextResponse> {
  const cfg = readConfig();
  if (cfg.fixtures || isOpenPath(request.nextUrl.pathname)) {
    return NextResponse.next({ request: { headers } });
  }
  const key = await importKey(cfg.sessionKey);
  const session = await unseal<Session>(key, request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    return toSignIn(request);
  }
  let fresh: { session: Session | null; renewed: boolean };
  try {
    const oauth = oauthConfig(cfg);
    fresh = await ensureFresh(
      session,
      Date.now(),
      async (token) => await refreshTokens(fetch, oauth, token, Date.now()),
    );
  } catch {
    // The forge did not answer the renewal. The page then reads the forge and shows that it is unavailable.
    return NextResponse.next({ request: { headers } });
  }
  if (!fresh.session) {
    return toSignIn(request);
  }
  if (!fresh.renewed) {
    return NextResponse.next({ request: { headers } });
  }
  const sealed = await seal(key, fresh.session);
  request.cookies.set(SESSION_COOKIE, sealed);
  headers.set("cookie", request.headers.get("cookie") ?? "");
  const res = NextResponse.next({ request: { headers } });
  res.cookies.set(SESSION_COOKIE, sealed, cookieOptions);
  return res;
}

// A CSP nonce for each request, per ADR-0400. Every answer of the gate carries the policy.
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const nonce = newNonce();
  const csp = contentSecurityPolicy(nonce);
  const res = await gate(request, withNonce(request.headers, nonce, csp));
  res.headers.set("content-security-policy", csp);
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
