// The cookie header of the request being served, for a server call to Kratos or the API, per ADR-0304.
import "server-only";

import { cookies } from "next/headers";
import { cookieHeader } from "./cookie-header";

/** Never the raw `cookie` header: `cookie-header.ts` gives the reason. Empty when the request has no cookie. */
export async function requestCookie(): Promise<string> {
  return cookieHeader((await cookies()).getAll());
}
