// The forge API calls that desk may make, per DSK-010 and DSK-011. A Forgejo OAuth2 token carries every right of its
// person, so this list is the only limit on what a desk token reaches. Each entry has a test.

type Rule = { method: string; path: RegExp };

const SEGMENT = "[A-Za-z0-9_.-]+";
const NUMBER = "[0-9]+";

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function rules(org: string, workRepo: string): Rule[] {
  const o = escapeRegex(org);
  const repo = `/api/v1/repos/${o}/${SEGMENT}`;
  const issue = `${repo}/issues/${NUMBER}`;
  const exact = (method: string, pattern: string): Rule => ({
    method,
    path: new RegExp(`^${pattern}$`, "u"),
  });
  return [
    exact("GET", "/api/v1/user"),
    exact("GET", "/api/v1/user/stopwatches"),
    exact("GET", "/api/v1/user/times"),
    exact("GET", "/api/v1/repos/issues/search"),
    exact("GET", `/api/v1/orgs/${o}/labels`),
    exact("GET", `/api/v1/orgs/${o}/repos`),
    exact("GET", `${repo}/milestones`),
    exact("GET", `${repo}/times`),
    exact("POST", `/api/v1/repos/${o}/${escapeRegex(workRepo)}/issues`),
    exact("GET", issue),
    exact("PATCH", issue),
    exact("PUT", `${issue}/labels`),
    exact("GET", `${issue}/comments`),
    exact("POST", `${issue}/comments`),
    exact("GET", `${issue}/times`),
    exact("POST", `${issue}/times`),
    exact("POST", `${issue}/stopwatch/start`),
    exact("POST", `${issue}/stopwatch/stop`),
  ];
}

/** Whether desk may send this call. The query is not part of the check. */
export function isAllowed(org: string, workRepo: string, method: string, path: string): boolean {
  const bare = path.split("?")[0] ?? "";
  if (bare.split("/").some((part, i) => (i > 0 && part === "") || part === "." || part === "..")) {
    return false;
  }
  return rules(org, workRepo).some((rule) => rule.method === method && rule.path.test(bare));
}

export class DisallowedCallError extends Error {
  constructor(method: string, path: string) {
    super(`desk does not call ${method} ${path}`);
    this.name = "DisallowedCallError";
  }
}
