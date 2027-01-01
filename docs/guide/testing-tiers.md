# Testing tiers

This page is how to use [ADR-0601](../adr/0601-testing-strategy.md) when you change code. It tells you:

- which test covers the integration point that you touch
- the four choices that every suite makes
- how to push a test down after a higher-level test finds a defect

## Which test for which integration point

A unit test of one side does not reach an integration point. Pick the cheapest test that runs both sides.

| You change | Integration point | The test that covers it |
| --- | --- | --- |
| logic inside one package | none | a unit test, through `just test` |
| a query or a migration | service and database | a database test, through `just test-integration` |
| a path that [ADR-0111](../adr/0111-monorepo.md) lists as an integration point | a chart, the edge, the browser and identity, or the API behind the edge | the owner test in that table. Your pull request runs `e2e-smoke` |
| a values file or a chart template | workload, container filesystem, and trust store | `just lint-pod-storage`, and the render checks of `just lint-platform` |
| a cross-service flow | system integration | the full `e2e` suite, which runs nightly and before a release |

## The four choices of a suite

Each suite in ADR-0601 answers four questions. Write the answers down when you add a suite.

| Choice | The question | Example for `e2e-smoke` |
| --- | --- | --- |
| Test selection | which tests run for this change | the `@smoke` tag, and the integration-point paths of ADR-0111 |
| Cache state | what the run may reuse | the Nix store and the registry mirror. The cluster starts empty |
| Pipeline stage | when it runs, and whether it gates | on a pull request, before the merge. It gates |
| Test environment | where the system under test runs | the full tier of [ADR-0600](../adr/0600-local-development-loop.md), on one kind node |

## Push a test down

A higher-level test that finds a defect is slow to run and slow to read. So the fix also adds the cheapest lower-level test that fails on the defect:

1. Find the integration point of the defect. ADR-0601 lists worked examples, each with its lower-level test.
2. Pick the lowest layer that runs both sides of that point: a render check, a unit test of the framework's production behaviour, or a database test.
3. Make the new test fail on the broken code, then pass on the fix.
4. Keep the higher-level test. It still covers the journey.
5. Add a row to the worked examples of ADR-0601 when the defect is a new kind.
