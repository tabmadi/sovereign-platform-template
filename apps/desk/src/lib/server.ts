// The forge of the current request. The proxy has already renewed the session, so a page only reads it.
import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { type Config, readConfig } from "./config";
import { fixtureForge } from "./fixtures";
import { type Forge, ForgeClient } from "./forge";
import { importKey, unseal } from "./seal";
import { SESSION_COOKIE, type Session } from "./session";

let cached: { config: Config; key: Promise<CryptoKey> | null } | null = null;

export function config(): Config {
  if (!cached) {
    const cfg = readConfig();
    cached = { config: cfg, key: cfg.fixtures ? null : importKey(cfg.sessionKey) };
  }
  return cached.config;
}

export async function sessionKey(): Promise<CryptoKey> {
  config();
  if (!cached?.key) {
    throw new Error("desk runs on design data and has no session key");
  }
  return await cached.key;
}

export async function currentSession(): Promise<Session | null> {
  const cfg = config();
  if (cfg.fixtures) {
    return { login: "dev", accessToken: "", refreshToken: "", expiresAt: Number.MAX_SAFE_INTEGER };
  }
  const jar = await cookies();
  return await unseal<Session>(await sessionKey(), jar.get(SESSION_COOKIE)?.value);
}

/** The forge as the signed-in person. With no session, the person goes to sign in. */
export async function forge(returnTo = "/"): Promise<Forge> {
  const cfg = config();
  if (cfg.fixtures) {
    return fixtureForge();
  }
  const session = await currentSession();
  if (!session) {
    redirect(`/auth/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  }
  return new ForgeClient({
    forgeUrl: cfg.forgeUrl,
    org: cfg.org,
    taskRepo: cfg.taskRepo,
    token: session.accessToken,
  });
}
