import { describe, expect, it } from "vitest";
import { GET as health } from "../app/api/healthz/route";
import { loadTaskDetail } from "./detail";
import { fixtureForge } from "./fixtures";
import { ForgeError } from "./forge";
import { history } from "./history";
import { fixIssueLinks } from "./markdown";
import { milestoneIdFor, planFromForm, taskRefs } from "./plan";
import { attempt } from "./result";
import { newTaskInput } from "./task-form";
import type { Label } from "./types";

const labels: Label[] = [
  { id: 1, name: "status/todo", color: "fff" },
  { id: 2, name: "kind/feature", color: "fff" },
  { id: 3, name: "kind/bug", color: "fff" },
];

function form(values: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) {
    f.set(k, v);
  }
  return f;
}

describe("tasks", () => {
  it("DSK-088 a new task has the title, the description, and the chosen labels", () => {
    expect(
      newTaskInput(
        form({ title: " Call Acme ", body: "Renewal", status: "1", kind: "2", team: "3" }),
        labels,
      ),
    ).toEqual({
      ok: true,
      value: { title: "Call Acme", body: "Renewal", labels: [1, 2] },
    });
    expect(newTaskInput(form({ title: "x", kind: "1" }), labels)).toEqual({
      ok: false,
      reason: "Choose labels from the list.",
    });
  });

  it("DSK-061 a new task with an empty title is refused", () => {
    expect(newTaskInput(form({ title: "   ", body: "keep me" }), labels)).toEqual({
      ok: false,
      reason: "Write a title.",
    });
  });

  it("DSK-062 a task shows its description, comments, time entries, and forge link", async () => {
    const f = fixtureForge();
    await f.addComment("app", 1, "First look");
    await f.addTime("app", 1, 600);
    const d = await loadTaskDetail(f, "app", 1);
    expect(d.task.key).toBe("app#1");
    expect(d.bodyHtml).toContain("<strong>");
    expect(d.comments.map((c) => c.body)).toContain("First look");
    expect(d.times.some((t) => t.time === 600)).toBe(true);
    expect(d.seconds).toBe(d.times.reduce((s, t) => s + t.time, 0));
    expect(d.forgeUrl).toBe("https://forge.example.com/platform/app/issues/1");
  });

  it("DSK-050 the running timer of the person shows on the task", async () => {
    const f = fixtureForge();
    await f.startStopwatch("site", 1);
    expect((await loadTaskDetail(f, "site", 1)).running).toBe(true);
    await f.stopStopwatch("site", 1);
    expect((await loadTaskDetail(f, "site", 1)).running).toBe(false);
  });

  it("DSK-064 a failed write keeps the input and gives the reason", async () => {
    const result = await attempt(form({ duration: "1h", repo: "app" }), async () => {
      await Promise.reject(new ForgeError(403, "403: forbidden"));
    });
    expect(result).toEqual({
      ok: false,
      error: "The forge refused this. You may not have the rights for it.",
      values: { duration: "1h", repo: "app" },
    });
    expect(
      await attempt(form({}), async () => {
        await Promise.resolve();
      }),
    ).toEqual({ ok: true });
  });

  it("DSK-070 the health route answers 200 with no session", () => {
    expect(health().status).toBe(200);
  });

  it("DSK-065 a person sets the assignees and the milestone of a task", async () => {
    expect(planFromForm(["sara", "dev", "sara"], "0")).toEqual({
      ok: true,
      plan: { assignees: ["sara", "dev"], milestone: 0 },
    });
    expect(planFromForm(["bad name"], "0").ok).toBe(false);
    expect(planFromForm([], "-1").ok).toBe(false);
    const f = fixtureForge();
    const before = await loadTaskDetail(f, "site", 2);
    expect(before.people).toEqual(["dev", "omid", "sara"]);
    const target = before.milestones.find((m) => m.title.startsWith("Release"));
    if (!target) {
      throw new Error("no release milestone");
    }
    await f.setPlan("site", 2, { assignees: ["omid"], milestone: target.id });
    const after = await loadTaskDetail(f, "site", 2);
    expect([after.task.assignees, after.task.milestone]).toEqual([["omid"], target.title]);
    await f.setPlan("site", 2, { milestone: 0 });
    expect((await loadTaskDetail(f, "site", 2)).task.milestone).toBe("");
  });

  it("DSK-066 a bulk move finds the sprint of each repository by its title", () => {
    expect(taskRefs(["api#3", "web#12", "api#3", "bad", "x/y#1", "api#0"])).toEqual([
      { repo: "api", number: 3 },
      { repo: "web", number: 12 },
    ]);
    const ms = [
      {
        id: 7,
        title: "Sprint 2026-W46",
        state: "open" as const,
        open_issues: 0,
        closed_issues: 0,
        due_on: null,
      },
    ];
    expect(milestoneIdFor("Sprint 2026-W46", ms)).toBe(7);
    expect(milestoneIdFor("Sprint 2026-W48", ms)).toBeNull();
    expect(milestoneIdFor("-", ms)).toBe(0);
  });

  it("DSK-067 descriptions and comments are the forge's rendered Markdown, with issue links in their repository", async () => {
    expect(
      fixIssueLinks(
        '<a href="https://forge.test/issues/2" class="ref-issue">#2</a>',
        "https://forge.test/",
        "acme",
        "app",
      ),
    ).toBe('<a href="https://forge.test/acme/app/issues/2" class="ref-issue">#2</a>');
    const f = fixtureForge();
    await f.addComment("app", 2, "Looks **fine** <b>x</b>");
    const d = await loadTaskDetail(f, "app", 2);
    expect(d.comments.at(-1)?.html).toBe("<p>Looks <strong>fine</strong> &lt;b&gt;x&lt;/b&gt;</p>");
  });

  it("DSK-068 the history shows label, assignee, milestone, state, comment, and reference events as lines", () => {
    const user = { id: 1, login: "rez" };
    const t = (n: number) => `2026-12-10T10:0${n}:00Z`;
    const lines = history([
      {
        id: 1,
        type: "label",
        user,
        created_at: t(1),
        body: "",
        label: { id: 1, name: "status/todo", color: "" },
      },
      {
        id: 2,
        type: "label",
        user,
        created_at: t(1),
        body: "1",
        label: { id: 2, name: "status/review", color: "" },
      },
      {
        id: 3,
        type: "label",
        user,
        created_at: t(2),
        body: "1",
        label: { id: 3, name: "kind/bug", color: "" },
      },
      {
        id: 4,
        type: "assignees",
        user,
        created_at: t(3),
        assignee: { id: 2, login: "sey" },
        removed_assignee: false,
      },
      {
        id: 5,
        type: "milestone",
        user,
        created_at: t(4),
        milestone: {
          id: 9,
          title: "Sprint 2026-W50",
          state: "open",
          open_issues: 0,
          closed_issues: 0,
          due_on: null,
        },
      },
      { id: 6, type: "close", user, created_at: t(5) },
      { id: 7, type: "comment", user, created_at: t(6), body: "ok" },
      { id: 8, type: "change_title", user, created_at: t(7) },
      { id: 9, type: "commit_ref", user, created_at: t(8), ref_commit_sha: "abcdef123456" },
    ]);
    expect(lines.map((l) => `${l.who} ${l.text}`)).toEqual([
      "rez referenced it in commit abcdef1",
      "rez commented",
      "rez closed it",
      "rez added it to Sprint 2026-W50",
      "rez assigned sey",
      "rez added kind/bug",
      "rez moved it to review",
    ]);
  });
});
