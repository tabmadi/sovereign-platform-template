# ADR-0213: Deploy Strategy

- **Status:** Accepted
- **Date:** 2026-12-05
- **Deciders:** Platform team
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0200](0200-cluster-topology.md), [ADR-0201](0201-gitops.md), [ADR-0204](0204-resource-management.md), [ADR-0205](0205-environment-parity.md), [ADR-0206](0206-cluster-networking.md), [ADR-0300](0300-data.md), [ADR-0302](0302-temporal.md), [ADR-0305](0305-edge-auth-and-traffic-policy.md), [ADR-0500](0500-observability.md), [ADR-0502](0502-alerting-and-on-call.md)
- **Decides:** A server rolls to a new version by adding capacity first and draining old pods, and a canary waits for its trigger.

## Context

[ADR-0201](0201-gitops.md) decides how a new version reaches a cluster: a digest pin in git, synced by Argo CD. It does not decide how the pods of the old version hand traffic to the pods of the new one. This ADR decides that step for the server `Deployment` of the shared service chart.

[ADR-0302](0302-temporal.md) owns the worker rollout, and [ADR-0300](0300-data.md) owns schema changes. This ADR covers the request path.

Three facts shape the decision:

- **Two versions always run together during a rollout.** The migration `initContainer` runs in the first new pod, so the old pods serve requests against the new schema.
- **Pod removal and traffic removal are not one event.** When a pod starts to terminate, the endpoint change reaches Traefik and Cilium a moment later. A process that exits at once refuses the requests that arrive in that gap.
- **A pod can be ready and still wrong.** A readiness probe proves that the process serves and its dependencies answer. It does not prove that the new code is correct.

The chart sets no `strategy` on the server `Deployment`, so it gets the Kubernetes defaults. The server exits on `SIGTERM` after `http.Server.Shutdown`, with no drain delay.

Feature flags are a separate concern. They split a release from a deploy inside one version, and [ADR-0400](0400-frontend.md) owns them for the frontend.

## Decision drivers

1. **A routine release fails no request.** The availability SLI of [ADR-0500](0500-observability.md) counts no `5xx` that the release caused.
2. **A version that never becomes ready never takes traffic, and a rollback is one git revert**, per [ADR-0201](0201-gitops.md).
3. **The always-on floor is the budget.** A new controller on the deploy path must remove a failure class, per principles 2 and 4 of [ADR-0000](0000-foundations.md).
4. **It works on the network of record:** Traefik at the edge, Cilium below it, no service mesh, and three nodes, per [ADR-0305](0305-edge-auth-and-traffic-policy.md), [ADR-0206](0206-cluster-networking.md), and [ADR-0200](0200-cluster-topology.md).
5. **The same mechanism runs in every environment**, per principle 8 of [ADR-0000](0000-foundations.md) and [ADR-0205](0205-environment-parity.md).

## Considered options

| Option | 1 No failed request | 2 Bad version gets no traffic, git rollback | 3 Floor cost | 4 Network of record | 5 Same in every environment | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Recreate | no. Every old pod stops before a new pod is ready | yes | none | yes | yes | Rejected on driver 1. It is downtime by design |
| Rolling update with the Kubernetes defaults | no. The termination gap refuses requests, and from four replicas the default `maxUnavailable` removes capacity | yes | none | yes | yes | Rejected on driver 1. It is the state before this ADR |
| **Rolling update that only adds capacity, with a drain delay and a minimum ready time** | **yes. No old pod stops before its replacement is ready, and each old pod drains before it exits** | **yes. A new pod that never turns ready stalls the rollout, and the old pods keep serving** | **none. Kubernetes and the chart only** | **yes** | **yes** | **Chosen** |
| Blue-green with Argo Rollouts | yes | the switch back is instant, but the schema already moved, so it is not a full rollback | a controller, its CRDs, and twice the pods during a release | yes. It switches the Service selector | yes | Rejected on driver 3. Its gain is the instant switch back, and the shared database takes most of that gain away |
| Canary with Argo Rollouts, Traefik weights, and Prometheus analysis | yes, and it also limits the damage of a version that is ready but wrong | yes. Analysis aborts the rollout on its own | a controller, its CRDs, and one analysis template per service | yes. Traefik weighted services need no mesh | no. Dev and staging carry too little traffic for the analysis to see a signal | **Deferred**, on the trigger below. It is the strongest option for a ready but wrong version |
| Canary with Flagger | yes | yes | a controller beside Argo CD | yes. Flagger supports Traefik | no, for the same reason | Rejected on principle 5 of [ADR-0000](0000-foundations.md). Argo Rollouts reports health to the Argo CD that already runs |
| Shadow traffic, mirrored by Traefik | yes. Users never see the new version | not a release. The new version takes no real traffic | none. Traefik mirrors natively | yes | yes | Rejected. A mirrored request still writes rows, starts workflows, and sends mail. Every service has side effects |

Sources:

- Rolling update parameters and their defaults: [Kubernetes docs, Deployment rolling update](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#rolling-update-deployment).
- A terminating pod leaves the endpoints while its containers still run: [Kubernetes docs, pod termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination).
- The `sleep` lifecycle action needs no shell in the image: [Kubernetes docs, container lifecycle hooks](https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/).
- `Shutdown` does not wait for hijacked connections such as WebSockets: [Go docs, `http.Server.Shutdown`](https://pkg.go.dev/net/http#Server.Shutdown).
- Blue-green, canary, analysis, and a `Rollout` that references an existing `Deployment`: [Argo Rollouts docs](https://argo-rollouts.readthedocs.io/en/stable/), [workload reference](https://argo-rollouts.readthedocs.io/en/stable/features/specification/), and [Traefik traffic management](https://argo-rollouts.readthedocs.io/en/stable/features/traffic-management/traefik/).
- Flagger with Traefik: [Flagger docs, Traefik canary](https://docs.flagger.app/tutorials/traefik-progressive-delivery).
- Traefik weighted services and mirroring: [Traefik docs, Kubernetes CRD routing](https://doc.traefik.io/traefik/routing/providers/kubernetes-crd/).

## Decision

### The rollout

The shared chart sets these fields on every server `Deployment`. A values file does not override them.

| Field | Value | Why |
| --- | --- | --- |
| `strategy.type` | `RollingUpdate` | Old and new pods overlap, so serving never stops |
| `maxUnavailable` | `0` | No old pod stops before a new pod is available. Capacity never drops below `replicas` |
| `maxSurge` | `1` | One extra pod per service at a time. It bounds the headroom that a release needs |
| `minReadySeconds` | `10` | A new pod counts as available only after it stays ready for this time. A pod that crashes right after its first ready probe stalls the rollout |
| `progressDeadlineSeconds` | the Kubernetes default | A stalled rollout turns `Degraded` in Argo CD, and the prod promotion gate fails, per [ADR-0201](0201-gitops.md) |

A rollout runs in this order:

1. The first new pod runs the migration `initContainer`, then starts.
2. The new pod passes its deep readiness probe, per [ADR-0500](0500-observability.md), and stays ready for `minReadySeconds`.
3. Kubernetes marks one old pod as terminating. Its endpoint leaves the ready set.
4. Steps 1 to 3 repeat until every pod runs the new version.

### The drain

An old pod leaves in this order:

1. The `preStop` hook runs the native `sleep` action for the drain delay. The pod still serves while Traefik and Cilium remove it.
2. The kubelet sends `SIGTERM`. `http.Server.Shutdown` stops new connections and waits for requests in flight.
3. The process exits before `terminationGracePeriodSeconds` ends.

| Value | Setting |
| --- | --- |
| Drain delay | `10s`. It covers the endpoint change on its way to Traefik and Cilium |
| Shutdown timeout | `10s`, in `cmd/server` of each service |
| `terminationGracePeriodSeconds` | the drain delay plus the shutdown timeout plus a buffer. The chart derives it, the same way as for the worker in [ADR-0302](0302-temporal.md) |

`Shutdown` does not wait for a hijacked connection. A service with WebSockets or other long-lived streams registers a close function with `RegisterOnShutdown`, so each client reconnects to a new pod.

### Two versions at once

Every rollout runs the old and the new version against one schema and one set of peers. So each release is compatible both ways:

- A schema change follows expand, migrate, and contract, per [ADR-0300](0300-data.md).
- An API change keeps old clients working, per [ADR-0303](0303-api-contracts-and-lifecycle.md).
- A workflow change follows the replay rules of [ADR-0302](0302-temporal.md).

### Rollback

A rollback is a git revert of the digest pin, per [ADR-0201](0201-gitops.md). It is a new rolling update with the same guarantees. `kubectl rollout undo` is not used, because Argo CD syncs the cluster back to git.

A version that never becomes ready needs no rollback to protect users. The rollout stalls, and the old pods keep serving until the revert lands.

A version that is ready but wrong reaches every pod. The error-budget burn rules of [ADR-0502](0502-alerting-and-on-call.md) detect it, and a person reverts it. This is the gap that a canary closes.

### Canary: deferred

| Field | Value |
| --- | --- |
| **Trigger** | A postmortem names a release as the cause of an error-budget burn, and the service serves at least 200 requests per minute in prod. Below that rate, a 10 percent canary step sees too few requests in a five-minute analysis to decide |
| **Seam** | Yes. An Argo Rollouts `Rollout` references the existing server `Deployment` through `workloadRef`, and Traefik splits traffic through a `TraefikService` beside the existing `IngressRoute`. The chart structure does not change |
| **Cost if adopted late** | Until then, a ready but wrong version reaches all users, and detection waits on the burn alert. The delay saves one controller and one analysis template per service |

Adoption brings Argo Rollouts, never Flagger. Only prod runs the analysis. Dev and staging run the same `Rollout` with steps and no analysis, so the mechanism stays the same in every environment.

## Consequences

### Positive

- A routine release refuses no request, with no new component.
- A version that fails readiness never takes traffic, so the most common bad release needs no human to protect users.
- Rollback stays one git revert, and Argo CD stays the only actor on the cluster.
- The canary path has a seam, so adoption changes configuration and adds a controller, not a chart redesign.

### Negative and Risks

- **A ready but wrong version reaches every pod.** The burn alert and a revert bound the damage. The deferral trigger records when this cost is too high.
- **Every release needs headroom for one extra pod per service.** The `ResourceQuota` of [ADR-0204](0204-resource-management.md) leaves room for `maxSurge` across the services that roll at once.
- **A rollout is slower.** Each pod adds `minReadySeconds` and the drain delay. This cost is accepted for zero refused requests.
- **Compatibility both ways is a duty of every author.** A schema or API change that breaks the old version fails during the rollout, not after it. CI catches part of it, and review catches the rest.

## Rules

- Every server `Deployment` uses `RollingUpdate` with `maxUnavailable: 0`, `maxSurge: 1`, and `minReadySeconds: 10`, from the shared chart. A values file does not override the strategy.
- No server `Deployment` uses the `Recreate` strategy.
- Every server container has a `preStop` hook with the native `sleep` action for the drain delay. It never uses an `exec` hook, because the image has no shell.
- The chart derives `terminationGracePeriodSeconds` from the drain delay, the server shutdown timeout, and a buffer. It is never set on its own.
- A server finishes `http.Server.Shutdown` inside its shutdown timeout. A server with long-lived connections closes them through `RegisterOnShutdown`.
- Every release is compatible with the version before it: schemas per [ADR-0300](0300-data.md), APIs per [ADR-0303](0303-api-contracts-and-lifecycle.md), and workflows per [ADR-0302](0302-temporal.md).
- A rollback is a git revert of the digest pin. `kubectl rollout undo` is not used.
- A canary release is adopted only on its recorded trigger, with Argo Rollouts and a `Rollout` that references the server `Deployment` through `workloadRef`.
