# Periodic review

This guide reviews the whole repo in seven stages, per [ADR-0004](../adr/0004-periodic-review.md). A person or a coding agent can run it.

## When to run it

Run a review each quarter. Also run one after a component, a service, or a tool is removed. The team decides the cadence.

## Before you start

- Run one stage in one session. A stage needs the findings of the stages before it.
- Write the findings of stage N in `review-stage<N>.local.md` at the repo root. `.gitignore` keeps it out of git.
- Name the commit that you review at the top of each file.
- Fix nothing during a stage. A later stage can delete what an earlier fix polished.

## How to record a finding

Give each finding an ID, the item, the evidence, and one outcome:

| Outcome | Meaning |
| --- | --- |
| Remove | It has no reason that still holds |
| Fix | It is wrong, and the right state is clear |
| Decide | It works, but its reason is thin. A person decides |
| Keep and watch | It stays, and the file names what would change that |

Record the leads that turned out fine in a short `Dropped` list. A later stage then does not check them again.

## Stage 0: inventory

**Question:** what exists.

1. Count the tracked files by folder and by type.
2. List every tool in `flake.nix`, every dependency, and every override.
3. List the recipes, the workflows, and their triggers.
4. List the ADRs, the docs, and their size in lines.
5. Count each escape hatch: `biome-ignore`, `nolint`, `@ts-expect-error`, `shellcheck disable`.
6. Note any early signal under the stage that will judge it.

## Stage 1: leftovers and overlap

**Question:** is each part used, and could fewer parts do the same job.

Check that each part is used:

1. List the paths that git history deleted: `git log --diff-filter=D --name-only`. Search the tree for their names.
2. Compare each dependency with the imports of its workspace.
3. Compare each override with the ranges in `bun.lock`. An override below a range is harmful.
4. Run `go mod tidy -diff`.
5. Find the importers of each package in `libs/`.
6. Find a caller for each tool, recipe, script, and config, in the repo and in tabkit.
7. Search comments for `deleted`, `replaced`, `no longer`, `legacy`, and `TODO`.
8. Check that each path and recipe that a doc names exists.

Check for overlap:

1. Find rules that two ADRs both state.
2. Find specific rules that one general rule covers, such as bans of rejected tools.
3. Find the pairs of ADRs that cite each other most. Ask if one ADR would serve.
4. Find docs that cover one topic.
5. Find tools whose jobs overlap.

## Stage 2: ghost rules and gaps

**Question:** does each rule still rest on a true reason, and what is missing.

1. Read the state of each upstream issue that the repo cites. Check each *(documented)* claim in an ADR against its citation.
2. Test each workaround again, with a render or a lint run.
3. Compare `deferral-register.md` and `operational-surface.md` with what the repo deploys.
4. Walk the rows of `security-standing.md`. Check each row against its evidence, and set its Status. Set the Checked date of each row that you examined.
5. For each pair of hand-written lists of the same facts, ask if one can be generated.
6. Check that each path in each Rules section exists.
7. Run the gap list: vulnerabilities, licences, action pins, security headers, privacy, logs, accessibility, backups, upgrades.

## Stage 3: layout

**Question:** does each kind of thing have one place, as the ADRs draw it.

1. Compare the tree with the layout of [ADR-0111](../adr/0111-monorepo.md).
2. Compare each service and app with its template.
3. Find files that differ only by a name. One file with a parameter replaces them.
4. Check that each kind of doc, config, and test has one place.

## Stage 4: stack and tools

**Question:** does a new tool or config replace a tool or hand work.

1. For each tool, look for a better tool or a new feature that removes hand work.
2. Compare the options in a table, with sources. Propose a switch only where the current choice loses.
3. Test each pin that has a reason again, such as a held major version.
4. Look for hand work that one config replaces.
5. List each kept tool with the change that would reopen it.

## Stage 5: enforcement

**Question:** does a gate hold each rule, and can a developer merge around it.

1. Count the rules in `docs/reference/rules-index.md` by how they are enforced.
2. Give each rule with no check one outcome: a check, a principle in the ADR body, or deletion.
3. Compare the recipes of `just check` with the recipes that the flake checks run.
4. Find checks that cannot fail, and checks that pass when a tool is missing.
5. Compare each config with the strictest setting that its tool offers. Each looser setting needs a reason.
6. Read each escape hatch and its reason.
7. Check the required status checks and the branch protection, as code, for each forge.

## Stage 6: code and docs

**Question:** is the code correct, and is every word needed.

1. List the packages with no test, and check the coverage floors.
2. Check that a test cites each requirement ID.
3. Read a sample line by line: one service, one app, one library.
4. Check each comment in the sample against its code.
5. Read each ADR for four defects, whatever its length:
   - A point made twice, or a rule restated in prose next to it.
   - A procedure or a lookup, such as commands, a checklist, or a table of files. It moves to a guide or a reference.
   - A fact that the tree no longer matches.
   - Chronology that is not evidence for a verdict.

   Length alone is not a defect. Considered options and rules are never cut to make an ADR shorter.

## After the last stage

1. List the findings that need a decision, and get each decision.
2. Fix the rest in one pass.
3. Turn each finding that a machine can detect into a check.
4. Run `just ci`.
5. Delete the findings files.
