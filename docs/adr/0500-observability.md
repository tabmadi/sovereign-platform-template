# ADR-0500: Observability

- **Status:** Accepted
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0001](0001-documentation-conventions.md), [ADR-0110](0110-language-and-runtime.md), [ADR-0112](0112-release-and-versioning.md), [ADR-0116](0116-forge-and-pipelines.md), [ADR-0201](0201-gitops.md), [ADR-0206](0206-cluster-networking.md), [ADR-0207](0207-cluster-storage.md), [ADR-0304](0304-identity-and-authorization.md), [ADR-0400](0400-frontend.md), [ADR-0502](0502-alerting-and-on-call.md), [ADR-0600](0600-local-development-loop.md), [ADR-0601](0601-testing-strategy.md)
- **Decides:** Every service sends all four signals to Grafana through one `obs.Init` call, errors group by fingerprint, and each operator UI answers one question.

## Context

A platform team cannot hold a whole fleet in its head. Observability is its only path to diagnose problems across that fleet, per [ADR-0000](0000-foundations.md).

This ADR decides four things:

- which signals
- which backend
- how the signals are collected
- what a service author must do

**Observability depends on zero work per service.** Without it, observability falls behind the fleet and never catches up. A new service does not need a new collector pipeline, a new dashboard, or a new alert.

## Decision drivers

1. **Configuration lives in the repository**, per principle 1 of [ADR-0000](0000-foundations.md). Dashboards and alerts are files that are reviewed and reconciled.
2. **OpenTelemetry first.** Instrumentation is vendor-neutral, so backends stay replaceable.
3. **Pre-wired defaults in shared libraries.** Service code makes one call and gets everything.
4. **Self-host**, per principle 3 of [ADR-0000](0000-foundations.md).
5. **The query language outlives the backend.** Dashboards, alert rules, and engineers' habits all use it. So a proprietary query language is the real lock-in.
6. **Cross-signal correlation.** A log links to its trace, a trace to its profile, and a metric to trace exemplars.

## Considered options

### The backend stack

| Option | 1 Dashboards and alerts as code | 6 Signals covered | 5 Query language | Verdict |
| --- | --- | --- | --- | --- |
| **Grafana stack: Loki, Prometheus, Tempo, Pyroscope** | **JSON and YAML files in git**, reconciled by Argo | all four, and browser RUM through a Faro receiver | PromQL, LogQL, and TraceQL, all portable | **Chosen** *(reasoned)* |
| VictoriaMetrics, VictoriaLogs, VictoriaTraces | files, and Grafana stays the UI | three, with no continuous profiling | **PromQL-compatible**, and MetricsQL | The serious challenger on operational weight. It uses much less resource than Prometheus and Loki at the same retention. It keeps driver 5, because Grafana and PromQL do not change. It loses on completeness. Profiling has no counterpart, so Pyroscope stays and the consolidation is partial. The components also differ in maturity, and the traces backend is the youngest |
| SigNoz | **UI-only click-ops state in ClickHouse** | three, with no continuous profiling | its own | It merges four components into one. Against a fixed operational budget, that is the strongest case any option here makes. It fails driver 1 completely. The same driver rejects Coroot in [Operator UIs and dashboards](#operator-uis-and-dashboards). It also loses continuous profiling and the Faro RUM receiver |
| OpenObserve | **UI-only click-ops state** | three | its own | The same failure as SigNoz on driver 1, and a query language that is not portable |
| Elastic stack | index templates and dashboards can be exported, but the working source of truth is the UI | three | its own | It is heavier to operate than the whole Grafana stack. Its query language is the one that does not travel. Elasticsearch has offered AGPL-3.0 again since 2024, so the licence is no longer the objection |
| One vendor's managed platform | not applicable | all | proprietary | Excluded by driver 4 |

Sources:

- [Grafana, provisioning](https://grafana.com/docs/grafana/latest/administration/provisioning/), [Loki](https://grafana.com/docs/loki/latest/), [Tempo](https://grafana.com/docs/tempo/latest/), [Pyroscope](https://grafana.com/docs/pyroscope/latest/), [SigNoz](https://signoz.io/docs/), [OpenObserve](https://openobserve.ai/docs/), [Coroot](https://docs.coroot.com/).

### Component substitutions inside the stack

The table above chose a stack. Each member was also compared with the strongest single-signal alternative. A stack that is right as a whole can still carry one wrong component.

| Component | Alternative | Verdict |
| --- | --- | --- |
| Grafana | [Perses](https://www.cncf.io/projects/perses/) | Dashboards as code is its native model, not a convention. That is the one place where an option beats Grafana on driver 1. It replaces only the UI. Hubble, CNPG, and k6 all publish Grafana dashboards, so adopting it splits the dashboard surface until its plugin ecosystem covers them. CNCF Sandbox |
| Grafana | Kibana | The UI of the Elastic stack above. It does not read the other three signals |
| Prometheus | [InfluxDB 3 Core](https://www.influxdata.com/blog/influxdb3-open-source-public-alpha-jan-27/) | Its query range has a cap of 432 Parquet files, which is about 72 hours. Enterprise lifts the cap. An SLO window is 30 days |
| Tempo | Jaeger | It needs Cassandra, Elasticsearch, or OpenSearch behind it. Tempo uses an object store, which this platform runs anyway, per [ADR-0207](0207-cluster-storage.md) |
| Tempo | Zipkin | A JVM on the floor, which [ADR-0110](0110-language-and-runtime.md) bars, behind a second datastore |
| Pyroscope | [Parca](https://github.com/parca-dev/parca) | Its own UI next to Grafana's. Continuous profiling pays off here because a profile opens from the trace that led to it. That join is Grafana's |

### The collection tier

| Option | Added workloads | 6 Enrichment with pod metadata | Verdict |
| --- | --- | --- | --- |
| **OTel Collector as a DaemonSet** | one per node | at the node, from the kubelet | **Chosen.** Every service emits to `localhost:4317`. So the destination is a collector concern, not an application concern *(reasoned)* |
| DaemonSet and a gateway Deployment | one per node, and a tier | as above | The right shape once spans must be held to sample on outcome. It is the deferral below, and adding it changes no service |
| A gateway Deployment only | one tier | **no.** The collector is off-node, so the workload must send pod attributes | Every service then owns resource-attribute correctness. Driver 3 removes that |
| Grafana Alloy for everything | one per node | yes | It already runs for `pprof` scraping, and it is a Grafana distribution of the same collector. Using it for OTLP too trades the vendor-neutral collector for a vendor's build, against driver 2 |
| Vector | one per node | yes for logs | Good at logs, but not an OTLP-native path for traces or profiles. So it covers one signal of four |
| Direct from SDK to backend | none | in each service | Every service learns every backend's address and protocol. A backend change becomes a fleet-wide redeploy |

Sources:

- [OTel Collector, k8sattributes processor](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/main/processor/k8sattributesprocessor), [Grafana Alloy](https://grafana.com/docs/alloy/latest/).

The deciding property is the same one that decided identity in [ADR-0304](0304-identity-and-authorization.md) and the operator UIs: **a component whose configuration lives in its own database is invisible to review and to Argo.** Applying that to observability and not to identity, or the reverse, would be the inconsistency.

## Decision

### All four signals, instrumented on day one

The four signals are logs, metrics, traces, and continuous profiles. Every service has all four from creation. Partial instrumentation leads to knowledge that only one team has, such as metrics here and traces there. The per-service cost principle cannot absorb that.

### Instrumentation: one call

`libs/go/observability/` wires every signal:

```go
func main() {
    shutdown, err := obs.Init(ctx, obs.Config{ServiceName: "payment"})
    if err != nil { log.Fatal(err) }
    defer shutdown(ctx)
}
```

`obs.Init` does six things in order:

1. Reads `OTEL_*` environment variables. There are no service-specific flags.
2. Configures the global tracer, meter, and logger providers with OTLP exporters that point at the node-local collector.
3. Configures `slog` with an OTel-aware handler that **attaches `trace_id` and `span_id` from the context automatically**.
4. Registers `pprof` endpoints on the admin port, so any profiler or a human reaches a live process.
5. Serves `/livez` and `/readyz` on the admin port.
6. Returns a shutdown function that flushes all signals.

**Liveness never checks dependencies.** So a short dependency failure takes the pod out of Service rotation through `/readyz`, **without** a restart. The shared dependency wiring registers its own checks. So each service gets only the checks for the dependencies it opens, with no per-service code. Servers probe both endpoints. Workers probe liveness only.

Service authors never touch the OTel SDK. Custom spans and counters go through `obs` helpers.

**Pre-wired middleware**, which the service template imports automatically:

| Package | Wraps | Emits |
| --- | --- | --- |
| `libs/go/httpmw/` | HTTP server and client | trace span, RED metrics, structured access log |
| `libs/go/dbmw/` | the `pgx` tracer | a span per query, statement metrics |
| `libs/go/temporalmw/` | Temporal client and worker interceptors | workflow and activity spans, duration metrics |
| `libs/go/authmw/` | identity-header reading | authz-failure metrics, user and org attributes on the active span |

**What a service author adds** beyond the defaults:

- log messages with business meaning
- custom RED metrics for business KPIs
- custom spans, only where the middleware does not already cover a slow operation

### Backend

| Component | Role | Storage |
| --- | --- | --- |
| Loki | logs | monolithic mode, backed by the external bucket |
| Tempo | traces | monolithic mode, backed by the external bucket |
| Prometheus | metrics | single binary, local TSDB, native OTLP ingest, and no object-storage dependency |
| Pyroscope | profiles | monolithic mode, with its blocks in the external bucket and their index on a local volume |
| Grafana | one UI for all signals, with cross-signal navigation | none |

**The registry has an external probe.** A blackbox exporter on a machine outside the workload cluster checks TLS and the expected response of the registry. `otel-cluster` scrapes the exporter and sends the result over OTLP, so Prometheus still scrapes nothing. A failed scrape is unknown, and it is not a failed probe. The blackbox exporter beats `curl in a scheduled job`, which keeps no metric history, and `a hosted uptime service`, which puts a vendor in the incident path. The exporter takes a login, so a caller without the credential cannot start a probe. The probe is off until a project sets its exporter and targets.

**etcd latency stays on the private network.** etcd metrics have no authentication, and a control-plane node can have a public interface. So each member binds its metrics port to its own private address, through a per-node Talos patch. `otel-cluster` scrapes WAL fsync and backend commit histograms from the addresses in `etcdMetrics.addresses`, with no host network. A clusterwide Cilium deny keeps that port for `otel-cluster`, also in a namespace with no baseline policy. A machine on the private network is outside that rule.

Sizing: every environment runs one replica of each backend and of Grafana. A project that needs failure tolerance raises Loki, Tempo, and Grafana in its own production overlay. Prometheus stays single, because its HA path is the Mimir swap, not a replica count.

**Mimir is the deferred metrics store of the Scale tier.** It beats Thanos and Cortex because its query API is Prometheus's, without a sidecar or a query layer in front. It beats a VictoriaMetrics cluster because that cluster changes the query dialect of the dashboards and alert rules.

| Field | Value |
| --- | --- |
| **Trigger** | Prometheus's active-series count crosses the paging threshold below and more memory is no longer the cheap answer. Or a retention obligation needs more than one local TSDB holds |
| **Extension point** | ✓ Prometheus-compatible: the same query API, dashboards, and alert rules. The change is storage configuration, and no instrumentation moves |
| **Cost if adopted late** | the series that forced the change are already dropped, or the TSDB is already trimmed. So the history the migration was meant to keep is already lost |

Loki and Tempo have the same extension point into their own microservices modes. Object storage already holds the data, so the split is a values change, not a data migration.

### Collection: one collector tier

The OTel Collector runs as a **DaemonSet** on every node. Services send OTLP to `localhost:4317`. The agent does these steps:

- batches the data
- enriches it with Kubernetes resource attributes
- applies head sampling
- enforces resource limits
- exports directly to the backends

There is no gateway deployment.

**Tail sampling is deferred.**

| Field | Value |
| --- | --- |
| **Trigger** | a latency investigation fails twice because head sampling discarded the slow traces |
| **Extension point** | ✓ services only emit to `localhost:4317`. So the gateway tier is a deploy and a collector config change, and no service changes |
| **Cost if adopted late** | nothing structural. The investigations that caused it are already over, and tail sampling cannot recover a span that was never kept |

**Logs take a separate path.** Services write structured JSON to **stdout**. The agent reads the pod log files, parses them, attaches attributes, and forwards them. Because logs go to stdout first, they survive even when the OTel SDK fails to start. That is [12-Factor XI](https://12factor.net/logs): the service writes an event stream and never handles routing or storage. The collector is the router.

**Browser telemetry** comes from the frontend's Faro agent, per [ADR-0400](0400-frontend.md). It enters through a `faro` receiver on the same collector. A Traefik route feeds that receiver, on a vendor-neutral path that names the concern and not the agent. The receiver emits web traces and RUM events into the same pipelines. So browser and service signals share backends and trace ids.

### Continuous profiling

`obs.Init` already registers pprof endpoints, so every Go service can be profiled at zero cost. An **Alloy** agent scrapes those endpoints and pushes to **Pyroscope**. Grafana shows the result as the flame-graph panel on the service-detail dashboard, per [Operator UIs and dashboards](#operator-uis-and-dashboards). So profiles sit in the same pane as the signals that led to them.

An eBPF node-agent profiler was an option with zero instrumentation. It was rejected together with its whole suite, per [Operator UIs and dashboards](#operator-uis-and-dashboards). The pprof endpoints already exist. So scraping them adds no instrumentation cost and keeps profiles in the same backend family.

### Conventions

| Concern | Rule |
| --- | --- |
| Log format | structured JSON to stdout. `fmt.Println` for diagnostics is not used |
| Log levels | `DEBUG` off in production, `INFO` for lifecycle, `WARN` for recoverable abnormal states, `ERROR` for failed operations. `FATAL` and `PANIC` only at startup |
| Trace context | W3C `traceparent` across HTTP and Temporal. Traefik and Oathkeeper keep it at the edge |
| Resource attributes | set once by `obs.Init`. They are the service name, the version and build SHA from the baked-in build info, the namespace, and the environment. [ADR-0112](0112-release-and-versioning.md) sets the build info |
| Metric naming | OTel semantic conventions where they exist, and `<service>_<noun>_<unit>_<type>` where they do not |
| HTTP RED | the stable semantic-convention histogram. No parallel custom duration metric is recorded, and dashboards query only the stable name |
| Workload CPU and memory | the collector's `kubeletstats` receiver, so **every pod appears even when idle**. Pushed signals exist only under live traffic, and that difference is expected |
| PII | never in logs, metrics, traces, or profiles |
| Sampling | head sampling at 100% for errors and 5% for healthy traces, configured centrally. Local development sets healthy traces to 100%, so a developer sees the request they made. Service authors do not set rates |

### Cardinality discipline

High-cardinality labels destroy a metrics store. There are three layers of defence:

1. **API-level enforcement.** The `obs` metric helpers take an allow-listed label set. They do not expose arbitrary attributes. A platform component has no such helper, so its scrape job can keep only the metrics that a dashboard or an alert reads. Temporal needs this list, because it publishes tens of thousands of series.
2. **Live alerts.** The TSDB series count feeds an alert. It warns at 70% of the active-series ceiling and pages at 90%. Service-level alerts fire when a single metric grows past its budget.
3. **Quarterly audit.** A Temporal `Schedule` opens a tracking issue with the top series counts per service.

### Service level objectives

An SLO is a definition, not a component. This ADR decides it for two reasons. The SLIs are signals that this ADR already requires. Three other decisions also assume a definition exists:

- the SLO tiles of [Operator UIs and dashboards](#operator-uis-and-dashboards)
- the error budgets of [ADR-0502](0502-alerting-and-on-call.md)
- the load thresholds of [ADR-0601](0601-testing-strategy.md)

**Every service declares two SLIs, and both come from the stable RED histogram.** There is no new instrumentation, and no second source of truth for what `up` means:

| SLI | Expression | Good event |
| --- | --- | --- |
| **Availability** | request count by status class | a response that is not `5xx`. A `4xx` is the caller's fault and does not spend the budget |
| **Latency** | the duration histogram's cumulative buckets | a request that completes under the service's declared threshold |

| Field | Value |
| --- | --- |
| Where declared | `slo.yaml` next to the service's dashboard and alert defaults, inherited from `services/_template/` |
| Window | 30 days, rolling. A calendar month resets the budget on a date and not on a fault |
| Scope | the service's own request path. A dependency's failure also spends the dependant's budget, because the user experienced it |
| Excluded | anything without a live caller: `/livez`, `/readyz`, and the admin port |

**The objective is a per-project number. The platform states its ceiling, not its value.** A target is a claim about response, so the floor's detection latency limits it. An objective tighter than the time to notice a fault is a number nobody can meet. [`docs/reference/detection-latency.md`](../reference/detection-latency.md) holds that composition per failure class. The escalation trigger of [ADR-0502](0502-alerting-and-on-call.md) raises the ceiling.

So the platform ships the **mechanism and the default thresholds**, and it does not ship the objective. An inherited number is a number nobody chose. Nobody spends an error budget that nobody chose. They ignore it.

### Dashboards and alerts as code

| Artefact | Source | Delivery |
| --- | --- | --- |
| Dashboards | JSON at `infra/observability/dashboards/` | a ConfigMap mounted by Grafana's file provisioner |
| Alerts | native Prometheus rule files at `infra/observability/alerts/` | a ConfigMap mounted into Prometheus |

Routing, grouping, and silencing belong to **Alertmanager**, as decided in [ADR-0502](0502-alerting-and-on-call.md). Alerts evaluate here, from these files. They are never authored as Grafana-managed rules.

Per-service defaults ship in `services/_template/`: a default dashboard and a default alert set, inherited by name convention.

### Local development

Observability runs in the full tier, per [ADR-0600](0600-local-development-loop.md). It uses the same chart as every environment, at a single replica. So the test covers the backend wiring itself, not only the export from the service. The inner loop has no collector.

Service code is the same locally and in production. The same `obs.Init` works against either. When neither runs, the exporter has no collector to reach.

**Browser RUM needs a fake locally**, because the dev server runs on the host with no edge in front of it. A dev-only route handler does three things:

- it forwards beacons to a port-forwarded collector when one is configured
- it returns `204` when none is configured, so the console gets no spam
- it returns `404` in production, because in the cluster Traefik owns that path, not the frontend pod

## Consequences

### Positive

- Zero observability work per service. `services/_template/` is the contract, and a service that follows it is fully observable.
- One UI, four signals, and deep correlation.
- OTel first keeps the backend replaceable.
- Logging to stdout first handles failure modes by default.
- Dashboards and alerts are reviewed like code.

### Negative and Risks

- **The backend has a real operational cost**, even in monolithic mode. Each backend stays a system with its own runbook. The mitigations are single-binary deployments, bucket durability, a local TSDB with no dependencies for metrics, and single replicas in non-prod.
- **Cardinality discipline depends on three layers of defence.** None of them is enough alone.
- **No tail sampling by default.** Head sampling can drop a slow trace whose siblings looked healthy. This is accepted, and the gateway extension point is documented.
- **Profiling scrapes first-party services only.** Third-party components without pprof endpoints are not profiled. Metrics and logs cover their health.
- **Alerts route, but nothing pages.** [ADR-0502](0502-alerting-and-on-call.md) ships the routing tree and leaves escalation as a recorded concession. So an overnight incident is found in the morning.

## Operator UIs and dashboards

### Context

The sections above pin the Grafana backend for all four signals. Above that backend, an operator in an incident asks four questions. Each question needs a surface that owns it:

| Question | Owning surface |
| --- | --- |
| Whether anything is wrong now, and where | Grafana |
| What talks to what, and whether the network denies a flow | Hubble UI |
| Which pods exist, their descriptions, and their logs | Headlamp |
| What is deployed, and whether it synced | Argo CD, per [ADR-0201](0201-gitops.md) |

Cilium already runs the Hubble agent and relay as the audit surface for the default-deny NetworkPolicy posture, per [ADR-0206](0206-cluster-networking.md). So a live flow graph exists in the cluster, and only its UI is an open question.

Without a stated dashboard structure, a growing dashboard set leads to two failures: one mega-dashboard that nobody reads, and sprawl that nobody owns.

### Decision drivers

Driver 1 of this ADR holds here: dashboards are code. Four more apply:

1. **One pane of glass.** Two tools that seem to own the same signals are an operational cost, not redundancy.
2. **Bounded footprint**, per principle 2 of [ADR-0000](0000-foundations.md). The platform pays for signal, not for stacks.
3. **The landing page answers one question in seconds**, without a scan of a table.
4. **No UI mutates desired state.** A debug surface is not a control surface.

### Considered options

#### Application-observability suite

| Option | 1 Service map | Dashboards as code, driver 1 above | 2 Footprint | Verdict |
| --- | --- | --- | --- | --- |
| **Grafana stack and bundled Hubble UI** | Hubble UI, live | JSON in git | zero added, because both already run | **Chosen** *(reasoned)* |
| [Coroot Community Edition](https://github.com/coroot/coroot/blob/main/LICENSE), Apache-2.0 | keyed by Deployment, with no name collapse | **UI-only click-ops state in ClickHouse**. It is not in git, not reviewable, and invisible to Argo | five always-on components and ClickHouse | Rejected. It fails driver 1 above completely and duplicates most of the Grafana stack. CE also has no SSO or RBAC and about 7 days of retention. It needs tracefs and debugfs mounts. It has no stable query API for the acceptance test of [ADR-0601](0601-testing-strategy.md). Its eBPF extras cover uninstrumented workloads, and instrumented services already give more through OTLP |
| Cisco Isovalent Enterprise Hubble | maintained, with no collapse defect | not applicable | not applicable | Commercial, per principle 3 of [ADR-0000](0000-foundations.md) |
| No map at all | the `hubble` CLI answers only point queries | not applicable | zero | The UI is free once Hubble runs |

Sources:

- [Grafana](https://grafana.com/docs/grafana/latest/), [Hubble UI](https://github.com/cilium/hubble-ui), [Headlamp](https://headlamp.dev/docs/latest/), [Kiali](https://kiali.io/docs/).

#### Service-map data source inside Grafana

Both candidate feeds fail by structure, so no Grafana service-map dashboard is built.

| Feed | Failure | Consequence |
| --- | --- | --- |
| Tempo `metrics-generator` `service_graphs` | An edge appears only when both sides of a `CLIENT` and `SERVER` span pair land in one instance. Measured: about 1 edge | The generator, Prometheus's `--web.enable-remote-write-receiver`, and a NetworkPolicy rule from Tempo to Prometheus stay undeployed |
| Hubble `flow` metric | With `sourceContext=workload`, the client side of most intra-cluster flows resolves to an empty label. Measured: 82 of 391 series with an empty source, and zero edges from platform to platform | A Node Graph collapses into one unnamed hub. The `flow` metric stays off |

#### Kubernetes debug UI

| Option | Shared web origin | Verdict |
| --- | --- | --- |
| **[Headlamp](https://headlamp.dev/)**, CNCF Sandbox, Apache-2.0 | yes, aware of OIDC and headers | **Chosen.** It is one in-cluster deployment, and it fits the existing ops-origin pattern *(documented)* |
| k9s | no, it is a TUI | No shared origin and no edge gating. An engineer with cluster credentials already uses it. That is the point: this row is about the operator who has no credentials |
| Lens, or its OpenLens build | no, it is a desktop application | An install and credentials per workstation. So access comes from handing out kubeconfigs, not from an edge session |
| Skooner | yes | A lighter in-cluster dashboard. It uses a service-account token model, not forward-auth, and has fewer maintainers than the chosen option |
| Kubernetes Dashboard | yes | Its token-handling design and its CVE history are unwanted on an ops origin |
| `kubectl` alone, the baseline | no | Cluster credentials on a workstation answer every question that Headlamp answers. That is the distribution problem: one credential per workstation, not one origin behind the edge, per [ADR-0304](0304-identity-and-authorization.md) |

### Decision

#### Grafana owns application observability

Dashboards form a funnel of three levels: a drill-down from a verdict to a cause. Each level answers one question and links down. The top applies the [four golden signals](https://sre.google/sre-book/monitoring-distributed-systems/) of Google SRE. The resource levels apply Brendan Gregg's [USE method](https://www.brendangregg.com/usemethod.html). All are JSON under `infra/observability/dashboards/`.

| Level | Dashboard | Question | Home |
| --- | --- | --- | --- |
| L1 | **Overview**, `overview.json` | Whether anything is wrong now, and where | **yes** |
| L1.5 | **Applications**, `applications.json` | What runs, and how big or busy each workload is | |
| L2 | **Service detail**, `service-detail.json` | Which symptom this service shows: SLO, RED, resources, logs, traces, profiles | |
| L2 | **Errors**, `errors.json` | Which fault fails, how often, and whether it is new | |
| L3 | **Platform components**, `platform-components.json` | Whether a stateful dependency is the cause | |
| L3 | **Network: policy denials**, `hubble-drops.json` | Whether a NetworkPolicy blocks a flow | |
| L3 | **Registry health**, `registry-health.json` | Whether the public registry path, its replicas, node readiness, or etcd latency is the cause | |
| L3 | **Site hosts**, `site-hosts.json` | Whether the hypervisor host, the forge, or the runner runs out of disk or memory | |

**Overview's contract: every panel turns red or links down a level.** It has no deep-dive timeseries. The rows are in this order:

1. **Cluster capacity**: node CPU, memory, and free disk. Committed CPU and memory requests. Used pod slots.
2. Firing Prometheus alerts: a count and a table, from `ALERTS`.
3. Cluster-wide golden signals: total requests per second, 5xx percentage, p95.
4. Per-service SLO table: the SLIs and window of [Service level objectives](#service-level-objectives). The expressions match the Service detail SLO tiles, and each row links to it.
5. One-line platform-dependency stats for Postgres, Temporal, and policy drops, with links to their L3 dashboards.

Capacity sits above the alert count. This is the one exception to the rule that the verdict comes first. Capacity is the only *leading* row, and that earns it the position. Exhausted disk, memory, or schedulable capacity is still actionable, but a firing alert is already the incident. Capacity also has no other home, because every other panel is per service or per dependency.

The row shows both ceilings, because they are different failures. Committed requests predict that the scheduler refuses the next pod. Real usage predicts that the kernel kills a container. Either can happen while the other looks healthy.

**Applications** is the workload directory, one click below Overview. kubeletstats drives it, so idle and non-HTTP pods appear. The SLO table depends on HTTP traffic and does not guarantee this.

A new panel states its place. It changes the L1 verdict, or it describes one service at L2, or one dependency at L3. A question that fits none of the three is a Grafana Explore query, not a committed dashboard. The exception is planned work, which is not triage: `load-test.json` reads a k6 run, and `supply-chain.json` reads builds and the image inventory. Each such dashboard names its question and says that it is outside the funnel.

#### Hubble UI owns the service map

Hubble UI is served at `hubble.ops.<host>` behind the ops forward-auth. That requires the operator claim and AAL2, with `dashboard:hubble#view` as the optional per-tool refinement, per [ADR-0304](0304-identity-and-authorization.md). `hubble.ui.enabled=true` in the Cilium values sets it up at the origin root, because its React Router cannot run under a path prefix. It reads the relay's live flow stream. It owns interactive drop investigation: `verdict=DROPPED` and the reason, live.

Two defects are accepted:

- **It collapses workloads that share `app.kubernetes.io/name` into one card.** All Temporal roles show as one `temporal` node. This is cosmetic. The map serves topology, and per-workload detail belongs to Grafana, where `k8s_deployment_name` separates the roles.
- **Upstream releases are slow.** This is accepted against the liveness criterion. It is a read-only viewer over data already collected, so abandonment costs the view and not the data. Under principle 4 of [ADR-0000](0000-foundations.md), that is a low exit cost. The flows stay readable through the Hubble CLI and the drop metrics in Grafana.

#### Headlamp owns pod-level debugging

Headlamp is served at `headlamp.ops.<host>` behind the same ops forward-auth. The optional per-tool grant is `dashboard:headlamp#view`.

Headlamp is bound to the built-in **`view` ClusterRole**. It allows list, get, watch, describe, and pod-log tailing. `view` grants no `create` verbs, so there is **no exec and no port-forward**, and it **cannot read `Secret` objects**. It is a debugging surface, not a control surface. It does not create, edit, or delete reconciled resources. Desired-state changes go through git and Argo CD.

A project that wants interactive exec or port-forward swaps `view` for a custom role with those verbs. It accepts the wider surface knowingly. A project that wants tighter limits narrows the role further, for example by dropping `pods/log`.

#### Metric split between live and historical

`hubble_drop_total` is on for two things a live UI cannot do:

- **history**, in the `hubble-drops` dashboard
- **alerting**, through `PolicyDropsDetected` on `rate(hubble_drop_total{reason="POLICY_DENIED"}[5m])` in `infra/observability/alerts/policy-drops.yaml`

There are no per-service drop panels, because live investigation belongs to Hubble UI. The `flow`, `tcp`, `http`, and `dns` Hubble metrics stay off.

#### Triage path

1. **Grafana `overview`**: whether anything is wrong, and which service or component.
2. **Service detail**: which symptom.
3. **Platform components**, **policy denials**, logs, traces: the cause.
4. **Hubble UI**: what talks to what, and whether the network denies a flow now.
5. **Headlamp**: which pods exist, and what they report.

### Consequences

#### Positive

- One stack to operate and one place to look first. There is no second observability suite to patch, store data for, or reconcile.
- Operators land on a verdict, not on a table.
- The map and the debug UI cost nothing extra. Hubble already runs for the audit surface, and Headlamp is one deployment on the existing ops-origin pattern.
- Because UIs are read-only by default, no UI becomes a control plane that bypasses GitOps.

#### Negative and Risks

- Idle event-driven services show empty RED panels until traffic arrives. kubeletstats rows are always present.
- `view` blocks secrets, exec, and port-forward. But log tailing still shows any sensitive value an application logs. Pod specs and ConfigMaps also show inline env literals. Access requires the operator claim and AAL2.
- Headlamp is one more always-on component to patch in every environment. It is accepted as Core operational surface. A project removes it with `enabled: false` in the env overlay.

## Error tracking

### Context

Errors already reach the backends, per [ADR-0400](0400-frontend.md) and the sections above:

- Services emit `ERROR`-level structured logs into Loki.
- Failing requests go into Tempo, head-sampled at full rate.
- The frontend's Faro agent forwards JS errors through the same collector.

Finding an error is solved.

No component covers what a dedicated error tracker sells:

| Capability | Covered by the floor |
| --- | --- |
| Find an error, with its trace and logs | yes |
| Collapse repeat occurrences of one fault into one entry | no |
| Notice a fault never seen before | no |
| Know which release introduced it, and that a fixed one returned | no |
| Readable frames from minified frontend code | no |
| Assign, resolve, and reopen an issue | no, **and not wanted** |

The last row sets the shape of this decision. Issue lifecycle is a workflow product, and this platform does not want one. Triage lives in the forge's issues, per [ADR-0116](0116-forge-and-pipelines.md). A second place to mark work done is a second backlog. What remains worth having is **grouping** and **novelty detection**. Both are properties of the telemetry, not of a workflow.

### Decision drivers

Drivers 6 and 4 of this ADR hold here: an error must reach its trace, its logs, and its profile, and the platform hosts its own telemetry. The cardinality rules above hold too, because grouping keys have no bound by nature. Three more apply:

1. **One primitive per concern**, per principle 5 of [ADR-0000](0000-foundations.md). A tracker adds a second SDK, a second agent in the browser, and a second ingest path for telemetry that the collector already carries.
2. **The always-on floor is the budget**, per principle 2. A component joins Core only when nothing on the floor covers its concern.
3. **Operational sovereignty**, per principle 3. Stack traces and error messages are some of the most sensitive telemetry a platform emits.

### Considered options

| Option | 2 Added always-on components | Correlation with traces and logs, driver 6 above | Licence | Verdict |
| --- | --- | --- | --- | --- |
| **OTel `exception.*` records in the existing backends** | **none** | native: the same collector, the same trace ids, the same Grafana | none | **Chosen.** It gives grouping and novelty at no floor cost *(reasoned)* |
| **GlitchTip** | Django app, Postgres, Redis | a copied trace id, by hand | MIT | The strongest self-hosted tracker for this platform's size. It is Sentry-SDK-compatible, so the ingest protocol is an exit. **Deferred to the Scale tier**, not rejected. The trigger is below |
| Sentry, [self-hosted](https://develop.sentry.dev/self-hosted/) | Kafka, ClickHouse, Snuba, Relay, Redis, Postgres, and several worker classes | the same island | **BUSL or FSL, not OSI open source** | Rejected for two reasons. It brings a datastore fleet and a message bus to the floor for one concern. Its licence also makes it a governance dependency, not a component we own. Upstream supports Compose. Kubernetes has only a community chart |
| Highlight.io | ClickHouse and its own services | the same island | Apache-2.0 | Open and capable, with session replay. It is a second observability platform next to the Grafana stack. The backend table above already refused that consolidation when it rejected SigNoz |
| [Bugsink](https://github.com/bugsink/bugsink) | one service and its database | a copied trace id, by hand | Polyform Shield: source-available, non-compete | The same shape as the row above, with a smaller footprint. Its licence is recorded, and it does not disqualify the tool, per principle 4. GlitchTip is MIT and has the longer operating history. That is the whole difference |
| Sentry SaaS, Bugsnag, Rollbar | none | the same island | proprietary | Fails principle 3, and stack traces are the payload most likely to carry user data. It would join the swap list of [ADR-0000](0000-foundations.md), not the floor |
| Do nothing | none | native | none | The baseline. Errors stay findable but cannot be grouped. A fault that fires all the time looks the same as a fault that fired once |

Sources:

- [Sentry self-hosted](https://develop.sentry.dev/self-hosted/), [GlitchTip](https://glitchtip.com/documentation), [OpenTelemetry, exceptions](https://opentelemetry.io/docs/specs/semconv/exceptions/).

**The two open trackers lose to a design, not to a rival product.** GlitchTip and Highlight are both good at their work, and weight is not the whole objection.

An error tracker owns a *second copy* of telemetry that the collector already carries. The step from an exception to the trace that produced it becomes a copy-paste between two systems. This ADR spent components to avoid signal islands. Adding one back to gain grouping reverses that trade.

### Decision

**Errors are OpenTelemetry data, not a separate product.**

| Concern | Decision |
| --- | --- |
| Recording | a failure is recorded as an OTel exception with `exception.type`, `exception.message`, and `exception.stacktrace`. It goes on the active span and into a log record. `libs/go/observability` and the frontend wiring do this. Service authors do not write it by hand |
| Grouping | services compute a stable **`error.fingerprint`**. It is a hash over the exception type and the top application frames. Line numbers, addresses, and vendor frames are excluded, so a cosmetic edit does not create a new fault |
| Cardinality | `error.fingerprint` is **log structured metadata and a span attribute only**. It is never a Loki stream label and never a metric label, per [Cardinality discipline](#cardinality-discipline) |
| Counting | one bounded metric, `errors_total{service, kind}`. `kind` is a small closed enumeration that the `obs` helpers own. The fingerprint is not on this metric |
| Release attribution | every record carries the image tag and commit that [ADR-0112](0112-release-and-versioning.md) already stamps. So the deploy that introduced an error is a filter |
| Frontend frames | source maps are kept as build artefacts per release and are **not** shipped to the browser. Symbolication is a deliberate step against the stored map, not an always-on service |
| Alerting | rate and burst alerts on `errors_total` route through [ADR-0502](0502-alerting-and-on-call.md). A dashboard groups by fingerprint over the log store |
| Triage | the forge's issues, per [ADR-0116](0116-forge-and-pipelines.md). Nothing else tracks state on an error |

**Error messages carry no interpolated user data.** This is the same rule as for structured logging, per [ADR-0001](0001-documentation-conventions.md): context is attributes. A stack trace is exported telemetry. An interpolated identifier in a message is PII that no downstream redaction layer can find.

#### Novelty detection is the weak edge

Grouping by fingerprint is a query. Knowing that a fingerprint is new is state, and the floor holds no store for it.

The Errors dashboard compares the current window's fingerprints with the previous window, and shows the set difference. A person reads it: no alert fires on a new fault. The rate and burst alerts fire only when a fault is frequent. So a new fault that stays rare waits until someone opens the dashboard. It also misses a fault that appeared and stopped inside the window. That guarantee is narrower than a tracker's persistent fingerprint store, not equal to it.

#### GlitchTip is deferred to the Scale tier

| Field | Value |
| --- | --- |
| **Trigger** | fingerprint triage becomes routine work, not incident work, such as a recurring session to group errors by hand. Or the window comparison above misses a fault that reached a customer |
| **Extension point** | ✓ GlitchTip ingests the Sentry envelope protocol, and the collector can fan out to a second exporter. Adopting it adds a destination. It does not change how services record errors |
| **Cost if adopted late** | triage stays manual, and novelty stays bound to the window. Nothing needs new instrumentation, because the services already emit the `exception.*` records that GlitchTip needs |

The extension point is real and the cost of waiting has a bound. So this is a deferral, not a bet.

#### What would change this decision

| Change | Effect |
| --- | --- |
| Errors need state: assignment, resolution, regression detection | **Decisive**, and it is the trigger above. State is what a tracker sells, and a query cannot hold it |
| The fingerprint is unstable across cosmetic edits | **None on the decision**, and decisive on the hash. The frame-selection rule is the thing to fix, and this ADR owns it |
| A frontend error needs a readable stack in the UI | **None.** Symbolication against the kept source map is a deliberate step. Shipping maps to the browser is a different decision, in [ADR-0400](0400-frontend.md) |
| Error volume grows past the log store's retention | **None on the product choice**, and decisive on retention: the same signal, a shorter window. [Backend](#backend) owns it |
| A vendor error tracker becomes acceptable | **Decisive**. It is a move down axis B, not a change of mechanism, per [`adoption-path.md`](../adoption-path.md) |

### Consequences

#### Positive

- No component joins the floor, and no second SDK reaches the browser or the services.
- An error is one click from its trace, its logs, and its profile, because it never left the pipeline that carries them.
- The fingerprint rule makes grouping a property of the data, so grouping survives a change of backend.
- A later tracker is an exporter, not an instrumentation project.

#### Negative and Risks

- **No issue lifecycle.** Nobody assigns, resolves, or reopens an error. This is a deliberate choice: that work belongs in the forge, and a second backlog is worse than none.
- **Novelty detection is a dashboard that a person reads, and it is bound to the window**, as above. No alert fires on a new fault. This is the biggest gap and the clearest trigger for the swap.
- **Frontend symbolication is a manual step** against a stored source map. A minified trace is unreadable until someone does it.
- **The fingerprint is ours to get right.** Too coarse, and it merges distinct faults. Too fine, and it creates a new fault per release. It lives in the `obs` helpers, so it is tuned in one place, and it has unit tests.
- **Grouping is a query, not a landing page.** An engineer runs a dashboard and does not open an inbox.

### Where the source maps are kept

A map is useless if nobody can find it for the release that produced the trace. So keeping maps per release needs a store, not a convention.

| Option | Verdict |
| --- | --- |
| **The registry, as an OCI artefact through `oras`** | **Chosen.** The registry already holds this release's artefacts. So it is one auth model, one retention policy, and one digest-addressed store. The archive is tagged with the release, and `oras pull` fetches it when a trace needs symbolication *(reasoned)* |
| `crane` against the same registry | The same store, through a different tool. `crane` is built for images and for copies between registries. `oras` exists to push an arbitrary blob as a typed artefact. The artefact type stops an image client from trying to run it |
| A plain object-store upload | A second store to secure, expire, and remember, with the same release data as the registry. It also has no digest addressing, so finding the map for an image depends on a naming convention |
| A CI artefact store | Tied to the forge's retention window, not the release's. [ADR-0116](0116-forge-and-pipelines.md) keeps the forge cheap to leave. An artefact that only that forge can serve is the coupling that rule exists to avoid |

The archive is never reachable from the product origin. A map served to a browser gives away the unminified application. That is the whole reason the build strips it.

## Rules

- Every service initialises observability with `obs.Init`. Direct OTel SDK use in service code is not permitted. `(CI: ci-lint)`
- Every service imports the pre-wired middleware by default.
- Logs are structured JSON to stdout. `fmt.Println` and unstructured loggers are not used. `(CI: lint-log-vocab)`
- Log levels follow the conventions table, and `DEBUG` is off in production.
- Metrics use the `obs` helpers with allow-listed labels. High-cardinality attributes are not used as metric labels. `(CI: ci-lint)`
- The Temporal scrape job keeps only the metrics that a dashboard or an alert reads. Every metric that a dashboard or an alert reads passes the keep-list of its scrape job. `(CI: lint-scrape-keep)`
- Trace context propagates through W3C `traceparent`. The edge keeps it, and Temporal middleware propagates it. `(ref: W3C Trace Context)`
- PII is never written to logs, metrics, traces, or profiles.
- Sampling is configured centrally. Service authors do not set sampling rates.
- Dashboards live as JSON and alerts as YAML under `infra/observability/`. UI-only edits are not made. Changes are PRs.
- Every alert has a test with simulated time that fires it. `(CI: test-alerts)`
- The backend is the Grafana stack and a single-tier collector. Other backends require an ADR.
- Every service declares an availability SLI and a latency SLI in `slo.yaml`. Both come from the stable RED histogram over a 30-day rolling window. `(CI: lint-service-contract)`
- A `5xx` spends the budget and a `4xx` does not. Health and admin endpoints are excluded from both SLIs.
- An availability objective is stated per project, and it is never tighter than the detection latency that its coverage supports.
- Long-term log, trace, and profile data lives in the off-cluster bucket. Local volumes hold only hot cache and the index of the profile blocks.
- Every service exposes `/livez` and `/readyz` on the admin port, and liveness never checks dependencies. `(CI: lint-service-contract)`
- The Grafana stack owns application observability: overview, SLO and RED, resources, logs, traces, and profiling. Dashboards live as JSON under `infra/observability/dashboards/`.
- Dashboards sit in the funnel of L1, L1.5, L2, and L3. `overview.json` is the Grafana home dashboard, and every one of its panels turns red or links down a level.
- A question that fits no level in the funnel is a Grafana Explore query, not a committed dashboard. A dashboard for planned work, such as a load run, names its question and says that it is outside the funnel.
- The service map is the bundled Hubble UI at `hubble.ops.<host>` behind the ops forward-auth. No separate APM suite is deployed.
- No Grafana service-map dashboard is built from Tempo `service_graphs` or the Hubble `flow` metric. Both fail by structure. Adding one back requires a new review of this ADR.
- The Hubble `drop` metric stays on for history and alerting. The `flow`, `tcp`, `http`, and `dns` metrics stay off.
- The Kubernetes debug UI is Headlamp. It is a Core component, deployed through Helm and Argo CD in every environment at `headlamp.ops.<host>` behind the ops forward-auth.
- Headlamp runs with a read-only ClusterRole. It is a debugging surface, not a control surface. Desired-state changes go through git and Argo CD, never through a UI.
- A failure is recorded as an OTel exception with `exception.type`, `exception.message`, and `exception.stacktrace`. No service carries a second error-reporting SDK. `(ref: OTel semconv)`
- `error.fingerprint` is a span attribute and log structured metadata. It is never a Loki stream label and never a metric label.
- Error messages carry no interpolated user data. Context is attributes, per [ADR-0001](0001-documentation-conventions.md).
- Errors are not tracked as issues anywhere except the forge. No component holds resolution state on an error.
- Source maps are build artefacts, kept per release, and never served to the browser.
