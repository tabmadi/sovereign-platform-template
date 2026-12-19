// The settings of desk, from the environment. `apps/desk/README.md` lists them.

const TRAILING_SLASHES = /\/+$/u;

export type Config = {
  forgeUrl: string;
  org: string;
  taskRepo: string;
  origin: string;
  clientId: string;
  clientSecret: string;
  sessionKey: string;
  statusOrder: string[];
  /** The design data of `fixtures.ts` instead of the forge. Only `next dev` reads it, per ADR-0701. */
  fixtures: boolean;
};

const REQUIRED = [
  "FORGE_URL",
  "DESK_ORIGIN",
  "DESK_OAUTH_CLIENT_ID",
  "DESK_OAUTH_CLIENT_SECRET",
  "DESK_SESSION_KEY",
  "DESK_TASK_REPO",
] as const;

export function readConfig(env: Record<string, string | undefined> = process.env): Config {
  const fixtures = env["DESK_FIXTURES"] === "1" && env["NODE_ENV"] !== "production";
  const missing = fixtures ? [] : REQUIRED.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`desk is missing ${missing.join(", ")}`);
  }
  const origin = (env["DESK_ORIGIN"] ?? "http://localhost:3002").replace(TRAILING_SLASHES, "");
  return {
    forgeUrl: (env["FORGE_URL"] ?? "https://forge.example.com").replace(TRAILING_SLASHES, ""),
    org: nonEmpty(env["FORGE_ORG"]) ?? "platform",
    taskRepo: nonEmpty(env["DESK_TASK_REPO"]) ?? "app",
    origin,
    clientId: env["DESK_OAUTH_CLIENT_ID"] ?? "",
    clientSecret: env["DESK_OAUTH_CLIENT_SECRET"] ?? "",
    sessionKey: env["DESK_SESSION_KEY"] ?? "",
    statusOrder: (env["DESK_STATUS_ORDER"] ?? "triage,todo,doing,review,blocked")
      .split(",")
      .map((value) => value.trim())
      .filter((value) => value !== ""),
    fixtures,
  };
}

export function oauthConfig(cfg: Config) {
  return {
    forgeUrl: cfg.forgeUrl,
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret,
    redirectUri: `${cfg.origin}/auth/callback`,
  };
}

/** An unset or empty variable takes its default. */
function nonEmpty(value: string | undefined): string | undefined {
  return value === "" ? undefined : value;
}
