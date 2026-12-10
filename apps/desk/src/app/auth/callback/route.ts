// The end of a sign-in, per DSK-002 and DSK-003.
import { NextResponse } from "next/server";
import { oauthConfig } from "@/lib/config";
import { exchangeCode } from "@/lib/oauth";
import { seal, unseal } from "@/lib/seal";
import { config, sessionKey } from "@/lib/server";
import {
  completeSignIn,
  cookieOptions,
  FLOW_COOKIE,
  type Flow,
  SESSION_COOKIE,
} from "@/lib/session";
import { text } from "@/lib/text";

export const dynamic = "force-dynamic";

function cookieValue(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      return rest.join("=");
    }
  }
  return undefined;
}

export async function GET(request: Request): Promise<NextResponse> {
  const cfg = config();
  const key = await sessionKey();
  const flow = await unseal<Flow>(key, cookieValue(request, FLOW_COOKIE));
  let result: Awaited<ReturnType<typeof completeSignIn>>;
  try {
    result = await completeSignIn(flow, new URL(request.url).searchParams, (code, verifier) =>
      exchangeCode(fetch, oauthConfig(cfg), { code, verifier }, Date.now()),
    );
  } catch {
    result = { ok: false, reason: "exchange" };
  }
  if (!result.ok) {
    const res = new NextResponse(`${text.signInRefused}\n`, {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
    res.cookies.delete(FLOW_COOKIE);
    return res;
  }
  const res = NextResponse.redirect(new URL(result.returnTo, cfg.origin));
  res.cookies.set(SESSION_COOKIE, await seal(key, result.session), {
    ...cookieOptions,
    maxAge: 30 * 86_400,
  });
  res.cookies.delete(FLOW_COOKIE);
  return res;
}
