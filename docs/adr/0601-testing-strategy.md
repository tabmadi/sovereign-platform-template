# ADR-0601: Testing Strategy

- **Status:** Accepted
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0110](0110-language-and-runtime.md), [ADR-0111](0111-monorepo.md), [ADR-0112](0112-release-and-versioning.md), [ADR-0116](0116-forge-and-pipelines.md), [ADR-0204](0204-resource-management.md), [ADR-0205](0205-environment-parity.md), [ADR-0303](0303-api-contracts-and-lifecycle.md), [ADR-0304](0304-identity-and-authorization.md), [ADR-0307](0307-outbound-email.md), [ADR-0400](0400-frontend.md), [ADR-0500](0500-observability.md), [ADR-0600](0600-local-development-loop.md), [ADR-0701](0701-product-design-and-discovery.md)
- **Decides:** Correctness is tested in layers from unit tests to e2e on the full local platform, and load testing sits beside the layers without gating them.

## Context

Other ADRs fix parts of testing, and none owns the whole:

- [ADR-0111](0111-monorepo.md) fixes the task names and affected-detection.
- [ADR-0400](0400-frontend.md) fixes the frontend unit and component tests.
- [ADR-0205](0205-environment-parity.md) fixes the tier that e2e runs on.

This ADR owns the question that crosses them. It defines the acceptance test for a working platform, where that test lives, what drives it, and when it runs.

An **integration point** is a place where one component calls another over a network, a file, or an API. Michael Nygard names integration points as the first stability antipattern, in [his book on production-ready software](https://pragprog.com/titles/mnee2/release-it-second-edition/). This platform's integration points follow from its architecture:

| Integration point | Components on each side |
| --- | --- |
| the request path | the browser, the edge, the frontend server, Kratos, the API behind the edge, the services, and the database |
| admission | Kyverno, and each workload that it admits or changes |
| name resolution and network policy | CoreDNS, Cilium, and the egress of each workload |
| storage | the volume provisioner, CNPG, and each volume and container filesystem |
| certificates | cert-manager, the edge, and each client that verifies the edge |

A test of one integration point is [integration testing](https://glossary.istqb.org/en_US/term/integration-testing). In ISTQB's terms, a test inside one service is [component integration testing](https://glossary.istqb.org/en_US/term/component-integration-testing), and a test across services is [system integration testing](https://glossary.istqb.org/en_US/term/system-integration-testing). A cheap check of one side against the agreed interface is [contract testing](https://glossary.istqb.org/en_US/term/contract-testing).

Worked examples of defects at integration points, each with the lower-level test that now catches it. The list is open, not a closed taxonomy:

| Integration point | Defect | Lower-level test |
| --- | --- | --- |
| browser, frontend server, Kratos | the framework re-encodes the cookie header that the server forwards | `apps/frontend/src/lib/auth/cookie-header.test.ts` |
| frontend server, edge certificate | the pod lacks the CA that signs the edge's certificate | `just lint-pod-storage` |
| workload, name resolution, network policy | a name resolves to an address that the egress policy blocks | `just lint-edge-alias` |
| admission, workload | a workload exists before the policy that must change it | the policy mutates the Deployment with `mutateExisting`, and review checks it |
| workload, container filesystem | a read-only root meets a framework that writes a cache | `just lint-pod-storage` |
| service, database | a query returns rows in an order that the caller assumes | `TestListProductsKeyset` in `services/catalog/internal/store/` |

A unit test of one side does not reach an integration point. A test that runs both sides does.

Testing answers two separate questions. A suite that mixes them answers neither:

| Question | Verdict | Load |
| --- | --- | --- |
| **Correctness** | works, or broken | about one user |
| **Cost and breaking point** | within budget, regressed, or saturated | past the knee, on purpose |

Three accepted decisions depend on the second answer:

- [ADR-0204](0204-resource-management.md) requires CPU and memory requests for each container. It makes HPA opt-in, based on `a documented sustained-load signal`. Both rules exist because nothing produces the number.
- [ADR-0500](0500-observability.md) defines the tools that observe saturation: the capacity row, and the `ClusterCPURequestsCommitted` and `NodeMemoryPressure` alerts. Nobody knows the shape of an alert that nobody has seen fire.
- [ADR-0000](0000-foundations.md) claims that **fixed platform cost dominates variable application cost**. The claim is quantitative, and load testing measures it.

A measurement on `cluster-up` with one node, during the e2e suite, gave this result: **no business service is among the top consumers of memory or CPU.** The observability stack alone uses more than all services together. At about one user, all of the cost is platform cost. The `load-test` dashboard can reproduce this measurement.

The absolute footprint grows with the fleet and with log volume. The shape does not grow, and the tiers below depend on that.

## Decision drivers

1. **The rendered, authenticated UI is the final guarantee.** A working dashboard behind a real session proves that the edge, auth, services, and data are wired. Browser [acceptance testing](https://glossary.istqb.org/en_US/term/acceptance-testing) gives the verdict. Cheaper checks exist to find the location of a failure faster.
2. **One tool, one way**, per principle 5 of [ADR-0000](0000-foundations.md). One engine drives product journeys, operator dashboards, and visual regression.
3. **The cost is the cluster setup, not the test.** Every full-platform suite shares one expensive prerequisite. So the cadence spreads one cluster setup across every suite that needs it.
4. **No mocks in acceptance.** E2e runs against real services.
5. **Cost for each service.** An automatic full-platform setup on every PR does not scale with a growing fleet.
6. **No new always-on component and no new runtime** for load testing. A generator that runs for minutes each week must not join the Core floor in [`docs/operational-surface.md`](../operational-surface.md).
7. **Results land in the stack that already runs.** A load tool with its own metrics store, dashboards, and query language is a second observability plane.

## Considered options

### Browser, e2e, and visual engine

| Option | 1 Cross-origin | Visual regression | 2 Runtime | Verdict |
| --- | --- | --- | --- | --- |
| **Playwright, in TypeScript** | native, with a driver in a separate process | built in: [`toHaveScreenshot`](https://playwright.dev/docs/test-snapshots) | Node | **Chosen.** Its auto-waiting gives the fewest flaky results on heavy SPA dashboards. It crosses the Kratos redirect and the `*.ops.<host>` subdomains natively, per [ADR-0304](0304-identity-and-authorization.md) *(documented)* |
| WebdriverIO | BiDi | an added service | Node | More flaky results by default, and its added visual service fails where sensitivity is highest. Its decisive strength, native mobile, is not used here. It does not remove the Node runtime either |
| Cypress | works against it: a single browser context | good | Node | The auth-redirect and ops-subdomain topology is its weak point |
| Puppeteer | CDP, Chromium first | **none** | Node | Much of this field builds on this automation library. It has no runner, assertions, retries, or baseline flow. Playwright is that library plus the parts that a suite needs |
| Rod or chromedp, in pure Go | workable | **none**. Pixel diffing, baselines, and a review flow must be written by hand | Go | The only path without Node. It is rejected on the two most needed capabilities. Raw-CDP auto-wait is weaker on heavy dashboards |
| Stagehand, Midscene, Shortest | from the engine below | from the engine below | Node | They build on Playwright or CDP, or put a nondeterministic LLM in the loop and lean towards the cloud. They wrap an engine that must still be chosen |

Sources:

- [Playwright](https://playwright.dev/docs/intro), [Cypress, cross-origin](https://docs.cypress.io/api/commands/origin), [Selenium](https://www.selenium.dev/documentation/).

### Load generator

| Option | 6 Runtime added | Scenario artefact | 7 Metrics path | Verdict |
| --- | --- | --- | --- | --- |
| **k6, from Grafana** | none. A single static Go binary with an embedded JS engine, Sobek | committed JS files | built-in OTLP output | **Chosen.** Thresholds set the exit code, so a run is a [quality gate](https://glossary.istqb.org/en_US/term/quality-gate) with no wrapper *(documented)* |
| Locust | Python: a third toolchain, a pip tree, and an image | committed Python | its own store, which needs an exporter sidecar | Fails drivers 6 and 7 |
| Gatling | JVM, with a Scala or Java DSL | committed DSL | an HTML report, which is a second, offline results plane | The strongest reporting in the field, rejected on drivers 6 and 7 |
| JMeter | JVM | **an XML blob written in a GUI** | its own | A reviewer sees a blob. This works against config-as-code, per principle 1 of [ADR-0000](0000-foundations.md) |
| Vegeta | none, it is Go | a URL list | its own | It sends requests to URLs at a constant rate. The interesting path has several steps and state, and Vegeta models that only through shell scripts around it |
| Write one in Go | none | Go | ours | It rebuilds VU scheduling, ramping executors, percentile aggregation, and threshold evaluation, only to avoid one pinned binary |

Sources:

- [k6, OpenTelemetry output](https://grafana.com/docs/k6/latest/results-output/real-time/opentelemetry/), [Gatling](https://docs.gatling.io/), [Locust](https://docs.locust.io/).

### Where a test gets its dependencies

| Option | Source of Postgres, Temporal, OpenFGA | 4 Fidelity to production | 5 Cost per run | Verdict |
| --- | --- | --- | --- | --- |
| **A PostgreSQL that lives for one run for SQL, and `cluster-up` for anything that crosses services** | for SQL, the production major version. For the rest, the same charts that production runs, per [ADR-0205](0205-environment-parity.md) | **the operators, the CRDs, and the network policy** on `cluster-up` | one database per run, and one cluster shared by the e2e suite | **Chosen.** A test that needs Temporal, OpenFGA, or Kratos crosses services, so the e2e suite holds it. The cluster comes from the deploy manifest, and nobody describes it twice *(reasoned)* |
| testcontainers-go | one container for each dependency, started by the test process | plain images: no CNPG, no operator behaviour, no NetworkPolicy | one container set for each package, removed afterwards | The industry default for Go service tests. Each service then declares its dependencies a second time, in Go. It also cannot exercise the operator-managed behaviour of this platform's data tier: failover, the pooler, the seeded authz model |
| A shared long-lived test database | a persistent environment | high | none per run, but tests interfere with each other permanently | State leaks between runs. A failing test becomes a question about who else was running |
| Mocks at the repository boundary | nothing | none. The SQL never runs | fastest | It tests the code against its own assumptions about Postgres. That layer is what these tests exist to check |

Sources:

- [Testcontainers for Go](https://golang.testcontainers.org/).

**testcontainers is the strongest rejected option**, for one specific reason. This platform's dependencies are operator-managed, so a plain `postgres:19` container is not what production runs. For a platform built on plain images, that verdict reverses.

**A database test checks SQL, not operator behaviour**, so the reason above does not apply to it. It runs against a PostgreSQL of the production major version, which `just test-integration` starts for one run, inside the Nix sandbox of CI. So it runs on every PR, and needs no cluster. A behaviour that needs Temporal, OpenFGA, or Kratos is tested end to end, on `cluster-up`.

### Contract testing

| Option | 1 What it verifies | Where the truth lives | Verdict |
| --- | --- | --- | --- |
| **The generated client, compiled against the spec** | that the consumer and the provider agree, at build time | the OpenAPI spec, per [ADR-0303](0303-api-contracts-and-lifecycle.md) | **Chosen by inheritance.** Every consumer calls through generated code, and CI fails on stale generated code. So a contract break is a compile error, not a test failure *(reasoned)* |
| Pact, or another consumer-driven contract broker | that a consumer's expectations still hold | pacts that consumers write, plus a broker to store them | Consumer-driven contracts solve a problem that this repo does not have: consumers that ship separately from providers. Here they ship in the same commit, per [ADR-0112](0112-release-and-versioning.md). The broker is also a component |
| Microcks as a contract test | that a running provider matches the spec | the spec | [ADR-0600](0600-local-development-loop.md) already compares it as a mock and rejects it on its MongoDB dependency. The same cost applies here |
| schemathesis or another spec fuzzer | that the provider handles the inputs that the spec permits | the spec | An addition, not an alternative. It tests robustness, and the generated client tests agreement |

### Runtime for the Playwright runner

Node.js runs the Playwright runner, per [ADR-0110](0110-language-and-runtime.md). Bun **cannot run a browser test runner reliably**.

Playwright, like every Node browser runner, starts the browser with extra file descriptors, fd 3 and fd 4, as a pipe transport. It also forks workers over Node IPC. These are rarely used corners of `child_process`, and Bun does not match them. The browser launch hangs or crashes with a segfault, and the runner produces no output. The gap covers the whole Node ecosystem. It is not a Playwright bug. It is also not a temporary state to build on, per [ADR-0000](0000-foundations.md).

So the runner never runs on Bun. It has its own workspace and dev shell, so its browsers stay out of the default shell.

## Decision

### Correctness layers

Each layer runs on a tier of [ADR-0600](0600-local-development-loop.md). `none` and the database layer need no cluster. `cluster-up` is the full-platform tier. [`docs/guide/testing-tiers.md`](../guide/testing-tiers.md) maps each integration point to its layer.

| Layer | Tool | Runs on | Role |
| --- | --- | --- | --- |
| Unit and component | `go test`, Vitest | none, or `happy-dom` | logic and component shape in isolation |
| Database | `go test -tags integration`, through `just test-integration` | a PostgreSQL that lives for one run, migrated from `services/<name>/migrations` | the SQL and the transactions of one service against its real schema |
| Preflight readiness | Go or shell | `cluster-up` | failure **triage**: pods ready, ports open, Postgres and Oathkeeper reachable |
| **Browser acceptance** | **Playwright** | `cluster-up` | **the acceptance test**: product journeys and operator dashboards behind a real AAL2 session |
| Visual regression | Playwright `toHaveScreenshot` | `cluster-up`, or a static render | component shape against committed baselines |

Preflight runs before the browser suite. So a red e2e result reads at once as `infra down`, not as `app broken`. Preflight is triage, not a second acceptance test. The browser test gives the final verdict.

**These are layers, not a [test pyramid](https://glossary.istqb.org/en_US/term/test-pyramid).** Counted by number of tests, not by scope, the shape is closer to the [testing honeycomb](https://engineering.atspotify.com/2018/01/testing-of-microservices) of Spotify. [Fowler](https://martinfowler.com/articles/2021-test-shapes.html) compares the shapes. It has a thin base, a thick middle, and a top that carries the verdict. Three properties give it this shape:

- **The mock-heavy integration tier of a pyramid has little left to catch.** Clients and validators are generated from the spec and checked for drift, per [ADR-0303](0303-api-contracts-and-lifecycle.md).
- **The costly failures on this platform sit at integration points.** Examples are a header injected at the edge, an AAL2 session, and an OpenFGA tuple. The browser layer often finds them first, and the rule below then gives each one a lower-level test.
- **The usual objection to a heavy top does not apply here.** `cluster-up` runs the same charts as production, per [ADR-0205](0205-environment-parity.md). So end-to-end tests do not run against a fiction.

[Software Engineering at Google](https://abseil.io/resources/swe-book/html/ch11.html) sizes a test by what it may touch: a small test stays in one process, and a large test may cross machines. It asks every test to be hermetic, so that the test sets up everything that it needs. The browser suite is a large test. `cluster-up` makes it hermetic, because it builds every dependency from the committed charts for the run.

### A higher-level failure gets a lower-level test

This is the first rule of [The Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html) by Ham Vocke. When a higher-level test finds a defect and no lower-level test fails, the fix adds a lower-level test. [Fowler](https://martinfowler.com/bliki/TestPyramid.html) gives the same advice: replicate the bug in a unit test before the fix. The higher-level test stays. A defect at an integration point gets the cheapest of these that reaches it:

| Lower-level test | Catches | Example |
| --- | --- | --- |
| a render check, a form of contract testing | a chart, a policy, or a value that renders wrong | `helm template` and the Kyverno CLI in `test-admission` |
| a unit test of the framework's production behaviour | behaviour that `next dev` does not show | the cookie header that the server forwards, in `cookie-header.test.ts` |
| a database test, a form of component integration testing | the order, locks, or constraints of a query | `just test-integration` |

A fast test that isolates the failure is the better feedback, per a [Google Testing Blog post on end-to-end tests](https://testing.googleblog.com/2015/04/just-say-no-to-more-end-to-end-tests.html). The browser suite finds a defect, and a smaller test keeps it found.

### Four choices for each check

Each check makes four choices, each on its own. The terms are standard, and no source groups these four:

| Choice | Options | Decided by |
| --- | --- | --- |
| test selection | every test, or the tests that a change affects, per [test impact analysis](https://learn.microsoft.com/en-us/azure/devops/pipelines/test/test-impact-analysis) | [ADR-0111](0111-monorepo.md) |
| cache state | a cold start, or warm build caches and a running cluster | the cost of the cluster setup |
| pipeline stage | on the laptop, the commit stage, an acceptance stage, or nightly | the cadence below |
| [test environment](https://glossary.istqb.org/en_US/term/test-environment) | the laptop, a shared runner, or a dedicated machine | [ADR-0116](0116-forge-and-pipelines.md) |

A quality gate that takes the most expensive option of all four runs too rarely to help. A gate that takes the cheapest option of all four catches little. So each suite below makes each choice for its own job.

### Load is a fourth concern, not a fifth layer

Load testing sits beside these layers, not on top of them. A red load run means `slower than the budget`, not `broken`. So **performance tests are not part of `just test`, `ci-affected`, or the e2e suites, and they never gate a merge implicitly**.

### Layout

| Workspace | Contents |
| --- | --- |
| `test/e2e/platform/` | cross-service product journeys, from register through catalog and order to pay, and operator-dashboard journeys behind an AAL2 session |
| `test/e2e/preflight/` | the readiness checks that run before the browser suite |
| `test/e2e/lighthouse/` | the Lighthouse budgets of [ADR-0400](0400-frontend.md) |
| `test/e2e/visual/` | component visual regression against committed baselines |
| `test/perf/lib/` | shared configuration, target resolution, thresholds, response checks |
| `test/perf/scenarios/` | one runnable k6 script for each load shape |
| `test/perf/seed/` | bulk data provisioning, so read paths meet a realistic table |

All e2e and visual tests share one Playwright config in the `test/e2e/` workspace at the repo root.

### Runtime containment

`test/e2e/` is a member of the root Bun workspace, per [ADR-0110](0110-language-and-runtime.md). The `.#e2e` dev shell of `flake.nix` adds Node and the browsers of Playwright. Its browsers come from nixpkgs, so `@playwright/test` and `playwright-core` in `test/e2e/package.json` match the version of `playwright-driver` in nixpkgs. The `e2e*` recipes enter that shell, so the default dev shell carries no browser. The default dev shell holds k6, and the `perf*` recipes run `test/perf/run.sh`.

k6 scenarios are JavaScript on k6's own embedded engine, not on Node. `test/perf/` has no `package.json`, no lockfile, no `node_modules`, and no Node binary.

### Load scenarios

Both committed scenarios drive **through the edge**: Traefik, then Oathkeeper, then the service. They do not drive a port-forwarded pod. The edge is part of the system under test, and [ADR-0304](0304-identity-and-authorization.md) puts a forward-auth hop on every request.

| Scenario | Path | The ceiling it finds |
| --- | --- | --- |
| `browse` | `GET /api/products`, `GET /api/products/{id}` | the edge and the connection pool. Each request is cheap |
| `checkout` | `POST /api/orders`, then a poll until a terminal status | workflow throughput: the edge, orders, the Temporal saga, catalog, and payment |

`PROFILE` selects one of four profiles. The profiles are data, not duplicated files:

| Profile | Shape |
| --- | --- |
| **`smoke`** | 1 VU for seconds. It proves that the script and the target are wired |
| **`load`** | the steady baseline that regressions are measured against |
| **`stress`** | a ramp past the knee until thresholds break |
| **`soak`** | sustained load, for leak detection |

### Load results reach Prometheus through the collector

k6 runs with `--out opentelemetry` and exports to the existing OTel collector. This keeps the invariant of [ADR-0500](0500-observability.md): the only path to Prometheus is an OTLP push. So a load run needs no remote-write receiver and no scrape config.

- Series carry the `k6_*` prefix, set by `K6_OTEL_METRIC_PREFIX`, and the label `service_name="k6"`. So they sit next to `k8s_pod_cpu_usage` on one time axis, and nobody mistakes them for a service's own telemetry.
- k6's `url`, `name`, and `error` system tags are **not** exported. They are unbounded by design: a URL label creates one series for each product id. A hand-written `endpoint` route-template tag replaces them.
- `--no-usage-report` turns off anonymous usage reporting. This matches the no-phone-home position for Temporal and the object store.

The **`load-test` dashboard** compares k6 throughput, latency percentiles, and error rate with pod CPU, memory, and limit use. It sits **outside the L1 to L3 triage funnel** of [ADR-0500](0500-observability.md#operator-uis-and-dashboards). That funnel diagnoses an unplanned incident. A load test is a planned experiment, and the operator knows what they are looking at. The `perf` task output links to the dashboard. Overview does not.

### Where load comes from

The default runner is k6 on the developer or CI machine, aimed at the edge. It adds nothing to the cluster. The generator competes with the node for host CPU. So **local numbers are a regression signal and a saturation-shape signal, never an absolute capacity figure**.

**Deferred:** `k6-operator`, which generates load from several pods inside the cluster. **Trigger:** k6 reports `dropped_iterations` above 0 at the target rate, or absolute capacity figures are needed. **Extension point:** the scenarios stay the same. Only the place where the VUs run changes.

### Cadence

| Suite | Trigger | Contents |
| --- | --- | --- |
| Unit, component, and database | each PR, scoped to affected services, per [ADR-0111](0111-monorepo.md) | `go test`, Vitest, and the database tests of `just test-integration` |
| `e2e-smoke` | each PR that changes an integration-point path, per [ADR-0111](0111-monorepo.md), or that carries the label | a [smoke test](https://en.wikipedia.org/wiki/Smoke_testing_%28software%29): the [happy path](https://en.wikipedia.org/wiki/Happy_path) of one product journey, plus the render of a key dashboard |
| `perf-smoke` | each PR, behind a label, together with `e2e-smoke` | a check that the scenarios still run, about 30s |
| `e2e` | nightly when there was activity, and before a release, per [ADR-0112](0112-release-and-versioning.md) | every journey, every operator dashboard, all visual baselines |
| `perf` with `load` | nightly when there was activity, and before a release | the tracked baseline number |
| `perf-stress` | on demand, before a capacity decision | the knee, which gives the sizing and HPA signal for [ADR-0204](0204-resource-management.md) |

The cadence is a [deployment pipeline](https://martinfowler.com/bliki/DeploymentPipeline.html), in the terms of Humble and Farley. `just ci` is the commit stage. `e2e-smoke` before the merge, and `e2e` after it, are the acceptance stages.

Affected detection scopes the cheap layers that run on each PR. It also selects `e2e-smoke` when a change touches an integration-point path. The full suites are separate CI jobs outside `ci-affected`, because every e2e test crosses service boundaries.

### Fix broken builds immediately

This is the practice of that name in [Continuous Integration](https://martinfowler.com/articles/continuousIntegration.html) by Martin Fowler. A red nightly `e2e` run stops merges to `master`: the `master-green` check of each pull request fails while it is red. Merges start again when a fix or a revert turns the stage green. A revert is the default fix, because it restores the last green state at once. [Software Engineering at Google](https://abseil.io/resources/swe-book/html/ch23.html) gives the same rule: no new work lands on top of a known failure. A red stage that blocks nothing stops being read.

### Clear failure output

[Software Engineering at Google](https://abseil.io/resources/swe-book/html/ch12.html) asks for clear failure messages: an engineer diagnoses the problem from the failure alone. A forge run keeps no cluster after it ends. So a failing full-platform suite prints to the job log, before the cluster goes:

- the events and pod states of the namespaces on the failing path
- the recent logs of every workload on the request path, the frontend server included, unfiltered
- the admission log, when a workload did not start

A diagnostic drops no line by status code or log level. A `401` in a log is evidence. Diagnostic output goes to the job log, never only to the stderr of a step that the job discards.

### Flakiness

A test is flaky when it passes and fails on the same commit, as [Google](https://testing.googleblog.com/2016/05/flaky-tests-at-google-and-how-we.html) defines it. A flaky test is a defect with an owner:

- A retry in CI reports a test that passes on its second run as flaky. The retry never hides it.
- The owner fixes a flaky test within one working day, or quarantines it.
- A quarantined test carries the `@quarantine` tag. The gating runs skip it. The full run then runs it in a step that reports and does not gate. It leaves quarantine after a week of green runs.
- A quarantined test has an open issue. A test without a fix after 30 days is deleted, and a lower-level test covers its integration point.

### Time budgets

Each stage has a time budget. A stage that stays over its budget for a week is a defect. The fix makes it faster, or moves tests to a later stage. The budgets depend on the runners, so they live in `.config/stage-budgets.yaml` and not in this ADR.

Load thresholds live in the scenario files. They are **budgets, not SLOs**. They are looser than the service SLOs of [ADR-0500](0500-observability.md) on purpose. A load run pushes into a range where the SLO is expected to break. A threshold breach fails the run. A nightly breach is a regression to triage, not a rollback trigger.

### Test data

Kratos starts with an empty identity store and no seeded user. Mail goes to the non-production sink, not to a recipient, per [ADR-0307](0307-outbound-email.md). E2e ships a **committed deterministic test-identity bootstrap**: an AAL1 product user and AAL2 operators. It provisions the identities in the same way in CI and locally. This is the disposable-credential pattern that SOPS uses for the local age key, per [ADR-0205](0205-environment-parity.md). The identities live at `test/e2e/fixtures/identities.ts`.

No test depends on state that someone created by hand. The same bootstrap provisions the identity that the `edge` development profile logs in as, per [ADR-0600](0600-local-development-loop.md). So the bootstrap runs every day, not only nightly.

Load runs generate real data. A checkout run creates real orders and Temporal executions in the target environment. `test/perf/` refuses to run against a target unless someone points it there explicitly. Seeded data carries a recognisable prefix, so it can be found and removed.

### Visual baselines

The quality gate diffs committed, accepted snapshots against the baselines in `test/e2e/visual/`. An intended UI change updates the baseline in the same PR. **The committed baselines are the only visual record.** Design happens in the repository, so no external file exists to diff against, per [ADR-0400](0400-frontend.md) and [ADR-0701](0701-product-design-and-discovery.md). A baseline proves that nothing moved by accident. Whether an intended change is an improvement is a human judgement, made on the PR.

**Deferred:** component-isolation tooling, Storybook, and a hosted review UI, Argos. **Trigger:** the built-in baseline diffing stops scaling. **Extension point:** both use the same committed baselines, so their adoption only adds to the setup.

## Consequences

### Positive

- One acceptance test, a rendered and authenticated UI, and one tool drives it.
- Operator dashboards are tested like product pages. A green run proves the edge, auth, services, and data from end to end.
- One cluster setup is shared across every full-platform suite, so the full tier pays for one cluster per run. Where that cluster runs is a capacity question, and [ADR-0116](0116-forge-and-pipelines.md) owns it.
- The requests, limits, and HPA triggers of [ADR-0204](0204-resource-management.md) are no longer judgement calls.
- The capacity alerts and the Overview capacity row become testable before an incident tests them.
- Load adds no always-on component, no new runtime, and no second metrics plane. It adds one pinned binary and text files.

### Negative and Risks

- **A PR that changes no integration-point path and carries no label gets no full-platform signal until the nightly run.** So a cross-service break can reach `master`. The broken-build rule limits how long it stays there. This is the accepted cost of not paying for a full cluster setup on each PR.
- **Operator-dashboard e2e runs only in the nightly suite.** So platform-contract regressions appear within 24h.
- **The acceptance test is also the bottleneck.** The verdict sits at the slowest layer, which has the most flaky results. A broken top layer blocks the signal completely. Preflight finds the cause, but it does not make the layer faster or more stable.
- **Heavy SPA dashboards can give flaky results.** Playwright auto-wait and the preflight gate reduce this.
- **Local load numbers are not capacity numbers.** Every report of results states this. The deferred k6-operator resolves it when absolute figures are needed.
- **A single local node is not a production topology.** Saturation shapes transfer, but absolute ceilings do not. [ADR-0205](0205-environment-parity.md) states the same limit for the local tier.
- **Scenario rot.** A scenario that drives `/api/orders` breaks when that contract changes, and it is not on the path for each PR. The label-gated `perf-smoke` and the nightly run reduce this.
- **The load scenarios are JavaScript outside the Bun workspace.** They run on k6 alone, and `test/perf/` holds no package manifest, so no package manager reaches them.

## Rules

- Playwright, in TypeScript, is the only browser e2e and visual-regression tool. Cypress, WebdriverIO, Selenium, and pure-Go browser libraries are not used.
- All e2e and visual tests live in the `test/e2e/` workspace at the repo root, under one Playwright config.
- The browser acceptance test gives the platform's verdict. Operator dashboards are tested as rendered pages behind a real AAL2 session, not by HTTP status alone.
- Preflight readiness checks run before the browser suite to find the location of a failure. They are not acceptance tests.
- E2e runs against `cluster-up` with real services. MSW and all mocking are forbidden in e2e, including the development API mock of [ADR-0600](0600-local-development-loop.md).
- The hand-written Go code keeps a statement coverage floor in `scripts/test-go.sh`. Generated code is not measured. The floor only rises. `(CI: test-go)`
- A test that needs a database carries the `integration` build tag and runs through `just test-integration`. It fails when its database URL is unset, and never skips. `(CI: test-integration)`
- No test skips itself because an environment variable is unset. A test that needs a resource that some runs lack carries a build tag, so a run without the resource never compiles it.
- Visual regression gates on committed `toHaveScreenshot` baselines. An intended UI change updates the baseline in the same PR.
- E2e provisions a committed deterministic test identity: an AAL1 user plus an AAL2 operator. No test relies on state created by hand.
- In `test/`, Node is permitted only as the Playwright runner, in the `.#e2e` dev shell. `(CI: lint-node-scope)`
- `@playwright/test` and `playwright-core` match the `playwright-driver` of nixpkgs. `(CI: ci)`
- k6 is the only load-generation tool. Locust, Gatling, JMeter, Vegeta, and self-written generators are not used.
- Performance tests live in `test/perf/` as committed JavaScript, never as a plan written in a GUI or recorded.
- `test/perf/` contains no `package.json`, no lockfile, and no `node_modules`.
- The k6 binary comes from `flake.lock`, in the default dev shell.
- Load metrics reach Prometheus as an OTLP push through the OTel collector. No private metrics store, exporter sidecar, or remote-write receiver is added.
- Load series carry the `k6_*` prefix and `service_name="k6"`. k6's `url`, `name`, and `error` tags are not exported. Request identity is a bounded `endpoint` route-template tag.
- k6 runs with `--no-usage-report`.
- Every scenario declares thresholds, and the exit code is the verdict. A scenario without thresholds is a defect.
- Load shapes are data selected by `PROFILE`, not duplicated scenario files.
- Scenarios drive the edge, not port-forwarded pods, so the gateway and the forward-auth hop are inside the measurement.
- Performance suites are not part of `just test`, `ci-affected`, or the e2e suites, and never gate a merge implicitly.
- Results from a generator on the same host are reported as relative regression signals, never as absolute capacity figures.
- Load against a shared environment requires an explicit target. The only default target of `test/perf/` is the local edge.
- The full e2e and perf suites run nightly when there was activity, and before a release. `e2e-smoke` runs on a PR that changes an integration-point path, per [ADR-0111](0111-monorepo.md), or that has the label. `perf-smoke` runs only with the label.
- When a higher-level test finds a defect and no lower-level test fails, the fix adds the cheapest lower-level test that would catch it: a render check, a unit test of the framework's production behaviour, or a database test. The higher-level test stays.
- A red nightly `e2e` run stops merges to `master`: the `master-green` check fails each pull request that is not labelled `fixes-master` and is not a revert. Merges start again when a fix or a revert turns it green. A revert is the default fix. `(CI: ci-master-green)`
- A failing full-platform suite runs `just e2e-diagnose`. It prints the events and the unfiltered recent logs of every workload on the request path to the job log.
- A diagnostic drops no line by status code or log level.
- A test that passes and fails on the same commit is flaky. It is fixed or quarantined within one working day, and a retry never hides it: each e2e run lists the tests that passed only on retry. `(CI: e2e-flaky)`
- A quarantined test carries the `@quarantine` tag and an `issue` annotation with the URL of its open issue. It runs in a step that does not gate. After 30 days without a fix, it is deleted and a lower-level test covers its integration point. `(CI: lint-prose)`
- Each CI stage has a time budget in `.config/stage-budgets.yaml`. Each e2e job reports its duration against its budget, and a nightly job reports the commit stage over the last week. A stage over its budget in every run of a week is a defect. `(CI: ci-stage-report)`
