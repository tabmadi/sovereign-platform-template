# ADR-0600: Local Development Loop

- **Status:** Accepted
- **Related:** [ADR-0103](0103-tasks.md), [ADR-0110](0110-language-and-runtime.md), [ADR-0111](0111-monorepo.md), [ADR-0113](0113-supply-chain-security.md), [ADR-0200](0200-cluster-topology.md), [ADR-0205](0205-environment-parity.md), [ADR-0206](0206-cluster-networking.md), [ADR-0207](0207-cluster-storage.md), [ADR-0303](0303-api-contracts-and-lifecycle.md), [ADR-0601](0601-testing-strategy.md)
- **Decides:** The inner loop runs as host processes on configuration that the charts render, and the full tier runs the charts on kind.

## Context

[ADR-0205](0205-environment-parity.md) fixes the parity contract across environments. This ADR decides what runs on an engineer's machine: which tiers exist, how a tier is composed, and which parts of the platform its contract replaces.

Three jobs need different tiers:

| Job | Optimises for | Needs |
| --- | --- | --- |
| Iterate on the code of one service | speed | that service running natively, with its dependencies reachable |
| Build a UI screen | speed, across many services | an authenticated page. The services behind it do not change |
| Check that the platform behaves like production | fidelity | the real charts and the real operators |

The full platform serves all three, but the platform dominates its footprint, and none of that cost renders a table. Two properties make a cheaper tier possible. [ADR-0303](0303-api-contracts-and-lifecycle.md) produces one merged, drift-checked OpenAPI projection, which is the input that a mock needs. And the auth stack is small. So the question is **which parts are cheap enough to keep real, and which are worth replacing with their contract**.

## Decision drivers

1. **The spec is the only source of mock behaviour.**
2. **No development-only code in the application**, and never in the authentication path.
3. **A tier costs what it runs.** For each component, a real one is kept only where it is cheaper than its contract.
4. **Nothing new in any deployed environment.** This is local tooling.
5. **Coexistence with Helm and Argo CD.** A second orchestrator or configuration system is a conflict.
6. **A tool adopted here stays for years.** Active maintenance and an OSS licence are entry gates, not scoring columns.

## Considered options

### Local Kubernetes approach

| Approach | 3 Cost | Verdict |
| --- | --- | --- |
| **Local cluster** | the laptop's resource ceiling | **Chosen.** No shared infra, full isolation, and it works offline *(reasoned)* |
| Sync tools | a second orchestrator, and an image build on the hot path | **Partly chosen:** the deploy step, not the watch loop |
| Shared cluster, one service local | a platform team, and request-level isolation to build | The destination past the ceiling below |
| Cloud workspaces | a cost for each engineer, and a dependency on the network | Unrelated to parity |

### Inner-loop substrate

| Option | 3 Cost | Parity of the auth stack and the edge | Verdict |
| --- | --- | --- | --- |
| **Host processes from the flake** | no Docker and no cluster. A warm start takes seconds | the same binaries, on configuration rendered from the charts | **Chosen** *(measured)* |
| A kind cluster with [fakes](https://martinfowler.com/bliki/TestDouble.html) | a second cluster, image pulls, and minutes to start | the same charts | Rejected. The full tier and CI enforce NetworkPolicy already |
| devenv | a second module system beside the flake | the same as the first option | Rejected on driver 5 |
| A NixOS VM or container | a VM, and units written here for Kratos and Oathkeeper | the same binaries | Rejected. It adds a machine and gains nothing for a page |
| One cluster, with the heavy charts off | a cluster and the real operators | the same charts | Rejected. It makes the full tier a profile |

A browser login on the chosen option set the same cookies as the cluster. The backend received the same identity headers, and the edge sent the same security headers.

### Process manager

| Tool | Readiness and order | Verdict |
| --- | --- | --- |
| **process-compose** | probes and `depends_on` | **Chosen.** It orders migrations before servers, and it keeps the logs of each process *(reasoned)* |
| overmind or hivemind | none. A `Procfile` starts everything at once | Rejected. Kratos needs its migrations first |
| `just` with pidfiles | written by hand | Rejected. A recipe must return |

### Local Kubernetes distribution

Conformance makes a chart apply. It does not make the cluster behave the same. A distribution can differ from [ADR-0200](0200-cluster-topology.md) and [ADR-0206](0206-cluster-networking.md) in the Kubernetes build, the datastore, the Service datapath, and the edge.

| Option | Differs at | Verdict |
| --- | --- | --- |
| **kind** | node count and the machine config | **Chosen.** Upstream Kubernetes on etcd, no kube-proxy, no bundled edge. So Cilium runs its eBPF dataplane against the committed chart *(reasoned)* |
| Talos in Docker | the host kernel and the installer path. Container mode lacks the `upgrade` and `reset` APIs | **Rejected after a real run.** Most cluster commits went to problems of that provisioner alone, and the local machine config is not the deployed one *(measured)* |
| k3d | all four layers | Equal on create and destroy, and heavier at idle *(measured)* |
| minikube | the datapath, the edge, and an addon layer | The heaviest cluster, and its addons are a second configuration source |
| Docker Desktop or Orbstack | the datapath and the edge, managed by the vendor | No control of the cluster lifecycle |
| Two distributions, one for each tier | not applicable | **Rejected on its operating cost.** Every difference between the two caused its own defect |

The full tier is one node. A single etcd member still serves watch, MVCC, compaction, and compare-and-swap, so the operators see the semantics of production. The loss is the datapath between nodes: Service routing between nodes and WireGuard encryption first run in a deployed environment. Storage comes from kind's `local-path` provisioner, the same software that the `local-path` chart installs where Talos ships none, per [ADR-0207](0207-cluster-storage.md).

### Orchestrator

The inner loop runs a service natively, so live file sync into a container solves no problem here.

| Tool | Resolves the dependencies of each service | 5 Parallel config system | Verdict |
| --- | --- | --- | --- |
| Garden | **yes** | `garden.yml` for each action | The right convention. A whole second config system beside Helm, Argo CD, and `just`, and stewardship below the entry gate of driver 6 |
| Skaffold | partly | `skaffold.yaml` | Reverses [ADR-0111](0111-monorepo.md) |
| Tilt | no | Starlark | Its subset mechanism ignores dependencies |
| DevSpace, Okteto | no | their own files | The wrong level, or remote namespaces |
| **`just`, Helm, and Argo CD** | through recipe dependencies | none | **Chosen.** The platform adopts Garden's convention, not Garden *(reasoned)* |

### API mock

| Tool | 1 Source of truth | 4 Runtime added | Verdict |
| --- | --- | --- | --- |
| **Prism** | the spec, examples first | a Nix derivation of tabkit | **Chosen.** Full 3.1 support, and request validation: an unknown route gets 404, and a bad body gets 422 *(documented)* |
| MSW | typed handlers | in-process | Owns the test layer. Nothing outside the Next server can reach it |
| Microcks | the spec | MongoDB | A datastore for a development mock fails the budget rule |
| `muonsoft/openapi-mock` | the spec | a Go binary | 3.0 only. The fallback, if it proves 3.1 support |
| WireMock, Imposter | their own DSL | JVM | Excluded by [ADR-0110](0110-language-and-runtime.md) |
| Mockoon | its own file | GUI | The spec stops being the source of truth |
| Fakes from ogen | the spec | none | A parallel implementation of the platform, one per service |

Prism runs with `--multiprocess false`. With the flag on, `stoplight/prism:5.15.10` crashes on startup. The flag adds log throughput that this loop does not need, so check it again only on a version bump.

### Identity source

| Option | Verdict |
| --- | --- |
| **The real Kratos** | **Chosen.** It is cheap, and its behaviour *is* the contract *(reasoned)* |
| A fake IdP | The frontend couples to Kratos's own flows, flow ids, `ui.nodes`, and `/sessions/whoami`, not to a protocol. A fake reimplements Kratos. Hydra is a protocol boundary, so a fake OAuth2 provider stays legitimate there |
| A bypass inside the application | Rejected on driver 2. It still needs a fake session, maintained by hand |

## Decision

### Two tiers

| Tier | Command | Runs on | Parity | For |
| --- | --- | --- | --- | --- |
| **Inner loop** | `just up`, plus a service's own tasks | host processes under process-compose | **interface**. The auth stack and the edge run production's configuration | daily coding, UI work |
| **Full platform** | `just cluster-up` | one kind node | **implementation**. The real charts at one replica, through Argo CD | e2e per [ADR-0601](0601-testing-strategy.md), pre-merge validation, CI, PR previews |

The correctness layers of [ADR-0601](0601-testing-strategy.md#correctness-layers) name the tier that each layer runs on.

**The inner loop has no second system definition.** `tabkit-ops native` renders the charts with `helm template` and the values files of the local ApplicationSets. It takes the Kratos and Oathkeeper configuration, the access rules, and the OpenFGA seed from the rendered objects. It rewrites only addresses, ports, and file paths. Each committed `IngressRoute` becomes a router of the inner loop's edge, and each `Middleware` is copied unchanged. Fakes honour the same wire contract: Postgres, `temporal server start-dev`, and in-memory OpenFGA.

The inner loop does not show NetworkPolicy, the Cilium datapath, operators, sync order, or chart wiring. The full tier shows them, and it is the configuration that CI and PR previews use. Only one tier serves at a time, because both bind the edge port 8443. One mkcert CA per machine signs both tiers.

### Composition: a floor, plus declarations by each service

**The floor** is always present: Postgres, Kratos, Oathkeeper, Mailpit, and the edge, with the committed test identities seeded. The identity stack is in the floor because its behaviour is the contract that every service consumes.

**Everything else is opt-in, and the service that needs it declares it** in its own `justfile`: `dep-*` for infrastructure that it reads, and `svc <name>` for every service that it calls over HTTP. What runs is the floor plus the declared dependencies of every running service. There are no named profiles. A guard in `tabkit-ops native` returns at once when a component already answers.

A service runs **natively**, from source on its registered port in `scripts/lib/ports.sh`, or **in the cluster**, from the working tree through `cluster-add`. Any number run natively at once.

| Layer | Owns |
| --- | --- |
| `just` | the dependency graph and the recipe vocabulary, as declarations only, per [ADR-0103](0103-tasks.md) |
| `tabkit-ops native` | the rendered configuration, the generated process and edge files, and the readiness guard |
| process-compose | the long-lived processes, their order, and their logs |
| Helm | the source of the configuration in both tiers |
| Argo CD | the full tier only. It syncs committed `master`. Uncommitted infra reaches it through `cluster-add` or a branch, per [`docs/guide/gitops-local.md`](../guide/gitops-local.md) |

### The mock

UI work runs the floor plus the mock in place of every application service on `/api`. The mock's only input is the committed `internal.json` projection, the frontend's edge surface. It serves examples first, so the fix for a poor mock response is an example in the spec, which the developer portal also shows.

**The mock serves data, never identity.** It issues no `401` and ignores every credential, because Oathkeeper enforces authentication outside OpenAPI. The application's authentication path is the same as in production, with no bypass and no `NODE_ENV` branch. Identity comes from a real login with the seeded test identities.

The mock is local tooling. It joins no tier of [`docs/operational-surface.md`](../operational-surface.md), and no test that asserts correctness runs against it. [`docs/guide/dev-loop.md`](../guide/dev-loop.md) holds the commands, and [`docs/reference/local-environment.md`](../reference/local-environment.md) holds the ports, hosts, and local-only manifests.

## Consequences

### Positive

- The inner loop starts in seconds, with no Docker and no cluster. Above the floor, a service pays only for what it declares.
- The local auth stack and edge run production's configuration, so a screen cannot work locally and return `403` in staging.
- The mock cannot drift from the contract. Its only input is checked for drift.

### Negative and Risks

- **We own the dependency resolution that Garden gives.** Each `justfile` stays declarations, and `tabkit-ops native` holds the logic.
- **NetworkPolicy is not enforced in the inner loop.** A missing allow rule fails in the full tier or in CI.
- **A native version can differ from its chart's.** `lint-native-versions` compares Kratos, Oathkeeper, and Traefik with their subcharts.
- **A service's callee list carries weight.** Nothing detects a missing `svc <name>`. The call fails at runtime.
- **The mock is stateless.** A read after a create does not show the write.
- **The full tier costs laptop RAM and disk.** Disk fails first: a full disk taints the node with `disk-pressure` and evicts the platform.
- **Two mocking mechanisms exist:** MSW at the test layer, and Prism at the dev-loop layer.
- **Evaluate this decision again at about 20 services**, the point past which a shared cluster with request-level isolation wins. Trace-context propagation keeps that path open.

## Rules

- Local development runs two tiers: the inner loop, `just up`, and the full tier, `just cluster-up`. There are no named profiles.
- The inner loop runs as host processes that the flake pins, under process-compose. It runs no container and no cluster.
- The inner loop takes the configuration of Kratos and Oathkeeper and the OpenFGA seed from the charts. The values files of the local ApplicationSets render them. It rewrites only addresses, ports, and file paths. A configuration written by hand for the inner loop is a defect.
- The inner loop's edge is generated from the committed `Middleware` and `IngressRoute` objects. Middlewares are copied unchanged.
- Kratos, Oathkeeper, and Traefik in the inner loop run the version of their subchart. `(CI: lint-native-versions)`
- NetworkPolicy and the Cilium datapath are exercised in the full tier, never in the inner loop.
- Only one tier serves at a time.
- One mkcert CA per machine signs both tiers. No local tool turns a TLS check off.
- The full tier is one single-node kind cluster.
- No local tier exercises the datapath between nodes. Service routing between nodes and the WireGuard encryption that [ADR-0206](0206-cluster-networking.md) enables are first exercised in a deployed environment.
- The local cluster is created without a CNI and without kube-proxy. A distribution that bundles either is not used.
- No local tier applies a machine config. The delivery mechanism that [ADR-0206](0206-cluster-networking.md) decides is exercised in a deployed environment, and `infra/talos/` carries no local variant.
- Cilium runs in the local cluster from the committed chart, with WireGuard on and its eBPF dataplane in place of kube-proxy. It is installed imperatively before Argo CD exists.
- `cluster-up` warns about each image repository that the image list misses. CI runs it in strict mode, which fails on one, per [ADR-0113](0113-supply-chain-security.md).
- Images reach the local cluster through the local registry or through `kind load`. The registry runs the same implementation as a deployed environment, per [ADR-0113](0113-supply-chain-security.md).
- What runs locally is the floor plus the declared dependencies of the running services. A service declares `dep-*` for infrastructure and `svc <name>` for every service it calls over HTTP. `(CI: lint-service-contract, lint-service-deps)`
- A `justfile` carries declarations only. `tabkit-ops native` holds the component logic, and it returns at once when a component already answers.
- Every service registers a local port in `scripts/lib/ports.sh` and binds `httpmw.ListenAddr()`. `:8080` stays unassigned. A native service binds its admin server on its port plus 1000, through `ADMIN_ADDR`. `(CI: lint-ports)`
- Every service ships a values file for each environment, or declares `# platform/not-deployed: <env>`. Absence is never inferred, because an ApplicationSet treats a missing file as no Application and no error. `(CI: lint-service-contract)`
- Argo CD is the engine for the full tier only. Uncommitted infra changes go through `cluster-add` or a branch `targetRevision`, never through direct edits to cluster state.
- API mocking exists only for the UI development loop. The mock appears in no deployed environment, no chart, and no image built from our own source.
- The mock's only input is the committed `internal.json` projection. A glob over `services/*/openapi.yaml`, route files written by hand, and standalone fixture bodies are not used.
- The mock serves no authentication or authorization behaviour: no `401`, no session awareness, and no identity headers.
- The application contains no development-only authentication code. A session bypass, a fake session object, or a branch on the environment in the session path blocks review. A branch on the environment that grants nothing does not. `(CI: lint-auth-inline)`
- Authenticated local development uses the real Kratos with the committed test identity. Fake identity providers are not used for Kratos. They stay permitted for Hydra, which is a protocol boundary.
- The mock runs examples first. Schema generation is a fallback behind a flag, for an endpoint without an example.
- A list in a `GET` response example has eight rows or more. An operation whose list is short by nature names its reason in `x-short-example`. `(CI: lint-openapi)`
- The mock is forbidden in `just test`, `ci-affected`, and the e2e and visual suites.
- The mock ships as a Nix derivation of tabkit and adds no `package.json`, lockfile, or `node_modules`. `(CI: lint-node-scope)`
- The mock is local tooling and joins no tier in [`docs/operational-surface.md`](../operational-surface.md).
- Statelessness is the limit of the tier. Persistence, workflow progress, and authorization decisions are exercised against real services, never asserted against the mock.
