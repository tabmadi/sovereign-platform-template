# Architecture Decision Records

This directory records every decision that binds more than one service or is hard to reverse. ADR-0000 holds the thesis, the principles, and the process. [ADR-0001](0001-documentation-conventions.md) holds the rules for writing these documents.

A new ADR starts from [`_template.md`](_template.md).

Every ADR has a **Decides** line in its header. It is one declarative sentence that names what is true of the platform because of the ADR. The *Decides* column below is that line, shortened for the index. Reading the column is the fastest complete pass over the set. `(CI: lint-prose)`

## Numbering

Numbers come in **blocks of a hundred, one block per layer**. Inside a block, numbers are sequential. The first two digits give the layer, so a new ADR goes into its block without renumbering the set. The gaps are deliberate.

**A number names one topic in every repo.** [`adr-numbers.md`](../reference/adr-numbers.md) gives each number below 1000 one slug and one topic. A number from 1000 up is local to one repo.

| Block | Layer |
| --- | --- |
| `00xx` | Foundations and conventions |
| `01xx` | Repository and delivery |
| `02xx` | Infrastructure |
| `03xx` | Application platform |
| `04xx` | Interfaces |
| `05xx` | Observability |
| `06xx` | Development loop |
| `07xx` | Product |

Each layer has a hundred slots, not ten, so a layer can grow without renumbering the set. The index below is the set. This page does not count the ADRs in a block, so a new ADR changes one table only.

## The set

### 00xx: Foundations and conventions

| ADR | Title | Decides |
| --- | --- | --- |
| [0000](0000-foundations.md) | Platform Foundations | The three axes and this platform's position on them, the principles, and the ADR process |
| [0001](0001-documentation-conventions.md) | Documentation Conventions | How docs, ADRs, logs, CLI output, and code comments are written |
| [0002](0002-tool-adoption.md) | Tool Adoption and Comparison Requirement | The three exit-cost tiers, the depth of comparison each owes, and the tool register |
| [0003](0003-naming-and-identifiers.md) | Naming and Identifiers | The resource slug grammar, entity identifiers, and casing per surface |
| [0004](0004-periodic-review.md) | Periodic Review | The repo reviews itself in seven fixed stages, and each stage removes before it adds |

### 01xx: Repository and delivery

The shared toolchain is 0100 to 0109, with the same number for the same topic in every repo that uses the convention. This repo adds its own toolchain from 0110.

| ADR | Title | Decides |
| --- | --- | --- |
| [0100](0100-toolchain.md) | Toolchain | Nix with flakes pins every tool and runs every check, through tabkit |
| [0101](0101-source-control-and-ci.md) | Source Control and CI | The git hooks, commit checks, secret scan, issue conventions, labels, and CI gate |
| [0102](0102-dependency-updates.md) | Dependency Updates | Renovate proposes every update, and the CI gate decides |
| [0103](0103-tasks.md) | Tasks | `just` runs every task, and the six recipe names are a contract |
| [0104](0104-formatters-and-linters.md) | Formatters and Linters | One formatter for each file type, each with a check, and every tool config in `.config/` |
| [0105](0105-editor.md) | Editor | Zed with committed project settings, and no check depends on an editor |
| [0110](0110-language-and-runtime.md) | Language and Runtime | Go and TypeScript, and what may not be added |
| [0111](0111-monorepo.md) | Monorepo Structure and Build | Layout, recipe names, affected detection, caching |
| [0112](0112-release-and-versioning.md) | Release, Tagging and Versioning | Conventional Commits, CalVer, image tags |
| [0113](0113-supply-chain-security.md) | Supply-Chain Security | Signing, scanning, admission verification |
| [0114](0114-image-registry.md) | Image Registry | Where images and their attestations live |
| [0115](0115-work-tracking.md) | Work Tracking | The forge's own issues as the task manager in each forge mode, for every team |
| [0116](0116-forge-and-pipelines.md) | Forge and Pipelines | The forge, where pipelines run, the workflows beyond the gate, and the build identity |
| [0117](0117-updates-and-setup-modes.md) | Update Classes and Setup Modes | How Renovate groups the pins of this platform, and the setup modes of a project |

### 02xx: Infrastructure

| ADR | Title | Decides |
| --- | --- | --- |
| [0200](0200-cluster-topology.md) | Cluster Topology and Hosting | Where production runs, what a node is, and what recovering a cluster costs |
| [0201](0201-gitops.md) | GitOps and Deploy | Argo CD as the delivery engine, repository topology, sync policy |
| [0202](0202-secrets.md) | Secrets Management | SOPS and age, the recipient model, key lifecycle |
| [0203](0203-policy-enforcement.md) | Policy Enforcement Strategy | Which layer enforces which class of invariant, and how each layer fails |
| [0204](0204-resource-management.md) | Resource Management and Scheduling | Requests, limits, priority classes, quotas |
| [0205](0205-environment-parity.md) | Environment Parity | What may differ across environments, what may not, and the PR preview tier |
| [0206](0206-cluster-networking.md) | Cluster Networking | The CNI, the day-one postures, and why no service mesh |
| [0207](0207-cluster-storage.md) | Cluster Storage and Backups | Node-local volumes, one object store everywhere, and where backups live |
| [0208](0208-hypervisor-host.md) | Hypervisor Host | NixOS on the owned machine, its VMs, its network, its install, and its rollback |
| [0213](0213-deploy-strategy.md) | Deploy Strategy | How the pods of a new version take over from the old ones, and when a canary is adopted |

### 03xx: Application platform

| ADR | Title | Decides |
| --- | --- | --- |
| [0300](0300-data.md) | Data and Migrations | Postgres, CNPG, sqlc, migrations, multi-tenancy |
| [0301](0301-data-lifecycle-privacy.md) | Data Lifecycle and Privacy | Retention, erasure, subject access |
| [0302](0302-temporal.md) | Durable Execution with Temporal | What earns a workflow, and how workers deploy |
| [0303](0303-api-contracts-and-lifecycle.md) | API Contracts, Codegen and Lifecycle | OpenAPI 3.1, ogen, audience, versioning |
| [0304](0304-identity-and-authorization.md) | Identity and Authorization | Kratos, Hydra, OpenFGA, organisations |
| [0305](0305-edge-auth-and-traffic-policy.md) | Edge Authentication and Traffic Policy | Oathkeeper forward-auth, rate limits, security headers |
| [0306](0306-trust-tiers-and-urls.md) | Trust Tiers and URL Structure | The `ops.` boundary, cookies, routing, the flat `/api` path |
| [0307](0307-outbound-email.md) | Outbound Email | The sending path that identity flows depend on, and its pre-built exit |

### 04xx: Interfaces

| ADR | Title | Decides |
| --- | --- | --- |
| [0400](0400-frontend.md) | Frontend Stack and Conventions | Next.js, rendering, styling, forms, CSP, portals |
| [0401](0401-internal-admin.md) | Internal Admin Tool | a first-party console over the API, and the write-path invariant |
| [0402](0402-desk.md) | Desk | an opt-in app for planning and time over the forge's issues, with no store of its own |

### 05xx: Observability

| ADR | Title | Decides |
| --- | --- | --- |
| [0500](0500-observability.md) | Observability | OpenTelemetry, the Grafana backend, cardinality discipline |
| [0501](0501-operator-uis-and-dashboards.md) | Operator UIs and Dashboard Hierarchy | Which UI answers which question, and the L1 to L3 funnel |
| [0502](0502-alerting-and-on-call.md) | Alerting and On-Call | Where alerts route, and where escalation is conceded |
| [0503](0503-error-tracking.md) | Error Tracking | Errors as OTel data, fingerprint grouping, and why no tracker joins the floor |

### 06xx: Development loop

| ADR | Title | Decides |
| --- | --- | --- |
| [0600](0600-local-development-loop.md) | Local Development Loop | The two local tiers, dependency graph, service contract, API mock |
| [0601](0601-testing-strategy.md) | Testing Strategy | Correctness layers, the acceptance gauge, load testing |
| [0602](0602-behaviour-requirements.md) | Behaviour Requirements | What a service must do, as EARS requirements with IDs that tests cite |

### 07xx: Product

| ADR | Title | Decides |
| --- | --- | --- |
| [0700](0700-analytics.md) | Marketing and Product Analytics | One browser agent, the Collector split, the analytics store |
| [0701](0701-product-design-and-discovery.md) | Product Design and Discovery | Design authored in the repository against one data seam, and research as dated evidence |

### 1xxx: Local

A repo lists its own ADRs here, per [ADR-0000](0000-foundations.md). Each number is 1000 plus the block of its layer, so a local data decision is `13xx`.

## Registries

An ADR names each of these three documents as the only record of a fact. A decision links to them and does not repeat what they hold.

| Document | Holds |
| --- | --- |
| [`operational-surface.md`](../operational-surface.md) | every platform component, its tier, and what it obliges |
| [`adoption-path.md`](../adoption-path.md) | the ranked order in which the floor is reduced |
| [`tool-register.md`](../reference/tool-register.md) | every tool, its exit-cost tier, licence, governing body, and owning ADR |
