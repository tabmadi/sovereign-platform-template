# Tool Register

This register lists every tool that this platform runs, builds with, or generates from. [ADR-0002](../adr/0002-tool-adoption.md) makes it the canonical inventory. A tool's tier, licence, governing body, and owning ADR are recorded here and nowhere else.

**This is not a place for decisions.** A row states facts and points at the ADR that chose the tool. The reasons, the alternatives, and the verdict live in that ADR.

**The tier is the exit cost**, per [ADR-0002](../adr/0002-tool-adoption.md):

| Tier | Kind | Exit cost |
| --- | --- | --- |
| **1** | structural | months, and it can touch user data |
| **2** | substitutable | weeks, behind a stable interface |
| **3** | library | days, inside one package |

The tier sets the comparison that the owning ADR must hold. *Recorded against* names the alternatives in that comparison.

**The register records licence and governance, but they do not veto a tool**, per principle 4 of [ADR-0000](../adr/0000-foundations.md). They are evidence about exit cost. A single-vendor project under a source-available licence has a different abandonment risk from a project that a foundation governs. The column exists to show that difference. Both are third-party facts. So they are checked again on the cadence in [`reference/upstream-status.md`](upstream-status.md). A change to either is recorded there, not edited here without a record.

## Tier 1: structural

To leave the tool takes a rewrite or a migration of several months. The owning ADR has a full comparison table and names a runner-up.

| Tool | Concern | Owning ADR | Licence | Governance | Runner-up | Recorded against |
| --- | --- | --- | --- | --- | --- | --- |
| Go | backend language | [0110](../adr/0110-language-and-runtime.md) | BSD-3-Clause | Google | Kotlin on the JVM | Rust, C#/.NET, Kotlin, Java, TypeScript on the backend |
| TypeScript | frontend language | [0110](../adr/0110-language-and-runtime.md) | Apache-2.0 | Microsoft | none. The browser sets it | JavaScript, ReScript, Elm |
| Bun | frontend runtime and package manager | [0110](../adr/0110-language-and-runtime.md) | MIT, and the binary statically links JavaScriptCore under the LGPL | Oven, single-vendor | Node.js | Node.js, Deno, pnpm on Node |
| Next.js | frontend framework | [0400](../adr/0400-frontend.md) | MIT | Vercel, single-vendor | TanStack Start | TanStack Start, React Router v7, Astro, SvelteKit, Nuxt |
| `shadcn/ui` and Tailwind | design system | [0400](../adr/0400-frontend.md) | MIT | shadcn, single-maintainer, no commercial tier | Untitled UI React | Untitled UI, Mantine, Park UI, Material UI, headless-only |
| PostgreSQL | relational store | [0300](../adr/0300-data.md) | PostgreSQL Licence | PostgreSQL Global Development Group | none. No option survived the constraints | MySQL, MariaDB, CockroachDB, YugabyteDB, SQLite |
| CloudNativePG | Postgres operator | [0300](../adr/0300-data.md) | Apache-2.0 | CNCF | StackGres | Zalando, Percona, StackGres, Crunchy, a hand-rolled StatefulSet |
| Kubernetes | orchestrator | [0200](../adr/0200-cluster-topology.md) | Apache-2.0 | CNCF, graduated | Nomad | Nomad, Docker Swarm, systemd units, a PaaS |
| Talos Linux | node OS | [0200](../adr/0200-cluster-topology.md) | MPL-2.0 | Sidero Labs, single-vendor | Debian stable converged by provisioning | Flatcar, Fedora CoreOS, Bottlerocket, Debian and Ansible |
| Cilium | CNI, network policy, east-west encryption | [0206](../adr/0206-cluster-networking.md) | Apache-2.0 | CNCF, graduated | Calico in its eBPF dataplane | flannel, Calico, flannel and KubeSpan, flannel and Linkerd |
| SeaweedFS | object storage | [0207](../adr/0207-cluster-storage.md) | Apache-2.0 | maintainer-led, small core team | any S3-compatible store behind the same client | MinIO, Garage, Ceph with Rook, a managed bucket |
| Argo CD | GitOps reconciliation | [0201](../adr/0201-gitops.md) | Apache-2.0 | CNCF, graduated | Flux | Flux, plain CI apply, Kustomize overlays, Helm rendered then post-rendered |
| Temporal | durable execution | [0302](../adr/0302-temporal.md) | MIT | Temporal Technologies, single-vendor | Restate | Cadence, Restate, Inngest, DBOS, plain queues, Conductor |
| Ory Kratos | identity and authentication | [0304](../adr/0304-identity-and-authorization.md) | Apache-2.0 | Ory Corp, single-vendor | Zitadel | Zitadel, Keycloak, Authentik, SuperTokens, build it |
| Ory Hydra | OAuth2 and OIDC provider | [0304](../adr/0304-identity-and-authorization.md) | Apache-2.0 | Ory Corp, single-vendor | Zitadel | Zitadel, Keycloak, Authentik, dex |
| OpenFGA | authorization, ReBAC | [0304](../adr/0304-identity-and-authorization.md) | Apache-2.0 | CNCF | SpiceDB | SpiceDB, Casbin, Oso, Permify, RBAC in the database |
| Ory Oathkeeper | edge authorization | [0304](../adr/0304-identity-and-authorization.md) | Apache-2.0 | Ory Corp, single-vendor | Envoy `ext_authz` | Envoy `ext_authz`, Traefik ForwardAuth to a first-party service, Pomerium, per-service middleware |
| Traefik | edge routing | [0304](../adr/0304-identity-and-authorization.md) | MIT | Traefik Labs, single-vendor | Envoy Gateway | Envoy Gateway, ingress-nginx, HAProxy, Contour |
| Forgejo | forge and CI | [0116](../adr/0116-forge-and-pipelines.md) | GPL-3.0-or-later | Codeberg e.V., non-profit | Gitea | Gitea, GitLab CE, Gogs, a provider-hosted forge |
| OpenAPI and REST | service interface contract | [0303](../adr/0303-api-contracts-and-lifecycle.md) | specification, not a tool | OpenAPI Initiative, Linux Foundation | gRPC with a transcoding gateway | gRPC, Connect, GraphQL, tRPC, JSON-RPC |
| Nix with flakes | tool pinning, dev shells, and the checks of CI | [0100](../adr/0100-toolchain.md) | LGPL-2.1 | NixOS Foundation | devenv | mise, asdf, Dev Containers, devbox, Flox, devenv, pixi, Guix |

## Tier 2: substitutable

The tool is a bounded swap behind a stable interface. The owning ADR has a short comparison table on the question that decided it.

| Tool | Concern | Owning ADR | Licence | Governance | Recorded against |
| --- | --- | --- | --- | --- | --- |
| next-intl | frontend localisation | [0400](../adr/0400-frontend.md) | MIT | maintainer-led | react-i18next, Lingui, Next's Pages-Router `i18n` config, a hand-rolled dictionary |
| Helm | manifest templating | [0201](../adr/0201-gitops.md) | Apache-2.0 | CNCF, graduated | Kustomize overlays, Helm with post-render, jsonnet, plain YAML |
| Kyverno | admission policy | [0113](../adr/0113-supply-chain-security.md), [0203](../adr/0203-policy-enforcement.md) | Apache-2.0 | CNCF, graduated | Gatekeeper with OPA, Validating Admission Policy, the CI lint layer alone |
| cert-manager | TLS certificate lifecycle | [0304](../adr/0304-identity-and-authorization.md) | Apache-2.0 | CNCF, graduated | certbot in a CronJob, a private CA, manual issuance |
| SOPS | secret encryption | [0202](../adr/0202-secrets.md) | MPL-2.0 | CNCF | Sealed Secrets, External Secrets Operator, Vault, git-crypt |
| age | encryption backend for SOPS | [0202](../adr/0202-secrets.md) | BSD-3-Clause | maintainer-led | GPG, cloud KMS, Vault transit |
| sops-secrets-operator | in-cluster decryption | [0202](../adr/0202-secrets.md) | MPL-2.0 | maintainer-led | an init container, a CI-side decrypt, External Secrets Operator |
| dnscontrol | DNS as code | [0214](../adr/0214-dns-zone.md) | MIT | DNSControl org, community-led | OctoDNS, the OpenTofu provider of the DNS host, external-dns, a provider console |
| zot | image registry | [0113](../adr/0113-supply-chain-security.md) | Apache-2.0 | CNCF | CNCF Distribution, Harbor, Quay, a provider registry |
| oras | pushing and pulling non-image OCI artefacts | [0500](../adr/0500-observability.md) | Apache-2.0 | CNCF | `crane`, a plain object-store upload, a CI artefact store |
| cosign | artefact signing | [0113](../adr/0113-supply-chain-security.md) | Apache-2.0 | OpenSSF and Sigstore | notation or Notary v2, GPG, keyless with public Fulcio |
| Trivy | vulnerability scanning | [0113](../adr/0113-supply-chain-security.md) | Apache-2.0 | Aqua Security | Grype, Clair, Snyk, registry-side scanning |
| ogen | Go server and client codegen | [0303](../adr/0303-api-contracts-and-lifecycle.md) | Apache-2.0 | maintainer-led | oapi-codegen, go-swagger, hand-written handlers |
| `openapi-typescript` and `openapi-fetch` | TypeScript client codegen | [0303](../adr/0303-api-contracts-and-lifecycle.md) | MIT | maintainer-led | Kubb, orval, Hey API, a hand-written fetch wrapper |
| vacuum | OpenAPI linting | [0303](../adr/0303-api-contracts-and-lifecycle.md) | MIT | maintainer-led | Spectral, Redocly CLI, no spec lint |
| oasdiff | breaking-change detection | [0303](../adr/0303-api-contracts-and-lifecycle.md) | Apache-2.0 | maintainer-led | openapi-diff, Optic, review alone |
| Prism | API mock | [0600](../adr/0600-local-development-loop.md) | Apache-2.0 | Stoplight and SmartBear | Microcks, WireMock, `muonsoft/openapi-mock`, MSW |
| sqlc | typed queries from SQL | [0300](../adr/0300-data.md) | MIT | maintainer-led | GORM, ent, sqlx, pgx directly |
| dbmate | schema migrations | [0300](../adr/0300-data.md) | MIT | maintainer-led | Atlas, golang-migrate, goose, Flyway |
| sqruff | SQL linting | [0300](../adr/0300-data.md) | Apache-2.0 | Quary, single-vendor | sqlfluff, SQLFluff-lite, no SQL lint |
| PgBouncer | connection pooling | [0300](../adr/0300-data.md) | ISC | PostgreSQL community | pgcat, Odyssey, application-side pooling only |
| Grafana | signal UI | [0500](../adr/0500-observability.md), [0500](../adr/0500-observability.md) | AGPL-3.0 | Grafana Labs, single-vendor | Perses, SigNoz, OpenObserve, Coroot, Kibana |
| Prometheus | metrics store | [0500](../adr/0500-observability.md) | Apache-2.0 | CNCF, graduated | VictoriaMetrics, Mimir on day one, InfluxDB |
| Prometheus blackbox exporter | external registry probe | [0500](../adr/0500-observability.md) | Apache-2.0 | Prometheus and CNCF | curl in a scheduled job, a hosted uptime service |
| Prometheus node exporter | hypervisor host metrics | [0208](../adr/0208-hypervisor-host.md) | Apache-2.0 | Prometheus and CNCF | Alloy host metrics, the OTel hostmetrics receiver |
| Loki | log store | [0500](../adr/0500-observability.md) | AGPL-3.0 | Grafana Labs | Elasticsearch or OpenSearch, VictoriaLogs, ClickHouse |
| Tempo | trace store | [0500](../adr/0500-observability.md) | AGPL-3.0 | Grafana Labs | Jaeger, SigNoz, Zipkin |
| Pyroscope | profile store | [0500](../adr/0500-observability.md) | AGPL-3.0 | Grafana Labs | Parca, Polar Signals, no continuous profiling |
| Alloy | profile scraping | [0500](../adr/0500-observability.md) | Apache-2.0 | Grafana Labs | the Pyroscope agent, the OTel Collector's profiling support |
| OpenTelemetry Collector | telemetry pipeline | [0500](../adr/0500-observability.md) | Apache-2.0 | CNCF | Fluent Bit, Vector, direct export from each service |
| Grafana Faro | browser telemetry | [0400](../adr/0400-frontend.md), [0700](../adr/0700-analytics.md) | Apache-2.0 | Grafana Labs | OTel browser SDK directly, Sentry's browser SDK, a hand-rolled beacon |
| Alertmanager | alert routing | [0502](../adr/0502-alerting-and-on-call.md) | Apache-2.0 | Prometheus and CNCF | Grafana's built-in alerting, Karma, a webhook-only receiver |
| Headlamp | Kubernetes debug UI | [0500](../adr/0500-observability.md) | Apache-2.0 | CNCF | Kubernetes Dashboard, Lens, k9s, `kubectl` alone |
| Hubble UI | flow visibility | [0500](../adr/0500-observability.md) | Apache-2.0 | CNCF, ships with Cilium | the Hubble CLI alone, a service mesh's own map |
| pgweb | read-only database inspector | [0401](../adr/0401-internal-admin.md) | MIT | maintainer-led | pgAdmin, CloudBeaver, `psql` over a port-forward |
| oauth2-proxy | design-preview sign-in gate | [0304](../adr/0304-identity-and-authorization.md) | MIT | CNCF sandbox, maintainer-led | a forge login method in Kratos, the operator gate |
| maddy | outbound mail | [0307](../adr/0307-outbound-email.md) | GPL-3.0 | maintainer-led | Postfix, Exim, Haraka, a transactional provider |
| Mailpit | non-production mail sink | [0307](../adr/0307-outbound-email.md), [0601](../adr/0601-testing-strategy.md) | MIT | maintainer-led | MailHog, smtp4dev, a logging sink |
| Playwright | browser testing | [0601](../adr/0601-testing-strategy.md) | Apache-2.0 | Microsoft | Cypress, Selenium, Puppeteer |
| k6 | load testing | [0601](../adr/0601-testing-strategy.md) | AGPL-3.0 | Grafana Labs | Gatling, Locust, JMeter, Vegeta |
| Testcontainers | integration test fixtures | [0601](../adr/0601-testing-strategy.md) | MIT | AtomicJar and Docker | a shared test database, `cluster-up`, in-memory fakes |
| Lighthouse CI | frontend performance budget | [0400](../adr/0400-frontend.md) | Apache-2.0 | Google | WebPageTest, Calibre, bundle-size checks alone |
| kind | the local full-tier cluster | [0600](../adr/0600-local-development-loop.md) | Apache-2.0 | Kubernetes SIGs | Talos in Docker, k3d, minikube, Docker Desktop and Orbstack Kubernetes, a remote dev cluster |
| process-compose | the processes of the inner loop | [0600](../adr/0600-local-development-loop.md) | Apache-2.0 | maintainer-led | a kind cluster with stand-ins, devenv, overmind, hivemind, `just` with pidfiles |
| mkcert | the local CA of both local tiers | [0600](../adr/0600-local-development-loop.md) | BSD-3-Clause | maintainer-led | a self-signed CA in each cluster, a turned-off TLS check |
| talosctl | full-tier local cluster, provisioned from the machine config [ADR-0200](../adr/0200-cluster-topology.md) decides | [0600](../adr/0600-local-development-loop.md) | MPL-2.0 | Sidero Labs, single-vendor | k3d, kind, minikube, Docker Desktop and Orbstack Kubernetes for the full tier |
| `just` | task runner | [0103](../adr/0103-tasks.md) | CC0-1.0 | maintainer-led | Make, Task, npm scripts, flake apps, Earthly |
| dprint | JSON, JSONC, TOML, and YAML format | [0104](../adr/0104-formatters-and-linters.md) | MIT | maintainer-led | Biome with Taplo and yamlfmt, Prettier |
| nixfmt | Nix format | [0104](../adr/0104-formatters-and-linters.md) | MPL-2.0 | NixOS | none with the standing of RFC 166 |
| golangci-lint | Go linting | [0111](../adr/0111-monorepo.md) | GPL-3.0 | maintainer-led | `go vet` alone, revive, staticcheck standalone |
| Biome | TypeScript lint and format | [0111](../adr/0111-monorepo.md) | MIT OR Apache-2.0 | maintainer-led | ESLint and Prettier, oxlint and oxfmt |
| rumdl | Markdown lint and format | [0104](../adr/0104-formatters-and-linters.md) | MIT | maintainer-led | markdownlint-cli2, mdformat |
| tabkit | custom rules and generators from the ADRs | [0104](../adr/0104-formatters-and-linters.md) | Apache-2.0 | maintainer-led | a script for each rule, Semgrep, ast-grep, review only |
| actionlint | workflow lint, through tabkit | [0104](../adr/0104-formatters-and-linters.md) | MIT | maintainer-led | zizmor |
| gitleaks | plaintext-secret scanning | [0101](../adr/0101-source-control-and-ci.md), [0202](../adr/0202-secrets.md) | MIT | gitleaks organisation, maintainer-led | trufflehog, detect-secrets, review alone |
| shellcheck and shfmt | shell lint and format | [0111](../adr/0111-monorepo.md) | GPL-3.0 and BSD-3-Clause | maintainer-led | no shell lint |
| git-hooks.nix and prek | git hooks | [0101](../adr/0101-source-control-and-ci.md) | MIT | cachix and maintainer-led | husky, pre-commit |
| cocogitto | Conventional Commits and CalVer | [0112](../adr/0112-release-and-versioning.md) | MIT | maintainer-led | commitlint, semantic-release, release-please, git-cliff |
| act | local workflow execution | [0116](../adr/0116-forge-and-pipelines.md) | MIT | nektos, maintainer-led | pushing to a branch, a self-hosted runner locally |
| Renovate | dependency updates | [0117](../adr/0117-updates-and-setup-modes.md) | AGPL-3.0 | Mend, single-vendor | Dependabot, per-ecosystem updaters, manual sweeps |
| BuildKit | container image builds | [0116](../adr/0116-forge-and-pipelines.md) | Apache-2.0 | Moby | Buildah, Kaniko |
| Mimir | metrics at scale, Scale tier | [0500](../adr/0500-observability.md) | AGPL-3.0 | Grafana Labs | Thanos, Cortex, VictoriaMetrics cluster |
| ClickHouse | analytics store, Scale tier | [0700](../adr/0700-analytics.md) | Apache-2.0 | ClickHouse Inc. | DuckDB, TimescaleDB, staying on Postgres |
| GlitchTip | error tracking, Scale tier | [0500](../adr/0500-observability.md) | MIT | maintainer-led | Sentry self-hosted, Bugsink, fingerprints in Loki |
| Longhorn | replicated block storage, Scale tier | [0207](../adr/0207-cluster-storage.md) | Apache-2.0 | CNCF | OpenEBS, Rook-Ceph, provider block storage |
| Dependency-Track | continuous SBOM triage, Scale tier | [0113](../adr/0113-supply-chain-security.md) | Apache-2.0 | OWASP | Grype on a schedule, a registry's own scanner, Trivy alone |
| k6-operator | distributed load generation, Scale tier | [0601](../adr/0601-testing-strategy.md) | Apache-2.0 | Grafana Labs | k6 on a larger machine, a hosted load service |

## Tier 3: libraries

Removal is a mechanical edit inside the packages that import the library. Each row names what the library was picked over. No ADR table is needed.

### Go

| Library | Concern | Picked over |
| --- | --- | --- |
| `pgx` | Postgres driver | `lib/pq`, `database/sql` with a generic driver |
| `otelpgx` | query tracing | hand-written span wrapping |
| OpenTelemetry Go SDK and contrib bridges | instrumentation | vendor SDKs, a hand-rolled metrics package |
| Temporal Go SDK | workflow client | the HTTP API directly |
| `openfga/go-sdk` | authorization client | raw HTTP against the OpenFGA API |
| `testify` | assertions | standard-library assertions, `gocheck`, `gomega` |
| `go-faster/jx` | JSON, as ogen's dependency | `encoding/json`, `jsoniter` |
| `go-faster/errors` | error wrapping, as ogen's dependency | `fmt.Errorf`, `pkg/errors` |
| `google/uuid` | UUID generation | `gofrs/uuid`, `oklog/ulid` |
| `math/big` | money arithmetic | `shopspring/decimal`, `govalues/decimal`, integer minor units |
| `ruleguard/dsl` | custom static-analysis rules | hand-written `go/analysis` passes |
| `yaml.v3` | YAML parsing | `ghodss/yaml`, `goccy/go-yaml` |

### Frontend

| Library | Concern | Picked over |
| --- | --- | --- |
| React 19 | UI runtime | Vue, Svelte, Solid |
| TanStack Query | server-state cache | SWR, Redux Toolkit Query, `use` with Suspense alone |
| RapiDoc | the viewer of the public API docs | Redoc, Scalar, Swagger UI, Stoplight Elements, no viewer |
| `react-hook-form` and `@hookform/resolvers` | form state | Formik, React Final Form, uncontrolled forms |
| `zod` | runtime schema validation | Yup, Valibot, io-ts, ArkType |
| `nuqs` | URL-backed state | hand-written `searchParams` parsing |
| `next-themes` | theme switching | a hand-rolled class toggle |
| `cn` | class conflict resolution, as the generated components import it | `clsx` and `tailwind-merge` by hand |
| `@formatjs/intl-localematcher` | RFC 4647 locale matching for `Accept-Language` | hand-rolled header parsing, `negotiator` |
| `class-variance-authority` | variant tables in the primitives | hand-written class maps |
| `radix-ui` | accessible primitives | React Aria, Headless UI, hand-written ARIA |
| `lucide-react` | icon set | Heroicons, Phosphor, Untitled UI icons |
| `tw-animate-css` | animation utilities | Framer Motion, hand-written keyframes |
| `shadcn` | the CLI that writes `src/components/ui/`, and the stylesheet its style imports | copying component source by hand |
| `openapi-fetch` | typed client transport | `axios`, bare `fetch`, `ky` |
| `server-only` | build-time server-boundary guard | review alone |
| `pino` | structured logging | `winston`, `bunyan`, `console` |
| `@openfeature/web-sdk` | feature flags | a bespoke flag hook, a vendor SDK |
| `@grafana/faro-*` | browser telemetry transport | the OTel browser SDK directly |

### Toolchain

| Library | Concern | Picked over |
| --- | --- | --- |
| flake-parts | the module system of the flake, per [ADR-0100](../adr/0100-toolchain.md) | a plain flake, flake-utils |
| Zed | the supported editor, per [ADR-0105](../adr/0105-editor.md) | VS Code, a JetBrains IDE, Neovim, Helix |
| nixd | the Nix language server that `.zed/settings.json` selects | nil |

## What is not here

**Transitive dependencies.** When a tool above pulls in a package, the row of that tool governs the package. A direct dependency on the package makes it a Tier 3 adoption with its own row, per [ADR-0002](../adr/0002-tool-adoption.md).

**Specifications.** OpenAPI 3.1, OCI, RFC 9457, RFC 9562, SLSA, and the ASVS are contracts that this platform conforms to. They are not tools that it runs. Where a specification won against an alternative, the comparison is in the ADR that adopted it.

**Anything rejected.** A tool that lost appears in the *Recorded against* column of the winner. It also appears in the *Considered options* of the owning ADR. There, the rejection stays visible. A rejection that nobody can see looks the same as an option that nobody considered.
