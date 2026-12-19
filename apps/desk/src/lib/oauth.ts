// The OAuth2 client of desk against the forge, per DSK-001, DSK-002, and DSK-006. Forgejo has no scopes, so desk asks
// for none, and the allow-list limits what the token reaches.

import { readJson } from "./json";
import { RefreshRefusedError, type Session, type Tokens } from "./session";

export type OAuthConfig = {
  forgeUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

type Fetch = typeof fetch;

export function authorizeUrl(cfg: OAuthConfig, state: string, challenge: string): string {
  const url = new URL("/login/oauth/authorize", cfg.forgeUrl);
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("redirect_uri", cfg.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number };

async function token(
  fetchFn: Fetch,
  cfg: OAuthConfig,
  body: Record<string, string>,
): Promise<Response> {
  return await fetchFn(new URL("/login/oauth/access_token", cfg.forgeUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ client_id: cfg.clientId, client_secret: cfg.clientSecret, ...body }),
    cache: "no-store",
  });
}

function toTokens(data: TokenResponse, now: number): Tokens {
  if (!(data.access_token && data.refresh_token)) {
    throw new Error("the forge returned no token");
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: now + (data.expires_in ?? 3600) * 1000,
  };
}

/** The code of a callback and the PKCE verifier of its sign-in. */
export type Grant = { code: string; verifier: string };

export async function exchangeCode(
  fetchFn: Fetch,
  cfg: OAuthConfig,
  grant: Grant,
  now: number,
): Promise<Session> {
  const res = await token(fetchFn, cfg, {
    grant_type: "authorization_code",
    code: grant.code,
    code_verifier: grant.verifier,
    redirect_uri: cfg.redirectUri,
  });
  if (!res.ok) {
    throw new Error(`the forge refused the code: ${res.status}`);
  }
  const tokens = toTokens(await readJson<TokenResponse>(res), now);
  const me = await fetchFn(new URL("/api/v1/user", cfg.forgeUrl), {
    headers: { Authorization: `Bearer ${tokens.accessToken}`, Accept: "application/json" },
    cache: "no-store",
  });
  if (!me.ok) {
    throw new Error(`the forge did not return the person: ${me.status}`);
  }
  const user = await readJson<{ login: string }>(me);
  return { login: user.login, ...tokens };
}

export async function refreshTokens(
  fetchFn: Fetch,
  cfg: OAuthConfig,
  refreshToken: string,
  now: number,
): Promise<Tokens> {
  const res = await token(fetchFn, cfg, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  if (res.status === 400 || res.status === 401) {
    throw new RefreshRefusedError();
  }
  if (!res.ok) {
    throw new Error(`the forge did not renew the token: ${res.status}`);
  }
  return toTokens(await readJson<TokenResponse>(res), now);
}
