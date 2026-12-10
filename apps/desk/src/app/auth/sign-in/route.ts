// The start of a sign-in, per DSK-001: a state value and a PKCE verifier, sealed in a short cookie, then the forge.
import { NextResponse } from "next/server";
import { oauthConfig } from "@/lib/config";
import { authorizeUrl } from "@/lib/oauth";
import { pkceChallenge, randomToken, seal } from "@/lib/seal";
import { config, sessionKey } from "@/lib/server";
import { cookieOptions, FLOW_COOKIE, type Flow, safeReturnTo } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const cfg = config();
  const params = new URL(request.url).searchParams;
  if (cfg.fixtures) {
    return NextResponse.redirect(new URL(safeReturnTo(params.get("returnTo")), cfg.origin));
  }
  const flow: Flow = {
    state: randomToken(),
    verifier: randomToken(48),
    returnTo: safeReturnTo(params.get("returnTo")),
  };
  const res = NextResponse.redirect(
    authorizeUrl(oauthConfig(cfg), flow.state, await pkceChallenge(flow.verifier)),
  );
  res.cookies.set(FLOW_COOKIE, await seal(await sessionKey(), flow), {
    ...cookieOptions,
    maxAge: 600,
  });
  return res;
}
