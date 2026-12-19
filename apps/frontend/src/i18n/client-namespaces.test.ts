// Each route group sends the namespaces that its client components read, per ADR-0400.
// The walk follows every import from the group's route files. A file under `use client`, or imported from one, is client code.
// biome-ignore lint/correctness/noNodejsModules: a test that reads the source tree. It runs in Node and never in a browser.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
// biome-ignore lint/correctness/noNodejsModules: a test that reads the source tree. It runs in Node and never in a browser.
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CLIENT_NAMESPACES } from "./client-namespaces";

const SRC = resolve(import.meta.dirname, "..");
const APP = join(SRC, "app/[locale]");
const IMPORT =
  /(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gsu;
const NAMESPACE = /useTranslations\(\s*["`]([A-Za-z]+)/gu;
const CLIENT = /^\s*(?:\/\/[^\n]*\n\s*)*["']use client["']/u;
const SOURCE = /\.tsx?$/u;
const PARENS = /[()]/gu;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return files(path);
    }
    return SOURCE.test(name) && !name.includes(".test.") ? [path] : [];
  });
}

function target(spec: string, from: string): string | undefined {
  let base: string;
  if (spec.startsWith("@/")) {
    base = join(SRC, spec.slice(2));
  } else if (spec.startsWith(".")) {
    base = resolve(dirname(from), spec);
  } else {
    return undefined;
  }
  return [`${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")].find((p) =>
    existsSync(p),
  );
}

type Visit = { path: string; client: boolean };

// The namespaces that one file reads, when it is client code, and the files that it imports.
function visit({ path, client: inherited }: Visit): {
  namespaces: string[];
  next: Visit[];
} {
  const source = readFileSync(path, "utf8");
  const client = inherited || CLIENT.test(source);
  const namespaces = client ? [...source.matchAll(NAMESPACE)].map((match) => match[1] ?? "") : [];
  const next = [...source.matchAll(IMPORT)]
    .map((match) => target(match[1] ?? match[2] ?? "", path))
    .filter((found): found is string => found !== undefined)
    .map((found) => ({ path: found, client }));
  return { namespaces, next };
}

function clientNamespaces(starts: string[]): Set<string> {
  const found = new Set<string>();
  const seen = new Set<string>();
  const stack: Visit[] = starts.map((path) => ({ path, client: false }));
  for (let item = stack.pop(); item; item = stack.pop()) {
    const key = `${item.path}:${item.client}`;
    if (!seen.has(key)) {
      seen.add(key);
      const { namespaces, next } = visit(item);
      for (const name of namespaces) {
        found.add(name);
      }
      stack.push(...next);
    }
  }
  return found;
}

const groups = readdirSync(APP).filter((name) => statSync(join(APP, name)).isDirectory());
const rootFiles = readdirSync(APP)
  .filter((name) => SOURCE.test(name))
  .map((name) => join(APP, name));

describe("client namespaces", () => {
  it.each(groups)("%s sends what its client code reads", (group) => {
    const name = group.replace(PARENS, "");
    const sent: readonly string[] =
      Object.entries(CLIENT_NAMESPACES).find(([key]) => key === name)?.[1] ??
      CLIENT_NAMESPACES.root;
    const missing = [...clientNamespaces(files(join(APP, group)))].filter(
      (ns) => !sent.includes(ns),
    );
    expect(missing).toEqual([]);
  });

  // A list that no layout sends is not a list. The group then gets the root list, and its copy shows the message key.
  it.each(Object.keys(CLIENT_NAMESPACES).filter((key) => key !== "root"))(
    "the %s layout sends its list",
    (key) => {
      const layout = join(APP, `(${key})`, "layout.tsx");
      expect(
        existsSync(layout) && readFileSync(layout, "utf8").includes(`CLIENT_NAMESPACES.${key}`),
      ).toBe(true);
    },
  );

  it("the root layout sends what its client code reads", () => {
    const missing = [...clientNamespaces(rootFiles)].filter(
      (ns) => !(CLIENT_NAMESPACES.root as readonly string[]).includes(ns),
    );
    expect(missing).toEqual([]);
  });
});
