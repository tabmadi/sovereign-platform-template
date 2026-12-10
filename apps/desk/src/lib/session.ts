// The session and the sign-in flow, per DSK-001 to DSK-008. Every function here is pure, so the proxy, the routes, and
// the tests share one logic.

export const SESSION_COOKIE = "desk_session";
export const FLOW_COOKIE = "desk_flow";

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
  if (!value?.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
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

/**
 * The end of a sign-in, per DSK-002 and DSK-003. The state of the callback must match the flow that started it.
 */
export async function completeSignIn(
  flow: Flow | null,
  params: URLSearchParams,
  exchange: (code: string, verifier: string) => Promise<Session>,
): Promise<{ ok: true; session: Session; returnTo: string } | { ok: false; reason: string }> {
  const code = params.get("code");
  const state = params.get("state");
  if (!(flow && state) || state !== flow.state) {
    return { ok: false, reason: "state" };
  }
  if (!code) {
    return { ok: false, reason: params.get("error") ?? "code" };
  }
  const session = await exchange(code, flow.verifier);
  return { ok: true, session, returnTo: safeReturnTo(flow.returnTo) };
}
