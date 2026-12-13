// The forge as desk sees it, per DSK-010 to DSK-014. `ForgeClient` calls the Forgejo API as the signed-in person.
// The pages depend on the `Forge` interface, so the design data of `fixtures.ts` can stand in during `next dev`.

import { DisallowedCallError, isAllowed } from "./allowlist";
import { fixIssueLinks } from "./markdown";
import type {
  Comment,
  Issue,
  Label,
  Milestone,
  Page,
  Repo,
  Stopwatch,
  Team,
  TimelineEvent,
  TrackedTime,
  User,
} from "./types";

/** A change to the plan of an issue, per DSK-015. A milestone of 0 removes the milestone. */
export type Plan = { assignees?: string[]; milestone?: number };

export type IssueQuery = {
  state: "open" | "closed" | "all";
  assigned?: boolean;
  labels?: string[];
  /** RFC 3339. Issues updated at or after this time. */
  since?: string;
};

export type Forge = {
  readonly org: string;
  readonly taskRepo: string;
  readonly webUrl: string;
  me(): Promise<User>;
  searchIssues(query: IssueQuery): Promise<Page<Issue>>;
  orgLabels(): Promise<Label[]>;
  /** The forge teams of each person, by login, from the teams whose members the person may list, per DSK-087. */
  teams(): Promise<Record<string, string[]>>;
  repos(): Promise<Repo[]>;
  milestones(repo: string): Promise<Milestone[]>;
  repoTimes(repo: string, since: string, before: string): Promise<TrackedTime[]>;
  myTimes(since: string, before: string): Promise<TrackedTime[]>;
  issue(repo: string, number: number): Promise<Issue>;
  comments(repo: string, number: number): Promise<Comment[]>;
  timeline(repo: string, number: number): Promise<TimelineEvent[]>;
  assignees(repo: string): Promise<User[]>;
  /** The HTML of Markdown, rendered and sanitized by the forge, with references read in a repository. */
  markdown(text: string, repo: string): Promise<string>;
  setPlan(repo: string, number: number, plan: Plan): Promise<void>;
  issueTimes(repo: string, number: number): Promise<TrackedTime[]>;
  createIssue(input: { title: string; body: string; labels: number[] }): Promise<Issue>;
  setLabels(repo: string, number: number, labels: number[]): Promise<void>;
  setState(repo: string, number: number, state: "open" | "closed"): Promise<void>;
  addComment(repo: string, number: number, body: string): Promise<Comment>;
  /**
   * The entry has no date, per DSK-085. Workaround for forgejo 17.0.2 in infra/helm/platform/forgejo/values.yaml: it
   * echoes `created` but stores the insert time, forgejo/forgejo#13437. Retest: post a past `created` and read it back.
   */
  addTime(repo: string, number: number, seconds: number): Promise<void>;
  startStopwatch(repo: string, number: number): Promise<void>;
  stopStopwatch(repo: string, number: number): Promise<void>;
  stopwatches(): Promise<Stopwatch[]>;
};

/** The forge answered with an error. */
export class ForgeError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ForgeError";
    this.status = status;
  }
}

/** The forge did not answer, per DSK-014. */
export class ForgeUnavailableError extends Error {
  constructor(cause: unknown) {
    super("the forge does not answer", { cause });
    this.name = "ForgeUnavailableError";
  }
}

const PAGE_SIZE = 50;
/** The most pages that one list reads. 20 pages of 50 is 1000 items. */
const MAX_PAGES = 20;

type Query = Record<string, string | number | boolean | undefined>;

const TRAILING_SLASHES = /\/+$/u;

export type ForgeClientOptions = {
  forgeUrl: string;
  org: string;
  taskRepo: string;
  /** The access token of the signed-in person. */
  token: string;
  fetchFn?: typeof fetch;
};

export class ForgeClient implements Forge {
  readonly webUrl: string;
  readonly org: string;
  readonly taskRepo: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: ForgeClientOptions) {
    this.webUrl = options.forgeUrl.replace(TRAILING_SLASHES, "");
    this.org = options.org;
    this.taskRepo = options.taskRepo;
    this.token = options.token;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private async call(
    method: string,
    path: string,
    query?: Query,
    body?: unknown,
  ): Promise<Response> {
    if (!isAllowed(this, method, path, body)) {
      throw new DisallowedCallError(method, path);
    }
    const url = new URL(path, `${this.webUrl}/`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
      });
    } catch (error) {
      throw new ForgeUnavailableError(error);
    }
    if (!res.ok) {
      let message = `${res.status}`;
      try {
        const data = (await res.json()) as { message?: string };
        message = data.message ? `${res.status}: ${data.message}` : message;
      } catch {
        // The forge sent no JSON body, so the status is the message.
      }
      if (res.status >= 500) {
        throw new ForgeUnavailableError(new ForgeError(res.status, message));
      }
      throw new ForgeError(res.status, message);
    }
    return res;
  }

  private async json<T>(method: string, path: string, query?: Query, body?: unknown): Promise<T> {
    const res = await this.call(method, path, query, body);
    return (await res.json()) as T;
  }

  /** Every page of a list, up to the limit, per DSK-013. */
  async list<T>(path: string, query: Query = {}, maxPages = MAX_PAGES): Promise<Page<T>> {
    const items: T[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const res = await this.call("GET", path, { ...query, page, limit: PAGE_SIZE });
      const batch = (await res.json()) as T[];
      items.push(...batch);
      const total = Number(res.headers.get("x-total-count") ?? Number.NaN);
      const done = Number.isFinite(total) ? items.length >= total : batch.length < PAGE_SIZE;
      if (done || batch.length === 0) {
        return { items, cut: false };
      }
    }
    return { items, cut: true };
  }

  private repo(repo: string): string {
    return `/api/v1/repos/${encodeURIComponent(this.org)}/${encodeURIComponent(repo)}`;
  }

  me(): Promise<User> {
    return this.json("GET", "/api/v1/user");
  }

  searchIssues(query: IssueQuery): Promise<Page<Issue>> {
    return this.list<Issue>("/api/v1/repos/issues/search", {
      owner: this.org,
      type: "issues",
      state: query.state,
      assigned: query.assigned || undefined,
      labels: query.labels?.join(","),
      since: query.since,
    });
  }

  async orgLabels(): Promise<Label[]> {
    return (await this.list<Label>(`/api/v1/orgs/${encodeURIComponent(this.org)}/labels`)).items;
  }

  async teams(): Promise<Record<string, string[]>> {
    const teams = (await this.list<Team>(`/api/v1/orgs/${encodeURIComponent(this.org)}/teams`))
      .items;
    const byPerson: Record<string, string[]> = {};
    const lists = await Promise.all(
      teams.map(async (team) => {
        try {
          return {
            team,
            members: (await this.list<User>(`/api/v1/teams/${team.id}/members`)).items,
          };
        } catch (error) {
          // Forgejo lists the members of a team only to its members and to the owners of the organization.
          if (error instanceof ForgeError && (error.status === 403 || error.status === 404)) {
            return { team, members: [] };
          }
          throw error;
        }
      }),
    );
    for (const { team, members } of lists) {
      for (const member of members) {
        byPerson[member.login] = [...(byPerson[member.login] ?? []), team.name];
      }
    }
    return byPerson;
  }

  async repos(): Promise<Repo[]> {
    return (await this.list<Repo>(`/api/v1/orgs/${encodeURIComponent(this.org)}/repos`)).items;
  }

  async milestones(repo: string): Promise<Milestone[]> {
    return (await this.list<Milestone>(`${this.repo(repo)}/milestones`, { state: "all" })).items;
  }

  async repoTimes(repo: string, since: string, before: string): Promise<TrackedTime[]> {
    return (await this.list<TrackedTime>(`${this.repo(repo)}/times`, { since, before })).items;
  }

  async myTimes(since: string, before: string): Promise<TrackedTime[]> {
    return (await this.list<TrackedTime>("/api/v1/user/times", { since, before })).items;
  }

  issue(repo: string, number: number): Promise<Issue> {
    return this.json("GET", `${this.repo(repo)}/issues/${number}`);
  }

  async comments(repo: string, number: number): Promise<Comment[]> {
    return (await this.list<Comment>(`${this.repo(repo)}/issues/${number}/comments`)).items;
  }

  async timeline(repo: string, number: number): Promise<TimelineEvent[]> {
    return (await this.list<TimelineEvent>(`${this.repo(repo)}/issues/${number}/timeline`)).items;
  }

  async assignees(repo: string): Promise<User[]> {
    return (await this.list<User>(`${this.repo(repo)}/assignees`)).items;
  }

  async markdown(text: string, repo: string): Promise<string> {
    const res = await this.call("POST", "/api/v1/markdown", undefined, {
      Text: text,
      Mode: "comment",
      Context: `${this.org}/${repo}`,
    });
    return fixIssueLinks(await res.text(), this.webUrl, this.org, repo);
  }

  async setPlan(repo: string, number: number, plan: Plan): Promise<void> {
    const body: Plan = {};
    if (plan.assignees !== undefined) {
      body.assignees = plan.assignees;
    }
    if (plan.milestone !== undefined) {
      body.milestone = plan.milestone;
    }
    await this.call("PATCH", `${this.repo(repo)}/issues/${number}`, undefined, body);
  }

  async issueTimes(repo: string, number: number): Promise<TrackedTime[]> {
    return (await this.list<TrackedTime>(`${this.repo(repo)}/issues/${number}/times`)).items;
  }

  createIssue(input: { title: string; body: string; labels: number[] }): Promise<Issue> {
    return this.json("POST", `${this.repo(this.taskRepo)}/issues`, undefined, input);
  }

  async setLabels(repo: string, number: number, labels: number[]): Promise<void> {
    await this.call("PUT", `${this.repo(repo)}/issues/${number}/labels`, undefined, { labels });
  }

  async setState(repo: string, number: number, state: "open" | "closed"): Promise<void> {
    await this.call("PATCH", `${this.repo(repo)}/issues/${number}`, undefined, { state });
  }

  addComment(repo: string, number: number, body: string): Promise<Comment> {
    return this.json("POST", `${this.repo(repo)}/issues/${number}/comments`, undefined, { body });
  }

  async addTime(repo: string, number: number, seconds: number): Promise<void> {
    await this.call("POST", `${this.repo(repo)}/issues/${number}/times`, undefined, {
      time: seconds,
    });
  }

  async startStopwatch(repo: string, number: number): Promise<void> {
    await this.call("POST", `${this.repo(repo)}/issues/${number}/stopwatch/start`);
  }

  async stopStopwatch(repo: string, number: number): Promise<void> {
    await this.call("POST", `${this.repo(repo)}/issues/${number}/stopwatch/stop`);
  }

  async stopwatches(): Promise<Stopwatch[]> {
    return (await this.list<Stopwatch>("/api/v1/user/stopwatches")).items;
  }
}
