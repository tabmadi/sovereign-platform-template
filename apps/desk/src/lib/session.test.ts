import { describe, expect, it } from "vitest";
import { authorizeUrl, exchangeCode, refreshTokens } from "./oauth";
import { importKey, pkceChallenge, randomToken, seal, toBase64Url, unseal } from "./seal";
import {
  completeSignIn,
  ensureFresh,
  errorDetail,
  type Flow,
  isOpenPath,
  RefreshRefusedError,
  type Session,
  safeReturnTo,
} from "./session";
import { signOutResponse } from "./sign-out";

const EXPIRED = /Expires=Thu, 01 Jan 1970|Max-Age=0/u;
const cfg = {
  forgeUrl: "https://forge.test",
  clientId: "id",
  clientSecret: "secret",
  redirectUri: "https://desk.test/auth/callback",
};
const key = async () => await importKey(toBase64Url(crypto.getRandomValues(new Uint8Array(32))));
const session: Session = {
  login: "ana",
  accessToken: "access-token-plaintext",
  refreshToken: "r1",
  expiresAt: 10_000_000,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("sign-in", () => {
  it("DSK-001 the forge sign-in carries a state value and an S256 PKCE challenge", async () => {
    const verifier = randomToken(48);
    const url = new URL(authorizeUrl(cfg, "st4te", await pkceChallenge(verifier)));
    expect(url.origin + url.pathname).toBe("https://forge.test/login/oauth/authorize");
    expect(url.searchParams.get("state")).toBe("st4te");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(await pkceChallenge(verifier));
    expect(url.searchParams.get("redirect_uri")).toBe(cfg.redirectUri);
    expect(isOpenPath("/auth/callback")).toBe(true);
    expect(isOpenPath("/board")).toBe(false);
  });

  it("DSK-002 a callback with the right state exchanges the code and returns to the asked page", async () => {
    const flow: Flow = { state: "s", verifier: "v", returnTo: "/board?team=sales" };
    const calls: string[] = [];
    let tokenBody: Record<string, string> = {};
    const fetchFn = (async (input: URL | RequestInfo, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      calls.push(url);
      if (url.endsWith("/login/oauth/access_token")) {
        tokenBody = typeof init?.body === "string" ? JSON.parse(init.body) : {};
        return await Promise.resolve(
          jsonResponse({ access_token: "at", refresh_token: "rt", expires_in: 3600 }),
        );
      }
      return await Promise.resolve(jsonResponse({ login: "ana" }));
    }) as typeof fetch;
    const result = await completeSignIn(
      flow,
      new URLSearchParams({ code: "c0de", state: "s" }),
      async (code, verifier) => await exchangeCode(fetchFn, cfg, { code, verifier }, 1000),
    );
    expect(result).toEqual({
      ok: true,
      session: { login: "ana", accessToken: "at", refreshToken: "rt", expiresAt: 1000 + 3_600_000 },
      returnTo: "/board?team=sales",
    });
    expect(calls).toEqual([
      "https://forge.test/login/oauth/access_token",
      "https://forge.test/api/v1/user",
    ]);
    expect(tokenBody).toMatchObject({
      grant_type: "authorization_code",
      code: "c0de",
      code_verifier: "v",
    });
  });

  it("DSK-003 a callback with another state or no flow starts no session", async () => {
    const exchange = async (): Promise<Session> =>
      await Promise.reject(new Error("must not be called"));
    const params = new URLSearchParams({ code: "c", state: "other" });
    expect(
      await completeSignIn({ state: "s", verifier: "v", returnTo: "/" }, params, exchange),
    ).toMatchObject({ ok: false, reason: "state" });
    expect(await completeSignIn(null, params, exchange)).toMatchObject({
      ok: false,
      reason: "state",
    });
  });

  it("DSK-009 a failed sign-in names its step, and its detail holds no code", async () => {
    const flow: Flow = { state: "s", verifier: "v", returnTo: "/" };
    const denied = await completeSignIn(
      flow,
      new URLSearchParams({ state: "s", error: "access_denied" }),
      async () => await Promise.reject(new Error("must not be called")),
    );
    expect(denied).toEqual({ ok: false, reason: "consent", detail: "access_denied" });
    const network = new Error("fetch failed", {
      cause: Object.assign(new Error("connect ETIMEDOUT 10.0.0.1:443"), { code: "ETIMEDOUT" }),
    });
    const failed = await completeSignIn(
      flow,
      new URLSearchParams({ code: "secret-c0de", state: "s" }),
      async () => await Promise.reject(network),
    );
    expect(failed).toEqual({
      ok: false,
      reason: "exchange",
      detail: "fetch failed: connect ETIMEDOUT 10.0.0.1:443 (ETIMEDOUT)",
    });
    expect(JSON.stringify(failed)).not.toContain("secret-c0de");
    expect(errorDetail("plain")).toBe("plain");
  });

  it("DSK-004 a return address outside desk becomes the home page", () => {
    expect(safeReturnTo("/table?q=x")).toBe("/table?q=x");
    expect(safeReturnTo("//evil.test/x")).toBe("/");
    expect(safeReturnTo("https://evil.test")).toBe("/");
    expect(safeReturnTo("/\\evil.test")).toBe("/");
    expect(safeReturnTo(null)).toBe("/");
  });
});

describe("session", () => {
  it("DSK-005 a sealed session reads back, and a changed or foreign cookie reads as no session", async () => {
    const k = await key();
    const sealed = await seal(k, session);
    expect(sealed).not.toContain("access-token-plaintext");
    expect(await unseal<Session>(k, sealed)).toEqual(session);
    const at = 20;
    const changed = `${sealed.slice(0, at)}${sealed[at] === "A" ? "B" : "A"}${sealed.slice(at + 1)}`;
    expect(await unseal(k, changed)).toBeNull();
    expect(await unseal(await key(), sealed)).toBeNull();
    expect(await unseal(k, undefined)).toBeNull();
  });

  it("DSK-006 a token that ends within a minute is renewed first, and a later one is kept", async () => {
    const seen: string[] = [];
    const refresh = async (token: string) => {
      seen.push(token);
      return await Promise.resolve({ accessToken: "a2", refreshToken: "r2", expiresAt: 99 });
    };
    expect(await ensureFresh(session, session.expiresAt - 120_000, refresh)).toEqual({
      session,
      renewed: false,
    });
    expect(seen).toEqual([]);
    expect(await ensureFresh(session, session.expiresAt - 30_000, refresh)).toEqual({
      session: { ...session, accessToken: "a2", refreshToken: "r2", expiresAt: 99 },
      renewed: true,
    });
    expect(seen).toEqual(["r1"]);
    const fetchFn = (async () =>
      jsonResponse({ access_token: "a3", refresh_token: "r3", expires_in: 60 })) as typeof fetch;
    expect(await refreshTokens(fetchFn, cfg, "r1", 0)).toEqual({
      accessToken: "a3",
      refreshToken: "r3",
      expiresAt: 60_000,
    });
  });

  it("DSK-007 a refused refresh ends the session, and a forge outage is not a refusal", async () => {
    const refused = (async () => jsonResponse({ error: "invalid_grant" }, 400)) as typeof fetch;
    await expect(refreshTokens(refused, cfg, "r1", 0)).rejects.toBeInstanceOf(RefreshRefusedError);
    const result = await ensureFresh(
      session,
      session.expiresAt,
      async () => await refreshTokens(refused, cfg, "r1", 0),
    );
    expect(result).toEqual({ session: null, renewed: true });
    const down = (async () => jsonResponse({}, 502)) as typeof fetch;
    await expect(
      ensureFresh(session, session.expiresAt, async () => await refreshTokens(down, cfg, "r1", 0)),
    ).rejects.not.toBeInstanceOf(RefreshRefusedError);
  });
});

describe("sign-out", () => {
  it("DSK-008 a sign-out deletes the session cookie", () => {
    const res = signOutResponse("https://desk.test");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://desk.test/auth/signed-out");
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("__Host-desk_session=;");
    expect(cookie).toMatch(EXPIRED);
  });
});
