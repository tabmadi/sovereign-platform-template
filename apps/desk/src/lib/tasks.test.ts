import { describe, expect, it } from "vitest";
import { GET as health } from "../app/api/healthz/route";
import { loadTaskDetail } from "./detail";
import { fixtureForge } from "./fixtures";
import { ForgeError } from "./forge";
import { attempt } from "./result";
import { newTaskInput } from "./task-form";
import type { Label } from "./types";

const labels: Label[] = [
  { id: 1, name: "status/todo", color: "fff" },
  { id: 2, name: "team/sales", color: "fff" },
  { id: 3, name: "client/acme", color: "fff" },
];

function form(values: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) {
    f.set(k, v);
  }
  return f;
}

describe("tasks", () => {
  it("DSK-060 a new task has the title, the description, and the chosen labels", () => {
    expect(
      newTaskInput(
        form({ title: " Call Acme ", body: "Renewal", status: "1", team: "2", client: "" }),
        labels,
      ),
    ).toEqual({
      ok: true,
      value: { title: "Call Acme", body: "Renewal", labels: [1, 2] },
    });
    expect(newTaskInput(form({ title: "x", team: "1" }), labels)).toEqual({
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
    await f.addComment("api", 1, "First look");
    await f.addTime("api", 1, 600);
    const d = await loadTaskDetail(f, "api", 1);
    expect(d.task.key).toBe("api#1");
    expect(d.body).toContain("description");
    expect(d.comments.map((c) => c.body)).toContain("First look");
    expect(d.times.some((t) => t.time === 600)).toBe(true);
    expect(d.seconds).toBe(d.times.reduce((s, t) => s + t.time, 0));
    expect(d.forgeUrl).toBe("https://forge.example.com/platform/api/issues/1");
  });

  it("DSK-050 the running timer of the person shows on the task", async () => {
    const f = fixtureForge();
    await f.startStopwatch("web", 1);
    expect((await loadTaskDetail(f, "web", 1)).running).toBe(true);
    await f.stopStopwatch("web", 1);
    expect((await loadTaskDetail(f, "web", 1)).running).toBe(false);
  });

  it("DSK-064 a failed write keeps the input and gives the reason", async () => {
    const result = await attempt(form({ duration: "1h", repo: "api" }), () =>
      Promise.reject(new ForgeError(403, "403: forbidden")),
    );
    expect(result).toEqual({
      ok: false,
      error: "The forge refused this. You may not have the rights for it.",
      values: { duration: "1h", repo: "api" },
    });
    expect(await attempt(form({}), () => Promise.resolve())).toEqual({ ok: true });
  });

  it("DSK-070 the health route answers 200 with no session", () => {
    expect(health().status).toBe(200);
  });
});
