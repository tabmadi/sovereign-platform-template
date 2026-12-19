// Every page passes here first, per DSK-001, DSK-006, and DSK-007. A person with no session goes to sign in, and a
// session near its end is renewed before the page reads the forge.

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

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const cfg = readConfig();
  if (cfg.fixtures || isOpenPath(request.nextUrl.pathname)) {
    return NextResponse.next();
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
    return NextResponse.next();
  }
  if (!fresh.session) {
    return toSignIn(request);
  }
  if (!fresh.renewed) {
    return NextResponse.next();
  }
  const sealed = await seal(key, fresh.session);
  request.cookies.set(SESSION_COOKIE, sealed);
  const res = NextResponse.next({ request: { headers: request.headers } });
  res.cookies.set(SESSION_COOKIE, sealed, cookieOptions);
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
