// The forge API calls that desk may make, per DSK-010, DSK-011, and DSK-015. A Forgejo OAuth2 token carries every right of its
// person, so this list is the only limit on what a desk token reaches. Each entry has a test.

/** `fields`, when set, are the only top-level keys that the JSON body may hold. */
type Rule = { method: string; path: RegExp; fields?: readonly string[] };

/** The fields of an issue that desk edits, per DSK-015. Labels have their own call. */
export const ISSUE_FIELDS = ["state", "assignees", "milestone"] as const;

const SEGMENT = "[A-Za-z0-9_.-]+";
const NUMBER = "[0-9]+";

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function rules(org: string, taskRepo: string): Rule[] {
  const o = escapeRegex(org);
  const repo = `/api/v1/repos/${o}/${SEGMENT}`;
  const issue = `${repo}/issues/${NUMBER}`;
  const exact = (method: string, pattern: string, fields?: readonly string[]): Rule => ({
    method,
    path: new RegExp(`^${pattern}$`, "u"),
    fields,
  });
  return [
    exact("GET", "/api/v1/user"),
    exact("GET", "/api/v1/user/stopwatches"),
    exact("GET", "/api/v1/user/times"),
    exact("GET", "/api/v1/repos/issues/search"),
    exact("GET", `/api/v1/orgs/${o}/labels`),
    exact("GET", `/api/v1/orgs/${o}/repos`),
    exact("GET", `/api/v1/orgs/${o}/teams`),
    exact("GET", `/api/v1/teams/${NUMBER}/members`),
    exact("POST", "/api/v1/markdown"),
    exact("GET", `${repo}/assignees`),
    exact("GET", `${repo}/milestones`),
    exact("GET", `${repo}/times`),
    exact("POST", `/api/v1/repos/${o}/${escapeRegex(taskRepo)}/issues`),
    exact("GET", issue),
    exact("PATCH", issue, ISSUE_FIELDS),
    exact("PUT", `${issue}/labels`),
    exact("GET", `${issue}/comments`),
    exact("GET", `${issue}/timeline`),
    exact("POST", `${issue}/comments`),
    exact("GET", `${issue}/times`),
    exact("POST", `${issue}/times`),
    exact("POST", `${issue}/stopwatch/start`),
    exact("POST", `${issue}/stopwatch/stop`),
  ];
}

function bodyFits(rule: Rule, body: unknown): boolean {
  if (!rule.fields) {
    return true;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return false;
  }
  const keys = Object.keys(body);
  return keys.length > 0 && keys.every((key) => rule.fields?.includes(key));
}

/** Whether desk may send this call. The query is not part of the check. A rule with fields also checks the body. */
export function isAllowed(
  scope: { org: string; taskRepo: string },
  method: string,
  path: string,
  body?: unknown,
): boolean {
  const bare = path.split("?")[0] ?? "";
  if (bare.split("/").some((part, i) => (i > 0 && part === "") || part === "." || part === "..")) {
    return false;
  }
  return rules(scope.org, scope.taskRepo).some(
    (rule) => rule.method === method && rule.path.test(bare) && bodyFits(rule, body),
  );
}

export class DisallowedCallError extends Error {
  constructor(method: string, path: string) {
    super(`desk does not call ${method} ${path}`);
    this.name = "DisallowedCallError";
  }
}
