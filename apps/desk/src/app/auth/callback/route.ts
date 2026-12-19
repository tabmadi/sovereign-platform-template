// The end of a sign-in, per DSK-002 and DSK-003.
import { NextResponse } from "next/server";
import { oauthConfig } from "@/lib/config";
import { logEvent } from "@/lib/log";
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
  const part = header
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${name}=`));
  return part?.slice(name.length + 1);
}

export async function GET(request: Request): Promise<NextResponse> {
  const cfg = config();
  const key = await sessionKey();
  const flow = await unseal<Flow>(key, cookieValue(request, FLOW_COOKIE));
  const result = await completeSignIn(
    flow,
    new URL(request.url).searchParams,
    async (code, verifier) =>
      await exchangeCode(fetch, oauthConfig(cfg), { code, verifier }, Date.now()),
  );
  if (!result.ok) {
    logEvent("warn", "sign-in refused", { step: result.reason, detail: result.detail });
    const res = new NextResponse(`${text.signInRefused[result.reason]}\n`, {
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
