// The answer to a sign-out, per DSK-008: the session cookie is deleted, and the person sees the signed-out page.
import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "./session";

export function signOutResponse(origin: string): NextResponse {
  const res = NextResponse.redirect(new URL("/auth/signed-out", origin), 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
