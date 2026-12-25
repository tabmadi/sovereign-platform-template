// A CSP nonce for each request, per ADR-0400. The edge gates the console, per ADR-0401, so this sets only the policy.
import { contentSecurityPolicy, newNonce, withNonce } from "@libs/csp";
import { type NextRequest, NextResponse } from "next/server";

export function proxy(request: NextRequest): NextResponse {
  const nonce = newNonce();
  const csp = contentSecurityPolicy(nonce);
  const res = NextResponse.next({ request: { headers: withNonce(request.headers, nonce, csp) } });
  res.headers.set("content-security-policy", csp);
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
