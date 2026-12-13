import { describe, expect, it } from "vitest";
import { DisallowedCallError, isAllowed } from "./allowlist";
import { ForgeClient, ForgeError, ForgeUnavailableError } from "./forge";
import { load } from "./result";

type Call = { method: string; url: URL; auth: string | null; body: unknown };

function fakeFetch(respond: (call: Call) => Response): { fetchFn: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn = ((input: URL | RequestInfo, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const call: Call = {
      method: init?.method ?? "GET",
      url: new URL(String(input)),
      auth: headers.get("Authorization"),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    return Promise.resolve(respond(call));
  }) as typeof fetch;
  return { fetchFn, calls };
}

const ok = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", ...headers },
  });

const client = (fetchFn: typeof fetch) =>
  new ForgeClient({
    forgeUrl: "https://forge.test/",
    org: "acme",
    taskRepo: "app",
    token: "tok",
    fetchFn,
  });

const ACME = { org: "acme", taskRepo: "app" };

const ALLOWED: [string, string][] = [
  ["GET", "/api/v1/user"],
  ["GET", "/api/v1/user/stopwatches"],
  ["GET", "/api/v1/user/times"],
  ["GET", "/api/v1/repos/issues/search"],
  ["GET", "/api/v1/orgs/acme/labels"],
  ["GET", "/api/v1/orgs/acme/repos"],
  ["POST", "/api/v1/markdown"],
  ["GET", "/api/v1/repos/acme/api/assignees"],
  ["GET", "/api/v1/repos/acme/api/milestones"],
  ["GET", "/api/v1/repos/acme/api/times"],
  ["POST", "/api/v1/repos/acme/app/issues"],
  ["GET", "/api/v1/orgs/acme/teams"],
  ["GET", "/api/v1/teams/4/members"],
  ["GET", "/api/v1/repos/acme/api/issues/7"],
  ["PATCH", "/api/v1/repos/acme/api/issues/7"],
  ["PUT", "/api/v1/repos/acme/api/issues/7/labels"],
  ["GET", "/api/v1/repos/acme/api/issues/7/comments"],
  ["GET", "/api/v1/repos/acme/api/issues/7/timeline"],
  ["POST", "/api/v1/repos/acme/api/issues/7/comments"],
  ["GET", "/api/v1/repos/acme/api/issues/7/times"],
  ["POST", "/api/v1/repos/acme/api/issues/7/times"],
  ["POST", "/api/v1/repos/acme/api/issues/7/stopwatch/start"],
  ["POST", "/api/v1/repos/acme/api/issues/7/stopwatch/stop"],
];

describe("allow-list", () => {
  it.each(ALLOWED)("DSK-010 allows %s %s", (method, path) => {
    const body = method === "PATCH" ? { state: "closed" } : undefined;
    expect(isAllowed(ACME, method, path, body)).toBe(true);
  });

  it("DSK-015 an issue edit may hold only the state, the assignees, and the milestone", async () => {
    const path = "/api/v1/repos/acme/api/issues/7";
    expect(isAllowed(ACME, "PATCH", path, { assignees: ["a"], milestone: 3 })).toBe(true);
    expect(isAllowed(ACME, "PATCH", path, { title: "x" })).toBe(false);
    expect(isAllowed(ACME, "PATCH", path, { milestone: 3, body: "x" })).toBe(false);
    expect(isAllowed(ACME, "PATCH", path, {})).toBe(false);
    expect(isAllowed(ACME, "PATCH", path)).toBe(false);
    const { fetchFn, calls } = fakeFetch(() => ok({}));
    await client(fetchFn).setPlan("api", 7, { assignees: ["rez"] });
    await client(fetchFn).setPlan("api", 7, { milestone: 0 });
    expect(calls.map((c) => [c.method, c.url.pathname, c.body])).toEqual([
      ["PATCH", path, { assignees: ["rez"] }],
      ["PATCH", path, { milestone: 0 }],
    ]);
  });

  it("DSK-067 Markdown goes to the forge's renderer with the repository as context", async () => {
    const { fetchFn, calls } = fakeFetch(
      () => new Response('<p><a href="https://forge.test/issues/2">#2</a></p>', { status: 200 }),
    );
    const html = await client(fetchFn).markdown("see #2", "api");
    expect([calls[0]?.method, calls[0]?.url.pathname, calls[0]?.body]).toEqual([
      "POST",
      "/api/v1/markdown",
      { Text: "see #2", Mode: "comment", Context: "acme/api" },
    ]);
    expect(html).toBe('<p><a href="https://forge.test/acme/api/issues/2">#2</a></p>');
  });

  it.each([
    ["DELETE", "/api/v1/repos/acme/api/issues/7"],
    ["POST", "/api/v1/repos/acme/api/issues"],
    ["GET", "/api/v1/admin/users"],
    ["POST", "/api/v1/user/repos"],
    ["DELETE", "/api/v1/repos/acme/api/issues/7/times/3"],
    ["GET", "/api/v1/repos/acme/api/contents/secret.txt"],
    ["PATCH", "/api/v1/repos/acme/api"],
  ])("DSK-010 refuses %s %s", (method, path) => {
    expect(isAllowed(ACME, method, path)).toBe(false);
  });

  it("DSK-010 a refused call sends nothing to the forge", async () => {
    const { fetchFn, calls } = fakeFetch(() => ok({}));
    const c = client(fetchFn);
    await expect(c.list("/api/v1/admin/users")).rejects.toBeInstanceOf(DisallowedCallError);
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["GET", "/api/v1/orgs/other/labels"],
    ["GET", "/api/v1/repos/other/api/issues/1"],
    ["GET", "/api/v1/repos/acme/../other/issues/1"],
    ["GET", "/api/v1/repos/acme/./issues/1"],
    ["GET", "/api/v1/repos/acme//issues/1"],
    ["GET", "/api/v1/user/"],
    ["GET", "/api/v1/orgs/acmeX/labels"],
  ])("DSK-011 refuses %s %s", (method, path) => {
    expect(isAllowed(ACME, method, path)).toBe(false);
  });

  it("DSK-011 an organization name with regex characters matches only itself", () => {
    expect(isAllowed({ org: "a.b", taskRepo: "app" }, "GET", "/api/v1/orgs/a.b/labels")).toBe(true);
    expect(isAllowed({ org: "a.b", taskRepo: "app" }, "GET", "/api/v1/orgs/axb/labels")).toBe(
      false,
    );
  });
});

describe("client", () => {
  it("DSK-012 every call carries the person's token and no other credential", async () => {
    const { fetchFn, calls } = fakeFetch(() => ok({ login: "ana" }));
    await client(fetchFn).me();
    expect(calls[0]?.auth).toBe("Bearer tok");
    expect(calls[0]?.url.toString()).toBe("https://forge.test/api/v1/user");
    expect(calls[0]?.url.searchParams.has("token")).toBe(false);
  });

  it("DSK-013 a list reads every page up to the limit and marks a cut list", async () => {
    const all = Array.from({ length: 120 }, (_, i) => ({ id: i }));
    const { fetchFn, calls } = fakeFetch((call) => {
      const page = Number(call.url.searchParams.get("page"));
      const limit = Number(call.url.searchParams.get("limit"));
      return ok(all.slice((page - 1) * limit, page * limit), { "x-total-count": "120" });
    });
    const full = await client(fetchFn).list<{ id: number }>("/api/v1/orgs/acme/repos");
    expect(full.items).toHaveLength(120);
    expect(full.cut).toBe(false);
    expect(calls).toHaveLength(3);
    const cut = await client(fetchFn).list<{ id: number }>("/api/v1/orgs/acme/repos", {}, 2);
    expect(cut.items).toHaveLength(100);
    expect(cut.cut).toBe(true);
  });

  it("DSK-014 a forge that does not answer gives a failure with no data", async () => {
    const down = (() => Promise.reject(new TypeError("fetch failed"))) as typeof fetch;
    await expect(client(down).me()).rejects.toBeInstanceOf(ForgeUnavailableError);
    const result = await load(() => client(down).me());
    expect(result).toEqual({
      ok: false,
      reason: "The forge is unavailable. Try again in a moment.",
    });
    const error = fakeFetch(() => new Response("{}", { status: 503 }));
    expect((await load(() => client(error.fetchFn).me())).ok).toBe(false);
    const refused = fakeFetch(
      () => new Response(JSON.stringify({ message: "nope" }), { status: 422 }),
    );
    await expect(client(refused.fetchFn).me()).rejects.toBeInstanceOf(ForgeError);
  });

  it("DSK-038 closing and reopening sets the state of the issue", async () => {
    const { fetchFn, calls } = fakeFetch(() => ok({}));
    await client(fetchFn).setState("api", 7, "closed");
    await client(fetchFn).setState("api", 7, "open");
    expect(calls.map((c) => [c.method, c.url.pathname, c.body])).toEqual([
      ["PATCH", "/api/v1/repos/acme/api/issues/7", { state: "closed" }],
      ["PATCH", "/api/v1/repos/acme/api/issues/7", { state: "open" }],
    ]);
  });

  it("DSK-050 starting the timer starts the forge stopwatch of the issue", async () => {
    const { fetchFn, calls } = fakeFetch(() => ok({}));
    await client(fetchFn).startStopwatch("api", 7);
    expect([calls[0]?.method, calls[0]?.url.pathname]).toEqual([
      "POST",
      "/api/v1/repos/acme/api/issues/7/stopwatch/start",
    ]);
  });

  it("DSK-051 stopping the timer stops the forge stopwatch of the issue", async () => {
    const { fetchFn, calls } = fakeFetch(() => ok({}));
    await client(fetchFn).stopStopwatch("api", 7);
    expect([calls[0]?.method, calls[0]?.url.pathname]).toEqual([
      "POST",
      "/api/v1/repos/acme/api/issues/7/stopwatch/stop",
    ]);
  });

  it("DSK-052 added time is one tracked time entry of that length", async () => {
    const { fetchFn, calls } = fakeFetch(() => ok({}));
    await client(fetchFn).addTime("api", 7, 5400);
    expect([calls[0]?.method, calls[0]?.url.pathname, calls[0]?.body]).toEqual([
      "POST",
      "/api/v1/repos/acme/api/issues/7/times",
      { time: 5400 },
    ]);
  });

  it("DSK-085 added time is sent with no date, so the forge dates it now", async () => {
    const { fetchFn, calls } = fakeFetch(() => ok({}));
    await client(fetchFn).addTime("api", 7, 3600);
    expect(calls[0]?.body).not.toHaveProperty("created");
  });

  it("DSK-088 a new task is an issue in the task repository with its labels", async () => {
    const { fetchFn, calls } = fakeFetch(() => ok({ number: 4 }));
    await client(fetchFn).createIssue({
      title: "Call Acme",
      body: "About the renewal",
      labels: [3, 9],
    });
    expect([calls[0]?.method, calls[0]?.url.pathname, calls[0]?.body]).toEqual([
      "POST",
      "/api/v1/repos/acme/app/issues",
      { title: "Call Acme", body: "About the renewal", labels: [3, 9] },
    ]);
  });

  it("DSK-088 desk refuses to create an issue in any other repository", () => {
    expect(isAllowed(ACME, "POST", "/api/v1/repos/acme/work/issues")).toBe(false);
    expect(isAllowed(ACME, "POST", "/api/v1/repos/acme/api/issues")).toBe(false);
  });

  it("DSK-087 the teams of each person come from the teams whose members the person may list", async () => {
    const { fetchFn } = fakeFetch(({ url }) => {
      if (url.pathname === "/api/v1/orgs/acme/teams") {
        return ok([
          { id: 1, name: "Engineering" },
          { id: 2, name: "Sales" },
          { id: 3, name: "Product" },
        ]);
      }
      if (url.pathname === "/api/v1/teams/1/members") {
        return ok([
          { id: 1, login: "ana" },
          { id: 2, login: "omid" },
        ]);
      }
      if (url.pathname === "/api/v1/teams/2/members") {
        return ok([{ id: 2, login: "omid" }]);
      }
      return new Response(JSON.stringify({ message: "Must be a team member" }), { status: 403 });
    });
    expect(await client(fetchFn).teams()).toEqual({
      ana: ["Engineering"],
      omid: ["Engineering", "Sales"],
    });
  });

  it("DSK-063 a comment is posted on the issue as the person", async () => {
    const { fetchFn, calls } = fakeFetch(() => ok({ id: 1 }));
    await client(fetchFn).addComment("api", 7, "Done on my side");
    expect([calls[0]?.method, calls[0]?.url.pathname, calls[0]?.body, calls[0]?.auth]).toEqual([
      "POST",
      "/api/v1/repos/acme/api/issues/7/comments",
      { body: "Done on my side" },
      "Bearer tok",
    ]);
  });
});
