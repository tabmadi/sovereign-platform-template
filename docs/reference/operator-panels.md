# Operator Panels

This page lists every web panel that an operator of this project can open, and what gates each one. [ADR-0304](../adr/0304-identity-and-authorization.md) decides the hostnames. [ADR-0500](../adr/0500-observability.md#operator-uis-and-dashboards) decides which panel answers which question.

`<host>` is the environment host. On the local tier it is `dev.localtest.me:8443`. In a deployed environment it is the `envHost` of that environment's values file.

**A project fills in the last table.** The ops tier is the same in every project. The panels outside it belong to the project's own forge and infrastructure.

## The ops tier

One gate covers every panel in this table: an operator session at AAL2, per [ADR-0304](../adr/0304-identity-and-authorization.md). Log in once at `https://<host>/auth/login`, and every panel opens. A panel answers `401` without that session. [break-glass](../guide/break-glass.md) describes the first operator of an environment.

| Panel | URL | Use it to | Runs in |
| --- | --- | --- | --- |
| Grafana | `https://grafana.ops.<host>/` | see whether anything is wrong, and where. The [Registry health](../guide/registry-health.md) dashboard compares the external probe, replicas, node readiness, etcd latency, and host pressure | every environment |
| Argo CD | `https://argocd.ops.<host>/` | see what is deployed, and whether it synced | every environment |
| Hubble UI | `https://hubble.ops.<host>/` | see what talks to what, and which flow the network denies | every environment |
| Headlamp | `https://headlamp.ops.<host>/` | read pods, their descriptions, and their logs | every environment |
| Temporal UI | `https://temporal.ops.<host>/` | read workflow histories and schedules | every environment |
| Admin console | `https://admin.ops.<host>/` | manage users, operators, and product data, per [ADR-0401](../adr/0401-internal-admin.md) | every environment |
| pgweb | `https://pgweb.ops.<host>/` | read the databases. It is read-only | every environment |
| zot console | `https://zot.ops.<host>/` | browse the image catalogue and its tags | every environment |
| SeaweedFS admin | `https://seaweedfs.ops.<host>/` | inspect object storage | non-production |
| Mailpit | `https://mailpit.ops.<host>/` | read the mail that the sink caught | where the environment sinks mail |
| Design preview | `https://design-pr-<n>.ops.<host>/` | click through the design of pull request `<n>`, per [ADR-0701](../adr/0701-product-design-and-discovery.md) | dev only, while the pull request is open and has the `run/design-preview` label. Sign in with your forge account |

The route of a panel exists in every environment. It answers `404` where the panel's chart is off.

## Outside the ops tier

These panels do not use the operator session. Each one has its own login, and [credential-register](credential-register.md) records where that login is kept.

| Panel | URL | Gate |
| --- | --- | --- |
| Registry | `https://registry.<host>/` | the registry's push or pull credential, per [ADR-0113](../adr/0113-supply-chain-security.md#image-registry) |
| Forge | the origin of the project's forge | the forge's own login, per [ADR-0116](../adr/0116-forge-and-pipelines.md) |
| Infrastructure console | the provider's console, or the hypervisor's panel | its own login. It is a break-glass credential |
