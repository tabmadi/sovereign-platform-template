// The design data of desk, per ADR-0701. `next dev` with `DESK_FIXTURES=1` serves it with no sign-in and no forge.
// It lives in memory and resets when the server restarts, so it is never a store.

import type { Forge, IssueQuery, Plan } from "./forge";
import { ForgeError } from "./forge";
import { escapeHtml } from "./markdown";
import { weekOf } from "./time";
import type {
  Comment,
  Issue,
  Label,
  Milestone,
  Page,
  Repo,
  Stopwatch,
  TimelineEvent,
  TrackedTime,
  User,
} from "./types";

const DAY = 86_400_000;
const PARAGRAPHS = /\n{2,}/u;
const BOLD = /\*\*(.+?)\*\*/gu;
const ORG = "platform";

function isoWeek(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return { year: d.getUTCFullYear(), week: Math.ceil(((d.getTime() - yearStart) / DAY + 1) / 7) };
}

function sprintTitle(date: Date): string {
  const { year, week } = isoWeek(date);
  return `Sprint ${year}-W${String(week).padStart(2, "0")}`;
}

const LABEL_NAMES: [string, string][] = [
  ["status/triage", "fbca04"],
  ["status/todo", "c5def5"],
  ["status/doing", "1d76db"],
  ["status/review", "5319e7"],
  ["status/blocked", "b60205"],
  ["team/product", "0e8a16"],
  ["team/sales", "d93f0b"],
  ["team/platform", "006b75"],
  ["kind/bug", "d73a4a"],
  ["kind/feature", "a2eeef"],
  ["kind/docs", "0075ca"],
  ["kind/overhead", "bfd4f2"],
  ["priority/high", "e11d21"],
  ["priority/low", "c2e0c6"],
];

type Seed = {
  repo: string;
  title: string;
  labels: string[];
  assignees: string[];
  sprint?: 0 | 1;
  due?: number;
  state?: "closed";
};

const SEEDS: Seed[] = [
  {
    repo: "work",
    title: "Prepare the Acme quarterly review",
    labels: ["status/doing", "team/sales", "kind/feature", "priority/high"],
    assignees: ["dev"],
    sprint: 0,
    due: 2,
  },
  {
    repo: "work",
    title: "Internal: meetings",
    labels: ["kind/overhead", "team/product"],
    assignees: ["dev", "sara"],
  },
  {
    repo: "work",
    title: "Support: Acme",
    labels: ["kind/overhead", "team/sales"],
    assignees: ["omid"],
  },
  {
    repo: "work",
    title: "Price sheet for Globex",
    labels: ["status/triage", "team/sales"],
    assignees: [],
  },
  {
    repo: "work",
    title: "Write the onboarding checklist",
    labels: ["status/todo", "team/product", "kind/docs"],
    assignees: ["sara"],
    sprint: 0,
  },
  {
    repo: "api",
    title: "Orders list times out above 5000 rows",
    labels: ["status/doing", "team/platform", "kind/bug", "priority/high"],
    assignees: ["omid"],
    sprint: 0,
    due: -1,
  },
  {
    repo: "api",
    title: "Add refunds to the payment service",
    labels: ["status/todo", "team/platform", "kind/feature"],
    assignees: ["dev"],
    sprint: 1,
  },
  {
    repo: "api",
    title: "Rate limit the login endpoint",
    labels: ["status/review", "team/platform", "kind/feature", "priority/high"],
    assignees: ["dev"],
    sprint: 0,
  },
  {
    repo: "api",
    title: "Typo in the invoice email",
    labels: ["status/triage", "kind/bug", "priority/low"],
    assignees: [],
  },
  {
    repo: "web",
    title: "Dark mode for the panel",
    labels: ["status/todo", "team/product", "kind/feature", "priority/low"],
    assignees: ["sara"],
    sprint: 1,
  },
  {
    repo: "web",
    title: "Checkout button hidden on small screens",
    labels: ["status/blocked", "team/product", "kind/bug", "priority/high"],
    assignees: ["sara", "dev"],
    sprint: 0,
  },
  {
    repo: "web",
    title: "Show the order history",
    labels: ["status/done", "team/product", "kind/feature"],
    assignees: ["sara"],
    sprint: 0,
    state: "closed",
  },
  { repo: "web", title: "Landing page copy", labels: ["team/product", "kind/docs"], assignees: [] },
];

/** The value of a call as a promise, and a thrown error as a rejection, the way the forge client answers. */
function settle<T>(read: () => T): Promise<T> {
  try {
    return Promise.resolve(read());
  } catch (error) {
    return Promise.reject(error);
  }
}

class FixtureForge implements Forge {
  readonly org = ORG;
  readonly workRepo = "work";
  readonly webUrl = "https://forge.example.com";
  private readonly user: User = { id: 1, login: "dev", full_name: "Dev Person" };
  private readonly labels: Label[];
  private readonly issues: Issue[] = [];
  private readonly milestoneList: Map<string, Milestone[]> = new Map();
  private readonly times: TrackedTime[] = [];
  private readonly comment: Map<string, Comment[]> = new Map();
  private readonly events: Map<string, TimelineEvent[]> = new Map();
  private readonly people: User[] = ["dev", "sara", "omid"].map((login, i) => ({
    id: 10 + i,
    login,
  }));
  private watches: Stopwatch[] = [];
  private nextId = 1000;

  constructor(now: Date) {
    this.labels = LABEL_NAMES.map(([name, color], i) => ({ id: i + 1, name, color }));
    this.labels.push({ id: 99, name: "status/done", color: "0e8a16" });
    const week = weekOf(now).start;
    const sprintTitles = [sprintTitle(week), sprintTitle(new Date(week.getTime() + 14 * DAY))];
    for (const repo of ["work", "api", "web"]) {
      this.milestoneList.set(
        repo,
        sprintTitles.map((title, i) => ({
          id: this.id(),
          title,
          state: "open",
          open_issues: 0,
          closed_issues: 0,
          due_on: new Date(week.getTime() + (13 + i * 14) * DAY).toISOString(),
        })),
      );
    }
    this.milestoneList.get("web")?.push({
      id: this.id(),
      title: "Release 2.0",
      state: "open",
      open_issues: 0,
      closed_issues: 0,
      due_on: new Date(week.getTime() + 40 * DAY).toISOString(),
    });
    const counters = new Map<string, number>();
    SEEDS.forEach((seed, i) => {
      const number = (counters.get(seed.repo) ?? 0) + 1;
      counters.set(seed.repo, number);
      const milestone =
        seed.sprint === undefined
          ? null
          : (this.milestoneList
              .get(seed.repo)
              ?.find((m) => m.title === sprintTitles[seed.sprint ?? 0]) ?? null);
      const created = new Date(now.getTime() - (20 - i) * DAY).toISOString();
      this.issues.push({
        id: this.id(),
        number,
        title: seed.title,
        body: `The description of **${seed.title}**.`,
        html_url: `${this.webUrl}/${ORG}/${seed.repo}/issues/${number}`,
        state: seed.state ?? "open",
        labels: this.labels.filter((l) => seed.labels.includes(l.name)),
        assignees: seed.assignees.map((login, j) => ({ id: 10 + j, login })),
        milestone,
        due_date:
          seed.due === undefined ? null : new Date(now.getTime() + seed.due * DAY).toISOString(),
        created_at: created,
        updated_at: created,
        repository: { name: seed.repo, owner: ORG, full_name: `${ORG}/${seed.repo}` },
      });
    });
    this.countMilestones();
    const people = ["dev", "sara", "omid"];
    this.issues.slice(0, 9).forEach((issue, i) => {
      for (let d = 0; d < 4; d++) {
        this.times.push({
          id: this.id(),
          created: new Date(week.getTime() + d * DAY + (9 + i) * 3_600_000).toISOString(),
          time: (30 + ((i * 7 + d * 13) % 5) * 15) * 60,
          user_name: people[(i + d) % 3] ?? "dev",
          issue_id: issue.id,
          issue,
        });
      }
    });
  }

  private id(): number {
    this.nextId += 1;
    return this.nextId;
  }

  private countMilestones(): void {
    for (const [repo, list] of this.milestoneList) {
      for (const m of list) {
        const inIt = this.issues.filter(
          (i) => i.repository.name === repo && i.milestone?.id === m.id,
        );
        m.open_issues = inIt.filter((i) => i.state === "open").length;
        m.closed_issues = inIt.filter((i) => i.state === "closed").length;
      }
    }
  }

  private find(repo: string, number: number): Issue {
    const issue = this.issues.find((i) => i.repository.name === repo && i.number === number);
    if (!issue) {
      throw new ForgeError(404, "not found");
    }
    return issue;
  }

  private record(
    repo: string,
    number: number,
    event: Omit<TimelineEvent, "id" | "user" | "created_at">,
  ): void {
    const key = `${repo}#${number}`;
    this.events.set(key, [
      ...(this.events.get(key) ?? []),
      { id: this.id(), user: this.user, created_at: new Date().toISOString(), ...event },
    ]);
  }

  me(): Promise<User> {
    return settle(() => this.user);
  }

  timeline(repo: string, number: number): Promise<TimelineEvent[]> {
    return settle(() => {
      this.find(repo, number);
      const comments = (this.comment.get(`${repo}#${number}`) ?? []).map(
        (c): TimelineEvent => ({
          id: c.id,
          type: "comment",
          user: c.user,
          created_at: c.created_at,
          body: c.body,
        }),
      );
      return structuredClone(
        [...(this.events.get(`${repo}#${number}`) ?? []), ...comments].sort((a, b) =>
          a.created_at.localeCompare(b.created_at),
        ),
      );
    });
  }

  assignees(_repo: string): Promise<User[]> {
    return settle(() => structuredClone(this.people));
  }

  markdown(text: string, _repo: string): Promise<string> {
    return settle(() =>
      text
        .split(PARAGRAPHS)
        .map((part) => `<p>${escapeHtml(part).replaceAll(BOLD, "<strong>$1</strong>")}</p>`)
        .join("\n"),
    );
  }

  setPlan(repo: string, number: number, plan: Plan): Promise<void> {
    return settle(() => {
      const issue = this.find(repo, number);
      if (plan.assignees !== undefined) {
        const before = (issue.assignees ?? []).map((u) => u.login);
        const after = plan.assignees.map((login) => {
          const user = this.people.find((p) => p.login === login);
          if (!user) {
            throw new ForgeError(422, `${login} cannot be assigned`);
          }
          return user;
        });
        for (const user of after.filter((u) => !before.includes(u.login))) {
          this.record(repo, number, { type: "assignees", assignee: user, removed_assignee: false });
        }
        for (const login of before.filter((l) => !plan.assignees?.includes(l))) {
          this.record(repo, number, {
            type: "assignees",
            assignee: { id: 0, login },
            removed_assignee: true,
          });
        }
        issue.assignees = after;
      }
      if (plan.milestone !== undefined) {
        const old = issue.milestone;
        const next =
          plan.milestone === 0
            ? null
            : (this.milestoneList.get(repo)?.find((m) => m.id === plan.milestone) ?? null);
        if (plan.milestone !== 0 && !next) {
          throw new ForgeError(422, "no such milestone in this repository");
        }
        issue.milestone = next;
        this.record(repo, number, { type: "milestone", milestone: next, old_milestone: old });
        this.countMilestones();
      }
      issue.updated_at = new Date().toISOString();
    });
  }

  searchIssues(query: IssueQuery): Promise<Page<Issue>> {
    return settle(() => {
      const items = this.issues.filter(
        (i) =>
          (query.state === "all" || i.state === query.state) &&
          (!query.assigned || (i.assignees ?? []).some((a) => a.login === this.user.login)) &&
          (query.labels ?? []).every((name) => i.labels.some((l) => l.name === name)) &&
          (!query.since || i.updated_at >= query.since),
      );
      return { items: structuredClone(items), cut: false };
    });
  }

  orgLabels(): Promise<Label[]> {
    return settle(() => structuredClone(this.labels));
  }

  repos(): Promise<Repo[]> {
    return settle(() =>
      ["api", "web", "work"].map((name, i) => ({
        id: i + 1,
        name,
        full_name: `${ORG}/${name}`,
        has_issues: true,
      })),
    );
  }

  milestones(repo: string): Promise<Milestone[]> {
    return settle(() => structuredClone(this.milestoneList.get(repo) ?? []));
  }

  repoTimes(repo: string, since: string, before: string): Promise<TrackedTime[]> {
    return settle(() =>
      structuredClone(
        this.times.filter(
          (t) => t.issue?.repository.name === repo && t.created >= since && t.created < before,
        ),
      ),
    );
  }

  myTimes(since: string, before: string): Promise<TrackedTime[]> {
    return settle(() =>
      structuredClone(
        this.times.filter(
          (t) => t.user_name === this.user.login && t.created >= since && t.created < before,
        ),
      ),
    );
  }

  issue(repo: string, number: number): Promise<Issue> {
    return settle(() => structuredClone(this.find(repo, number)));
  }

  comments(repo: string, number: number): Promise<Comment[]> {
    return settle(() => structuredClone(this.comment.get(`${repo}#${number}`) ?? []));
  }

  issueTimes(repo: string, number: number): Promise<TrackedTime[]> {
    return settle(() => {
      const issue = this.find(repo, number);
      return structuredClone(this.times.filter((t) => t.issue_id === issue.id));
    });
  }

  createIssue(input: { title: string; body: string; labels: number[] }): Promise<Issue> {
    return settle(() => {
      const number =
        Math.max(
          0,
          ...this.issues.filter((i) => i.repository.name === "work").map((i) => i.number),
        ) + 1;
      const now = new Date().toISOString();
      const issue: Issue = {
        id: this.id(),
        number,
        title: input.title,
        body: input.body,
        html_url: `${this.webUrl}/${ORG}/work/issues/${number}`,
        state: "open",
        labels: this.labels.filter((l) => input.labels.includes(l.id)),
        user: this.user,
        assignees: [],
        milestone: null,
        due_date: null,
        created_at: now,
        updated_at: now,
        repository: { name: "work", owner: ORG, full_name: `${ORG}/work` },
      };
      this.issues.push(issue);
      return structuredClone(issue);
    });
  }

  setLabels(repo: string, number: number, labels: number[]): Promise<void> {
    return settle(() => {
      const issue = this.find(repo, number);
      const next = this.labels.filter((l) => labels.includes(l.id));
      for (const label of issue.labels.filter((l) => !labels.includes(l.id))) {
        this.record(repo, number, { type: "label", label, body: "" });
      }
      for (const label of next.filter((l) => !issue.labels.some((o) => o.id === l.id))) {
        this.record(repo, number, { type: "label", label, body: "1" });
      }
      issue.labels = next;
      issue.updated_at = new Date().toISOString();
    });
  }

  setState(repo: string, number: number, state: "open" | "closed"): Promise<void> {
    return settle(() => {
      const issue = this.find(repo, number);
      if (issue.state !== state) {
        this.record(repo, number, { type: state === "closed" ? "close" : "reopen" });
      }
      issue.state = state;
      issue.updated_at = new Date().toISOString();
      this.countMilestones();
    });
  }

  addComment(repo: string, number: number, body: string): Promise<Comment> {
    return settle(() => {
      this.find(repo, number);
      const key = `${repo}#${number}`;
      const comment: Comment = {
        id: this.id(),
        body,
        user: this.user,
        created_at: new Date().toISOString(),
        html_url: `${this.webUrl}/${ORG}/${repo}/issues/${number}`,
      };
      this.comment.set(key, [...(this.comment.get(key) ?? []), comment]);
      return structuredClone(comment);
    });
  }

  addTime(repo: string, number: number, seconds: number): Promise<void> {
    return settle(() => {
      const issue = this.find(repo, number);
      this.times.push({
        id: this.id(),
        created: new Date().toISOString(),
        time: seconds,
        user_name: this.user.login,
        issue_id: issue.id,
        issue,
      });
    });
  }

  startStopwatch(repo: string, number: number): Promise<void> {
    return settle(() => {
      const issue = this.find(repo, number);
      if (this.watches.some((w) => w.repo_name === repo && w.issue_index === number)) {
        throw new ForgeError(409, "Cannot start a stopwatch again if it already exists");
      }
      this.watches.push({
        created: new Date().toISOString(),
        seconds: 0,
        issue_index: number,
        issue_title: issue.title,
        repo_owner_name: ORG,
        repo_name: repo,
      });
    });
  }

  async stopStopwatch(repo: string, number: number): Promise<void> {
    const watch = this.watches.find((w) => w.repo_name === repo && w.issue_index === number);
    if (!watch) {
      throw new ForgeError(409, "Cannot stop a non-existent stopwatch");
    }
    this.watches = this.watches.filter((w) => w !== watch);
    const seconds = Math.max(
      60,
      Math.round((Date.now() - new Date(watch.created).getTime()) / 1000),
    );
    await this.addTime(repo, number, seconds);
  }

  stopwatches(): Promise<Stopwatch[]> {
    return settle(() =>
      this.watches.map((w) => ({
        ...w,
        seconds: Math.round((Date.now() - new Date(w.created).getTime()) / 1000),
      })),
    );
  }
}

const holder = globalThis as typeof globalThis & { deskFixtures?: FixtureForge };

export function fixtureForge(): Forge {
  holder.deskFixtures ??= new FixtureForge(new Date());
  return holder.deskFixtures;
}
