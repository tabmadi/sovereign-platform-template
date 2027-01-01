# ADR-0502: Alerting and On-Call

- **Status:** Accepted
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0116](0116-forge-and-pipelines.md), [ADR-0201](0201-gitops.md), [ADR-0207](0207-cluster-storage.md), [ADR-0307](0307-outbound-email.md), [ADR-0500](0500-observability.md)
- **Decides:** Prometheus evaluates alerts from committed rule files, Alertmanager routes them, and escalation is a recorded concession.

## Context

[ADR-0500](0500-observability.md) ships alert rules as committed Prometheus rule files, and it stops there. A firing alert shows on the Prometheus alerts page and as the `ALERTS` series, and it reaches no one. At night, that is the same as no alerting.

[ADR-0000](0000-foundations.md) ranks alert routing and on-call **second** to concede when the platform moves down axis B. The reason given is that no mature self-hosted escalation layer exists. That ranking mixes two concerns that have different answers.

| Concern | Question | Self-hosted answer |
| --- | --- | --- |
| **Routing** | which humans and systems this alert reaches, with deduplication, grouping, and silences during maintenance | mature and standard |
| **Escalation** | who is on call now, what happens when they do not acknowledge in five minutes, and how a phone rings | thin, and the reason for ADR-0000's ranking |

Routing is a solved component that the platform chose not to run. Escalation is a real gap. Because the two were decided together, the platform has neither.

## Decision drivers

1. **An alert that reaches no one is not an alert.** Routing is the minimum that makes the rule files of [ADR-0500](0500-observability.md) real.
2. **Configuration in the repository**, per principle 1 of [ADR-0000](0000-foundations.md). Routes, receivers, and silences are files.
3. **One primitive per concern**, per principle 5. Alerts evaluate in one place, not in two.
4. **Thinnest viable platform**, per principle 2. Routing does not arrive as an incident-management suite.
5. **The escalation gap is stated**, per principle 3. Where the self-hosted answer is thin, this ADR says so and does not hide it.

## Considered options

### Where alerts evaluate and route

| Option | 2 Rules as files | 1 Routing, grouping, silencing | 4 Weight | Verdict |
| --- | --- | --- | --- | --- |
| **Prometheus rules and Alertmanager** | native rule files, already shipped | Alertmanager's routing tree, as a committed config | one Go binary, no datastore | **Chosen.** It is the receiver the rule files were always written for *(reasoned)* |
| Grafana unified alerting | rules become Grafana objects, provisionable as YAML | built into Grafana, already Core | none, because Grafana already runs | Zero added weight, and rejected on principle 5. Alert state moves into Grafana's database. Evaluation splits between two engines while the rule files of [ADR-0500](0500-observability.md) still exist |
| Alertmanager with [Karma](https://github.com/prymitive/karma) in front | native rule files | Alertmanager's, with Karma as the surface over it | one more always-on UI | Karma reads an Alertmanager and does not replace one. So it adds to the chosen row and does not compete with it. The surface here is Grafana, which already runs |
| Rule files with no receiver, the baseline | yes | none | none | An alert that evaluates and reaches nobody. Driver 1 rules it out |

Sources:

- [Prometheus, alerting rules](https://prometheus.io/docs/prometheus/latest/configuration/alerting_rules/), [Alertmanager](https://prometheus.io/docs/alerting/latest/alertmanager/), [Grafana alerting](https://grafana.com/docs/grafana/latest/alerting/).

### Escalation and paging

| Option | 5 Self-hosted | Rotation, escalation, acknowledgement | 1 Reaches a phone | Verdict |
| --- | --- | --- | --- | --- |
| **A managed paging service, reached by webhook** | no | yes | yes | **Chosen as the sanctioned concession**, where [ADR-0000](0000-foundations.md) ranks it *(reasoned)* |
| Grafana OnCall | no | yes | never, without Grafana's cloud | Archived. Its OSS distribution has no phone or SMS delivery. It is the direct evidence behind ADR-0000's ranking of this component |
| Keep | yes | alert enrichment, correlation, and workflows, but no rotation calendar | no | It answers the tier above this one: deduplication and enrichment of alerts. It does not answer whose phone rings at 03:00 |
| LinkedIn Oncall | yes | **rotation calendars only** | no | A scheduling system with no alert path. Pairing it with a delivery tool builds the product again from two halves and an integration that nobody maintains |
| GoAlert | yes | **yes**: schedules, escalation policies, acknowledgement | **through a carrier account**, such as Twilio for SMS and voice | The closest self-hosted escalation layer that still exists. It is the reason the claim below is qualified and not absolute. It does not remove the third party. It **moves** it from a paging vendor to a telco, billed per message, with an account and credentials to hold. It adds a Postgres-backed service to run, and it has no incident timeline or runbooks. Adopt it when a real rotation exists. Before that, it is a rotation service with nobody on the rota |
| OneUptime | yes | yes, inside a full status-page and monitoring suite | through a carrier account | It answers this question, but it brings a second observability platform. Most of the product overlaps with the stack of [ADR-0500](0500-observability.md) |
| ntfy or Gotify as a receiver | yes | none, delivery only | push notification, not a call | The self-hosted delivery floor. It moves a notification to a device. It does not know who is on duty, and it does not notice that nobody acknowledged |
| Email and chat only | yes | none | no | Enough where no rotation exists. It is the default |
| Build a rotation and escalation service | yes | whatever we write | whatever we integrate | An incident-management product, not platform glue |

Sources:

- Grafana OnCall OSS is archived: [Grafana Labs, OnCall OSS](https://grafana.com/blog/2025/03/11/grafana-oncall-maintenance-mode/). [ntfy](https://docs.ntfy.sh/), [PagerDuty](https://www.pagerduty.com/), [Grafana Cloud IRM](https://grafana.com/products/cloud/irm/).

**No self-hosted option reaches a phone without a third party.** It is narrower than the claim that no self-hosted escalation layer exists: GoAlert is one, and it works. But it cannot put a call through alone. SMS and voice need a carrier account, so a self-hosted scheduler moves the dependency and does not remove it.

**A pager that shares the failure domain it pages about is not a pager.** An in-cluster paging service is unreachable in the outage that is worth waking someone for. So any self-hosted choice here runs **outside** the cluster, like the forge in [ADR-0116](0116-forge-and-pipelines.md) and the production object store in [ADR-0207](0207-cluster-storage.md). That is a second host to operate before the first page goes out. It is why the managed concession has its rank. The concession is not a preference between comparable options. It exists because there is no comparable option.

## Decision

| Concern | Decision |
| --- | --- |
| Evaluation | **Prometheus**, from the committed rule files in [ADR-0500](0500-observability.md). Grafana alerting is not used |
| Routing | **Alertmanager**, which joins Core. Its routing tree, receivers, inhibitions, and silences are committed files that Argo reconciles, per [ADR-0201](0201-gitops.md) |
| Default receivers | **email** through [ADR-0307](0307-outbound-email.md), a **generic webhook** receiver, and a separate **heartbeat** receiver for the Watchdog. Both webhooks ship wired to nothing |
| Severity | every rule carries `severity: page` or `severity: ticket`. `page` routes to the webhook, and `ticket` routes to email. A match by name routes the Watchdog before both |
| Inhibition | a firing `page` suppresses the `ticket` alerts with the same `service_name`. Someone already handles the symptom, and the tickets that explain it wait until it resolves. A `page` with no `service_name` suppresses nothing |
| Escalation | **not shipped.** The webhook receiver is the extension point where a paging service attaches |
| Silences | a maintenance window is a committed silence, not a click in the Alertmanager UI, per principle 1 |

**`severity: page` is a claim about a human.** A rule carries it only when a person must act within minutes. Every other rule is `ticket`. Without that discipline the routing tree is decoration. A receiver that fires often at night is muted by its recipient.

The test for the severity is [Google SRE's symptom rule](https://sre.google/sre-book/monitoring-distributed-systems/). Page on what the user experiences. Ticket on what only explains it. A saturated queue is a `ticket`. The latency that it later causes is a `page`. With a named test, a reviewer applies a rule and does not make a judgement.

**Error budgets are the other half of that framing, and they route as `ticket`.** [ADR-0500](0500-observability.md) defines the per-service SLIs and the window. So a budget is derivable, and a burn rate is a rule like any other. While no receiver reaches a human, a burn rule does not carry `severity: page`. That severity claims that a human acts within minutes. A fast-burn rule that pages nothing lies about itself. So burn alerts are authored at `ticket`. The escalation trigger below promotes them, and nothing else about them changes.

**What this routing supports limits the objective a project states.** Escalation is absent, so out-of-hours detection is next-working-day, per [`docs/reference/detection-latency.md`](../reference/detection-latency.md). A tighter availability objective is not an alerting gap. It is a claim the platform cannot honour, and the trigger below is its price.

### On-call rotation is deferred, with the extension point built

| Field | Value |
| --- | --- |
| **Trigger** | the platform commits to a response-time obligation outside working hours. This is an availability target with consequences, or the first paying customer contract that names one |
| **Extension point** | Alertmanager's webhook receiver. A paging service attaches with a receiver URL and a credential. Alert rules, severities, and the routing tree do not change |
| **Cost if adopted late** | overnight incidents are found in the morning. The rules already have the split between `page` and `ticket`, so nothing is authored again when the pager arrives |

This is a **deferral, not a bet**. The extension point exists, and it is the receiver interface that every paging vendor implements.

### What would change this decision

| Change | Effect |
| --- | --- |
| A self-hosted escalation layer becomes credible again | **Decisive on the escalation half**, and nothing else moves. Routing, severities, and the rule files do not depend on what rings the phone |
| The project states an availability objective tighter than next-working-day | **Decisive.** The objective and the paging receiver are one decision, per [ADR-0500](0500-observability.md). An objective without a receiver is a claim nothing can keep |
| Grafana's alerting gains a property that Prometheus rules lack | **None.** Rules as committed files is principle 1, not a feature comparison |
| Alert volume makes the split between `page` and `ticket` unreliable | **None on the mechanism**, and decisive on the rules. It is a symptom of rules at the wrong severity. The answer is to demote rules, not to change where they route |
| A second team needs its own routing tree | **Decisive.** One tree with one owner keeps silences and inhibitions reviewable. Two teams make a routing hierarchy, which is a different design |

### The runbook of an alert

The `description` of each alert is its runbook. It says what fired and the first steps that fix it. The engineer who reads the alert reads the steps in the same message, and a review of the rule file reviews them too. So no separate runbook file repeats the steps, and none can drift from the rule.

## Consequences

### Positive

- Alert rules reach a destination. This puts the rule files of [ADR-0500](0500-observability.md) to use.
- The routing tree, silences, and severities are reviewable files, so an alert's destination is a diff.
- One place states the escalation gap, with a measurable trigger. An absence does not imply it.

### Negative and Risks

- **Alertmanager joins Core.** It adds a component whose own failure is silent. Its `Watchdog` alert is the standard answer: a **dead man's switch**. It is a rule that always fires, so only its absence carries information. The `alertmanager-watchdog-check` CronJob checks every 5 minutes that Alertmanager holds a firing Watchdog, and its Job fails when it does not. A paging service that attaches later watches for a missing Watchdog too.
- **Nothing pages anyone until the trigger fires.** This platform detects overnight incidents in the morning. This is accepted. A rotation with nobody on it is a page that wakes no one.
- **Email as a `ticket` receiver depends on [ADR-0307](0307-outbound-email.md).** An outbound-mail failure degrades alerting. So mail-path alerts carry `component: mail`, which routes them to the webhook and not to email.
- **Alert fatigue is the failure mode.** The weekly `alertmanager-hygiene-report` lists `page` rules past the threshold. Review decides the demotion.

## Rules

- Alerts evaluate in Prometheus from committed rule files. Grafana-managed alert rules are not used.
- Alertmanager routes every alert. Its routing tree, receivers, and silences are committed files, never UI state, per principle 1 of [ADR-0000](0000-foundations.md).
- The `description` of every alert says what fired and the first steps that fix it. No separate runbook file repeats them.
- Every alert rule carries `severity: page` or `severity: ticket`. `page` claims that a human must act within minutes. `(CI: lint-alert-severity)`
- Error-budget burn rules are authored against the SLIs in [ADR-0500](0500-observability.md). They carry `severity: ticket` while no paging receiver is attached.
- Maintenance silences are committed, time-bounded, and expire on their own.
- No on-call rotation is claimed until a paging receiver is attached to the webhook.
- Alerts about the outbound-mail path carry `component: mail`, and do not route through email.
- A firing `page` inhibits only the `ticket` alerts with the same non-empty `service_name`.
- The Watchdog routes to its own heartbeat receiver, never to a receiver a human reads. A heartbeat sent to a page destination is an empty message on every repeat interval. It mutes the channel that the pages arrive on.
