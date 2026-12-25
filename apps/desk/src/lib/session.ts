// The session and the sign-in flow, per DSK-001 to DSK-009. Every function here is pure, so the proxy, the routes, and
// the tests share one logic.

// `__Host-` binds each cookie to the desk host with `Secure` and no domain, per OWASP ASVS 5.0 V3.3.3.
export const SESSION_COOKIE = "__Host-desk_session";
export const FLOW_COOKIE = "__Host-desk_flow";

export type Session = {
  login: string;
  accessToken: string;
  refreshToken: string;
  /** Milliseconds since the epoch. */
  expiresAt: number;
};

/** One sign-in in progress: the state value, the PKCE verifier, and the page to return to. */
export type Flow = { state: string; verifier: string; returnTo: string };

export type Tokens = { accessToken: string; refreshToken: string; expiresAt: number };

export const cookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

/** The paths that need no session. */
const OPEN_PATHS = [/^\/auth\//u, /^\/api\/healthz$/u];

export function isOpenPath(pathname: string): boolean {
  return OPEN_PATHS.some((re) => re.test(pathname));
}

/** A return address inside desk, or the home page, per DSK-004. */
export function safeReturnTo(value: string | null | undefined): string {
  if (
    value === undefined ||
    value === null ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return "/";
  }
  return value;
}

export function needsRefresh(session: Session, now: number): boolean {
  return session.expiresAt - now < 60_000;
}

export class RefreshRefusedError extends Error {
  constructor() {
    super("the forge refused the refresh token");
    this.name = "RefreshRefusedError";
  }
}

/**
 * The session to use now, per DSK-006 and DSK-007. A session near its end is renewed. A refused renewal ends it, and the
 * caller then sends the person to sign in. Any other failure is thrown, because the forge may only be down.
 */
export async function ensureFresh(
  session: Session,
  now: number,
  refresh: (refreshToken: string) => Promise<Tokens>,
): Promise<{ session: Session | null; renewed: boolean }> {
  if (!needsRefresh(session, now)) {
    return { session, renewed: false };
  }
  try {
    const tokens = await refresh(session.refreshToken);
    return { session: { ...session, ...tokens }, renewed: true };
  } catch (error) {
    if (error instanceof RefreshRefusedError) {
      return { session: null, renewed: true };
    }
    throw error;
  }
}

/** The step at which a sign-in failed, per DSK-009. */
export type SignInFailure = "state" | "consent" | "exchange";

/** A failed sign-in: the step, and a detail for the log that holds no token or code. */
export type SignInRefusal = { ok: false; reason: SignInFailure; detail: string };

/** The message of an error and of its causes, such as the network error behind `fetch failed`. */
export function errorDetail(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  while (current instanceof Error && parts.length < 4) {
    const code = "code" in current ? current.code : undefined;
    parts.push(typeof code === "string" ? `${current.message} (${code})` : current.message);
    current = current.cause;
  }
  return parts.length > 0 ? parts.join(": ") : String(error);
}

/**
 * The end of a sign-in, per DSK-002, DSK-003, and DSK-009. The state of the callback must match the flow that started
 * it.
 */
export async function completeSignIn(
  flow: Flow | null,
  params: URLSearchParams,
  exchange: (code: string, verifier: string) => Promise<Session>,
): Promise<{ ok: true; session: Session; returnTo: string } | SignInRefusal> {
  const code = params.get("code");
  const state = params.get("state");
  if (!flow) {
    return { ok: false, reason: "state", detail: "no sign-in in progress in this browser" };
  }
  if (!state || state !== flow.state) {
    return { ok: false, reason: "state", detail: "the state value does not match" };
  }
  if (!code) {
    return {
      ok: false,
      reason: "consent",
      detail: params.get("error") ?? "the forge returned no code",
    };
  }
  try {
    const session = await exchange(code, flow.verifier);
    return { ok: true, session, returnTo: safeReturnTo(flow.returnTo) };
  } catch (error) {
    return { ok: false, reason: "exchange", detail: errorDetail(error) };
  }
}
