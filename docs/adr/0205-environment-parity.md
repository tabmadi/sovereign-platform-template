# ADR-0205: Environment Parity

- **Status:** Accepted
- **Related:** [ADR-0003](0003-naming-and-identifiers.md), [ADR-0113](0113-supply-chain-security.md), [ADR-0200](0200-cluster-topology.md), [ADR-0201](0201-gitops.md), [ADR-0202](0202-secrets.md), [ADR-0207](0207-cluster-storage.md), [ADR-0213](0213-deploy-strategy.md), [ADR-0307](0307-outbound-email.md), [ADR-0500](0500-observability.md), [ADR-0600](0600-local-development-loop.md), [ADR-0601](0601-testing-strategy.md), [ADR-0701](0701-product-design-and-discovery.md)
- **Decides:** Every environment deploys the same charts, and the only sanctioned divergence is a values overlay per environment.

## Context

[ADR-0200](0200-cluster-topology.md) commits to parity at the artifact layer. The same charts and manifests apply everywhere, and the distribution differs only in lifecycle. This ADR fixes the boundary: **what may differ between an engineer's laptop and production, and what may never differ.** [ADR-0600](0600-local-development-loop.md) decides how the local tiers are built.

[12-Factor X](https://12factor.net/dev-prod-parity) names three gaps between development and production: time, personnel, and tools. This ADR owns the tools gap.

**Zero gap is a direction, not a state.** A laptop cannot hold production's load, data volume, age, or network. So the promise is narrower: when a change touches an integration point, and the test of that integration point passes locally, the change works in every environment. [ADR-0601](0601-testing-strategy.md) lists the integration points.

What a laptop cannot hold belongs to production. [ADR-0500](0500-observability.md) observes it, and the deploy strategy of [ADR-0213](0213-deploy-strategy.md) limits its damage. This is [testing in production](https://increment.com/testing/i-test-in-production/), as Charity Majors describes it, and [progressive delivery](https://redmonk.com/jgovernor/towards-progressive-delivery/), as James Governor names it. Cindy Sridharan's [Testing in Production, the safe way](https://copyconstruct.medium.com/testing-in-production-the-safe-way-18ca102d0ef1) lists the techniques. Tests move left to the laptop and the PR, as [shift-left testing](https://en.wikipedia.org/wiki/Shift-left_testing) describes. What the laptop cannot hold moves right, to production.

## Decision drivers

1. **The production path is the most-exercised path.** Every other tier must run what production runs. Otherwise the lower tiers validate something that production does not do.
2. **A new environment costs a selection, not a script.**
3. **The divergence surface can be listed.** What may differ is a list, not a judgement for each case.
4. **Drift is visible before it breaks something**, not at the moment an environment diverges in production.

## Considered options

| Option | 3 Divergence expressed as | 1 Exercises the production path elsewhere | 2 Cost of an upstream change | Verdict |
| --- | --- | --- | --- | --- |
| **One chart set, values overlays per environment** | one values file per environment | yes. Every tier renders the same templates | once | **Chosen.** The divergence surface is one file per environment that a diff can show *(reasoned)* |
| Kustomize overlays on a shared base | a base, plus a patch directory per environment | yes | once, plus a new check that each patch still matches the base | A patch matches the base by structure. An upstream change can silently turn a patch into a no-op, and the divergence becomes invisible. [ADR-0201](0201-gitops.md) rejects this templating layer for the same reason |
| Chart forks per environment | separate chart directories | no. Only its own environment exercises each fork | once per fork | Drift is invisible until an environment breaks |
| Chart logic that branches on the environment | `{{ if eq .Values.env "prod" }}` | **no. The production branch is the least-exercised code in the repo** | once, and every branch needs new reasoning | It moves divergence into templates, where it cannot be reviewed as configuration |
| A different stack locally, such as Compose | a parallel definition | no | twice, in two languages | A second definition of the system that drifts silently. The local tier would validate something that production does not run |

Sources:

- [Helm docs, values files](https://helm.sh/docs/chart_template_guide/values_files/), [Kustomize patches](https://kubectl.docs.kubernetes.io/references/kustomize/kustomization/patches/), [Docker Compose](https://docs.docker.com/compose/).

## Decision

### One chart set, values per environment

Every environment deploys the same charts under `infra/helm/platform/*` and `infra/helm/service`. The environments are **local, dev, staging, and prod**. The only sanctioned divergence is a values overlay per environment, and local is a first-class member.

A divergence that a value cannot express is permitted **only** in the inner-loop tier, per [ADR-0600](0600-local-development-loop.md), and never silently. Examples are a host process in place of a chart, or a [fake](https://martinfowler.com/bliki/TestDouble.html) in place of an operator-managed component.

**The contract is the same in every tier.** These are identical everywhere:

- the Kubernetes API
- the service chart
- the service images
- the env contract: `DATABASE_URL`, `TEMPORAL_HOST_PORT`, the OTLP endpoint, and OpenFGA

*Scale* may differ. In the inner loop only, the *implementation behind a contract* may also differ.

### Permitted gaps

A gap, in the sense of 12-Factor X, hides the production path behind it. So every row names the check that covers that path. A gap with no such check is a defect. The rows live in `infra/gitops/parity-gaps.yaml`, and `just lint-parity` fails when a row names a check that does not exist.

<!-- parity-gaps:begin -->

| Concern | Permitted gap | No gap | Covered by |
| --- | --- | --- | --- |
| Kubernetes distribution | Ephemeral locally and persistent when deployed. The inner loop runs no cluster, per [ADR-0600](0600-local-development-loop.md) | the charts and manifests applied, the distribution and its datastore in every cluster tier, and the machine config from the full tier upward | the full tier for the charts, and `just verify` against each deployed environment |
| Edge and identity | the inner loop runs them as host processes, with local addresses | the Kratos and Oathkeeper configuration, the access rules, and the edge middlewares, which the inner loop renders from the charts | `lint-native-versions`, and the e2e suite on the full tier |
| Scale | replicas, storage size, anti-affinity, and HPA | which components the full tier runs | the `perf` suites of [ADR-0601](0601-testing-strategy.md), and the capacity alerts of [ADR-0500](0500-observability.md) |
| Data-tier implementation | inner-loop fakes in place of the real charts | the wire contract, and the Postgres major version | `just test-integration` on the production major version, and the operators of the full tier |
| Object storage placement | in the cluster in non-prod, outside the cluster in prod | the implementation, and the S3 API contract | the quarterly restore rehearsal of [ADR-0207](0207-cluster-storage.md) |
| Outbound mail | the agent in production, and a sink in every environment below it, per [ADR-0307](0307-outbound-email.md) | SMTP submission as the contract that every sender speaks | the `mailpit` e2e journey for the contract. Deliverability has no check below production |
| TLS issuer | a local CA, or `Let's Encrypt` | cert-manager as the mechanism, and certificates that are **verified**, never bypassed | cert-manager in every tier, and the e2e page that a signed-in server component renders through the edge |
| Secret plaintext | throwaway locally, real when deployed | SOPS as the decrypt mechanism | the decrypt in every tier, which runs the production path |
| Domain | `*.localtest.me`, or `*.<env>.<project-domain>` | the routing and edge shape | the e2e suite, which reaches every route through the edge by host name |
| In-cluster resolution of the environment host | a CoreDNS rewrite to Traefik locally, and a host alias to `edge-internal` when deployed | the edge that answers, its routes, and its certificate | `lint-edge-alias`, the alias render in `test-admission`, and the alias check of `just verify` |
| Build mode | the inner loop runs `next dev`. Every cluster tier runs the production build, with a deployment id | the image of the full tier and of every deployed environment | the full-tier e2e on an image built with `SERVICE_VERSION` set, and unit tests of the framework's production behaviour |
| CA delivery | a local pod reads the local CA from the `wildcard-tls` Secret. A deployed pod trusts the public chain of its image | verification stays on in every pod | `lint-pod-storage`, which checks the mount of `ca.crt` in every render, and the e2e page that a signed-in server component renders through the edge |
| Cluster history | local and CI clusters start empty. A deployed cluster upgrades in place, with workloads that exist before each new policy or chart | the end state that the charts and policies declare | `test-admission`, which applies each mutating policy to a rendered workload twice, and `just verify` against the upgraded environment |

<!-- parity-gaps:end -->

The **no gap** column is [12-Factor X](https://12factor.net/dev-prod-parity), made into a list. That factor says a twelve-factor app *resists the urge to use different backing services between development and production*. The **permitted gap** column is the deliberate scope. The factor says nothing about scale. An inner-loop fake behind an identical wire contract is not a different backing service.

### Distribution lifecycle

| Tier | Distribution | Lifecycle |
| --- | --- | --- |
| local inner loop | no cluster: host processes from the flake, per [ADR-0600](0600-local-development-loop.md) | per engineer, started and stopped freely |
| local full tier | as [ADR-0200](0200-cluster-topology.md) decides, from the same machine config, provisioned in containers | per engineer, recreated freely |
| CI e2e and label-gated PR preview | the same as the local full tier | ephemeral, created and destroyed per run |
| dev, staging, prod | as [ADR-0200](0200-cluster-topology.md) decides, provisioned on hosts | persistent |

**Distribution parity is a floor, and the floor is the full tier.** From the full tier upward, the machine config is fixed, and the choice is about lifecycle, not architecture. The inner loop sits below the floor. It runs no cluster. It runs the auth stack and the edge on the configuration that the charts render. It spends its sanctioned divergence on host processes and on the fakes behind a wire contract.

The local full tier and the CI preview tier are the **same configuration**. So work on one is work on the other, and neither is a second chance to catch what the other misses. Deployed environments stay persistent: they survive reboots and hold real storage and backups.

### The ephemeral PR environment

A preview is the full tier from [ADR-0600](0600-local-development-loop.md), brought up in CI against the images of one pull request. It is a lifecycle of a tier that is already decided, not a fourth kind of environment. For this reason it lives here and not in an ADR of its own.

| Concern | Decision |
| --- | --- |
| Trigger | A label on the pull request. The cluster setup costs minutes of runner time, so it is opt-in per PR, not per push, per [ADR-0601](0601-testing-strategy.md) |
| Configuration | the same charts and the same `local` values overlay as the full tier, with images from the PR's build |
| Source | `refs/pull/<n>/head`, which the forge keeps in this repository for every pull request. A fork's branch is not in this repository, so a preview never syncs a branch name |
| Identity | the committed deterministic test identities, never a copy of the data of any deployed environment |
| Lifetime | Destroyed when the run ends or the pull request closes. Nothing survives it, and nothing outside it depends on it |
| Naming | The environment slug comes from the pull request number, per [ADR-0003](0003-naming-and-identifiers.md), so two previews cannot collide |

**A preview holds no real data and no real credential.** It is a throwaway cluster, so it takes the local tier's secret path, not the path of a deployed environment. That path is the committed local age key, per [ADR-0202](0202-secrets.md). An environment that borrowed production data or production secrets to look realistic would be a production system that lives as long as a pull request.

**Previews are not a deployment target.** No preview is promoted, and nothing is released from one. A preview is a test fixture with a URL.

### The design preview

The preview of the full tier is destroyed with its run, so nobody can click through it. A design review needs only the frontend in fixture mode, for as long as the pull request is open. That is the design preview of [ADR-0701](0701-product-design-and-discovery.md). It is not a tier, and the parity rules of this ADR do not apply to it.

| Concern | Decision |
| --- | --- |
| Where | the namespace `design-pr-<n>` in the dev cluster. The dev environment is the only one that runs a design preview |
| What runs | the frontend chart alone, at the design image `design/frontend:pr-<n>-<sha>`. No service or data store of the dev environment is in the namespace. The only secret there is the registry pull credential, per [ADR-0113](0113-supply-chain-security.md#image-registry) |
| Image reference | the commit tag `pr-<n>-<sha>`, because the pull request generator knows the commit and not the digest. Admission verifies the signature and pins the pod to the digest it verified, per [ADR-0113](0113-supply-chain-security.md) |
| Lifetime | Argo CD's pull request generator creates the namespace when the label is on an open pull request. It deletes the namespace when the pull request closes or the label goes |
| Credentials | the generator reads the forge with the read-only credential that Argo CD already clones with, per [ADR-0201](0201-gitops.md). The design preview adds no secret |

**A design preview holds no data at all.** Its pages read committed fixtures, and its pods reach nothing but DNS. So a design preview in the dev cluster does not make dev data reachable from a fork's code.

### Object storage

**Here, parity covers the implementation, not only the API.** One store runs in every environment, and the only difference is placement. It runs in the cluster in non-prod and outside the cluster in production, for the failure-domain reason that [ADR-0200](0200-cluster-topology.md) states.

As values, that difference is the S3 endpoint and whether the in-cluster chart is enabled. CNPG backups target the production bucket. In non-prod they target the in-cluster instance, where a backup is a convenience, not a recovery guarantee.

### Secrets

[ADR-0202](0202-secrets.md) requires one secret mechanism in every environment, and local is no exception. Local uses the same SOPS path, with a committed, well-known **local** age key. The key is safe because it decrypts only throwaway credentials. The decrypt mechanism is identical to production. Only the plaintext differs.

### Outbound mail

**Here, parity covers the contract, not the implementation.** Every sender submits over SMTP in every environment, per [ADR-0307](0307-outbound-email.md). Production points that submission at the mail agent. Every environment below production points the same submission at a sink that has no outbound path.

The implementation differs because of production's defining property: it reaches a real recipient. A non-production environment must not have that property. Object storage above takes the opposite shape. There, implementations differ behind an identical S3 API, so parity must reach the implementation. Two SMTP submission endpoints do not differ in that way, because each one accepts or refuses a message. The part that does differ is deliverability, and it has no local equivalent to test against.

## Consequences

### Positive

- The divergence surface is one values file per environment, and a diff can review it.
- The full tier exercises a chart change before the change reaches a deployed environment.
- New environments are values selections. A new environment is an overlay, not a script.
- The production path is the most-exercised path, because every tier runs it.

### Negative and Risks

- **The inner loop's fakes are a sanctioned parity gap.** The gap is limited to the implementation behind an unchanged wire contract. It is a list, not an argument, and it never extends to the full tier.
- **The full tier is the last tier before a deployed environment.** CI and the preview share its configuration, so nothing examines a divergence carried there. This is why distribution parity starts at the full tier and not one tier higher.
- **A single local node is not a production topology.** The shapes of saturation carry over. The absolute ceilings do not, per [ADR-0601](0601-testing-strategy.md).
- **Non-prod backups are not recovery guarantees.** This ADR states it so that nobody mistakes the in-cluster convenience for one.
- **Local secrets are committed.** This is safe only while the local age key decrypts nothing real. A real credential in a local secret file is a leak, not a shortcut.

## Rules

- Every environment deploys the same charts. The only sanctioned divergence is a values overlay per environment, listed in `infra/gitops/parity-allowlist.txt`. A values key that a deployed overlay carries and the local overlay does not carry is a defect, unless the allowlist names the reason. `(CI: lint-parity)`
- Every tier runs the distribution and datastore that [ADR-0200](0200-cluster-topology.md) decides. From the full tier upward, the machine config is also the same. Such a tier differs from a deployed environment only in lifecycle and in how its nodes are provisioned. The inner loop runs no cluster, per [ADR-0600](0600-local-development-loop.md).
- Chart templates do not branch on the environment name. Outside the inner-loop tier, a difference that a value cannot express is a defect.
- The Kubernetes API, service chart, and service images are identical in every cluster tier. The env contract of a service is identical in every tier.
- Object storage is one implementation in every environment, per [ADR-0207](0207-cluster-storage.md). Production runs it outside the cluster, and no store that holds production data runs on the cluster it serves.
- Outbound mail is one contract in every environment, not one implementation. Production submits through the agent that [ADR-0307](0307-outbound-email.md) decides. Every environment below production submits to a sink with no outbound path.
- Backups are off-cluster and mandatory in production, per [ADR-0207](0207-cluster-storage.md). Non-prod backups are a convenience and are never cited as a recovery guarantee.
- SOPS is the secret mechanism in every environment, including local.
- A PR preview is the full tier at the images of one pull request. It is label-gated, and it is destroyed with the run. Its slug comes from the pull request number.
- A preview uses the local secret path and the committed test identities. The data or credentials of a deployed environment are never copied into one.
- Nothing is promoted or released from a preview.
- A preview syncs `refs/pull/<n>/head`, never a branch name.
- A design preview runs only in the dev cluster, in the namespace `design-pr-<n>`, and only the frontend chart at a `design/` image runs there. It holds no data, and its only secret is the registry pull credential.
- Every row of the permitted-gap table names the check that covers the production path its gap hides, in `infra/gitops/parity-gaps.yaml`. A gap with no check, or a check that does not exist, is a defect. `(CI: lint-parity)`
- cert-manager issues every certificate. A deployed environment uses ACME, and a local cluster uses the local CA. A certificate is verified, never bypassed. `(ref: RFC 8555)`
