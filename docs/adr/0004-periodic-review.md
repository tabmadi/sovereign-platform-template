# ADR-0004: Periodic review

- **Status:** Accepted
- **Decides:** The repo reviews itself in seven fixed stages, from a guide in the repo, and each stage removes before it adds.

## Context

Each change to the repo is reviewed alone. No change review asks whether the whole still holds. Components are added and removed, folders move, and tools release new versions. So the repo collects parts that no single change shows:

- leftovers of a removed component
- rules whose reason is gone
- two things that do one job
- checks that no [quality gate](https://glossary.istqb.org/en_US/term/quality-gate) runs
- hand work that a tool or a config can replace

The goal of the repo is that every project meets one bar, which a machine holds. A rule that a person holds drifts. A part with no reason costs every reader.

## Decision drivers

1. **In the repo.** The review lives in the repo, so every copy of the repo keeps it.
2. **Neutral to tools.** A person or any coding agent can run it from plain text.
3. **Subtractive.** The review removes parts before it improves the parts that stay.
4. **Shrinking.** Each run moves what it can into a check, so the next run has less to do.

## Considered options

| Option | 1 In the repo | 2 Neutral to tools | 3 Subtractive | 4 Shrinking | Verdict |
| --- | --- | --- | --- | --- | --- |
| A review only when someone remembers | No *(reasoned)* | Yes | No order | No *(reasoned)* | Rejected on drivers 1 and 4 |
| A prompt or skill of one coding agent, outside the repo | No *(reasoned)* | No *(reasoned)* | Yes | Yes | Rejected on drivers 1 and 2 |
| A scheduled workflow that opens a review issue | Yes | Yes | Yes | Yes | Rejected. It adds a workflow to keep, and the cadence is a choice of the team *(reasoned)* |
| **A guide in `docs/guide/` with fixed stages, and a suggested cadence** | **Yes** | **Yes** | **Yes, by the order of the stages** *(reasoned)* | **Yes, by its last rule** | **Chosen** |

## Decision

[`docs/guide/periodic-review.md`](../guide/periodic-review.md) holds the procedure. It has seven stages, and each stage answers one question:

| Stage | Question |
| --- | --- |
| 0 Inventory | What exists |
| 1 Leftovers and overlap | Is each part used, and could fewer parts do the same job |
| 2 Ghost rules and gaps | Does each rule rest on a true reason, and what is missing |
| 3 Layout | Does each kind of thing have one place, as the ADRs draw it |
| 4 Stack and tools | Can a tool or a config replace a tool or hand work |
| 5 Enforcement | Does a gate hold each rule, and can a developer merge around it |
| 6 Code and docs | Is the code correct, and is every word needed |

The order is the method. A stage that removes runs before a stage that polishes, so no effort goes to a part that a later stage deletes.

The guide suggests a review each quarter, and after a component is removed. The team decides the cadence.

## Consequences

- A full review of a platform takes several sessions. Each stage is one session.
- Findings stay out of git until they are fixed, so a review leaves no committed backlog.

## Rules

- A review runs the stages of `docs/guide/periodic-review.md` in their order.
- A stage records findings and fixes nothing. The fixes land after the last stage, in one pass of several commits, and the removals land first.
- Findings are written in a `*.local.md` file and are never committed.
- A part stays only when it has a reason that still holds. A Remove finding names where its reason was searched for.
- Doubt removes code, config, and a tool. A removal of rule text or doc text needs the decision of a person.
- Each rule with no check gets one outcome: a check, a principle in the ADR body, or deletion.
- A finding that a machine can detect becomes a check before the review closes.
