# ADR-0203: Policy Enforcement Strategy

- **Status:** Accepted
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0001](0001-documentation-conventions.md), [ADR-0111](0111-monorepo.md), [ADR-0113](0113-supply-chain-security.md), [ADR-0200](0200-cluster-topology.md), [ADR-0202](0202-secrets.md), [ADR-0204](0204-resource-management.md), [ADR-0206](0206-cluster-networking.md), [ADR-0303](0303-api-contracts-and-lifecycle.md), [ADR-0304](0304-identity-and-authorization.md), [ADR-0701](0701-product-design-and-discovery.md)
- **Decides:** Each invariant is enforced at one layer, the earliest that its party cannot bypass, and one table states the security standing.

## Context

Four mechanisms enforce invariants on this platform:

- CI lints, before merge.
- Pod Security Admission, in the API server.
- Kyverno, at admission.
- CiliumNetworkPolicy, in the datapath.

The ADR that needed each mechanism decides it. Each of those ADRs answers how to enforce its own rule. None answers which layer may enforce which class of rule.

That gap has two failure modes:

- An invariant lands in the wrong layer. For example, CI checks a runtime property only before merge, so anything that reaches the cluster by another path is unchecked.
- An invariant lands in two layers. The second copy drifts from the first until they disagree, and nobody trusts either.

This ADR decides the assignment and the rule that produces it. It adds no mechanism and decides none again. The ADR that introduced each mechanism owns what that mechanism does.

## Decision drivers

1. **One enforcement point per invariant**, per principle 5 of [ADR-0000](0000-foundations.md). A rule checked in two places is two rules. They agree until they do not.
2. **Enforcement sits where the constrained party cannot go around it**, per [ADR-0113](0113-supply-chain-security.md). A gate that a `kubectl apply` bypasses does not constrain the path that an incident takes.
3. **The failure of the gate itself is survivable and understood.** Each layer here fails differently. A layer whose failure blocks all deploys has a price to match.
4. **No component is added only for enforcement**, per principle 2 of [ADR-0000](0000-foundations.md). An in-tree mechanism wins over a controller that expresses the same rule.

## Considered options

| Option | 2 Reaches state that CI did not create | 3 Failure mode | 4 Added components | Verdict |
| --- | --- | --- | --- | --- |
| **Layered by class of invariant, one layer each** | yes, for the classes that need it | per layer, stated per layer below | none. Other ADRs already decide every mechanism | **Chosen.** It is the only option that answers driver 2 and driver 3 separately for each rule, not once for all rules *(reasoned)* |
| Everything in CI | **no.** A manual apply, a break-glass action, or a compromised pipeline is unchecked | fails open: a check that did not run counts as passed | none | Sound for repository properties and unsound for cluster properties. That difference is the question to decide |
| Everything through one policy engine | yes | **one [webhook whose outage blocks every deploy](https://kubernetes.io/docs/reference/access-authn-authz/extensible-admission-controllers/#failure-policy)**, including the deploy that fixes it | none beyond Kyverno | It puts all of driver 3's risk into a single component, to buy uniformity that nobody reads. It would also move rules that the API server enforces in-tree onto a controller, against driver 4 |
| A choice in each ADR, unstated | not consistently | unknown until an incident | none | The baseline: what exists without this document. It produces both failure modes in the Context above. Neither is visible until someone tests a rule |

Sources:

- An admission webhook with `failurePolicy: Fail` blocks every request it matches while it is down: [Kubernetes docs, failure policy](https://kubernetes.io/docs/reference/access-authn-authz/extensible-admission-controllers/#failure-policy).
- CEL policies run in the API server: [Kubernetes docs, ValidatingAdmissionPolicy](https://kubernetes.io/docs/reference/access-authn-authz/validating-admission-policy/).

## Decision

**An invariant is enforced at the earliest layer that the constrained party cannot bypass.** Earliest, because feedback before merge is cheaper than feedback at deploy. Cannot bypass, because this makes it enforcement and not advice. The two conflict in one case, and driver 2 wins that case.

| Class of invariant | Layer | Why this layer owns it |
| --- | --- | --- |
| Repository properties: layout, naming, drift in generated code, contract shape, and prose | **CI lints**, per [ADR-0111](0111-monorepo.md) and [ADR-0303](0303-api-contracts-and-lifecycle.md) | The subject is a file in a pull request. There is no cluster state to check and nothing to bypass. An unmerged branch cannot break a rule about `master` |
| Workload privilege: capabilities, host namespaces, root, and volume types | **Pod Security Admission**, per [ADR-0200](0200-cluster-topology.md) | It is in-tree, so driver 4 decides it. It uses namespace labels with a pinned `enforce-version`, and there is no component to run |
| Image provenance: signatures, attestations, and digest pins | **Kyverno**, per [ADR-0113](0113-supply-chain-security.md) | The property is about the artefact that a pod *runs*. Only the cluster can check it at the moment it runs the pod. CI proves that the image was signed. Admission proves that this pod uses a signed image |
| Reachability: which workload may open a connection to which | **CiliumNetworkPolicy**, per [ADR-0206](0206-cluster-networking.md) | It is enforced in the datapath, so it constrains a compromised pod, not only a cooperating one. Nothing above the network can express it |
| Resource governance: requests, limits, quota, and eviction order | **In-tree API objects**, per [ADR-0204](0204-resource-management.md) | The API server itself enforces `LimitRange`, `ResourceQuota`, `PriorityClass`, and `PodDisruptionBudget`. Kyverno could express the same rules. It would add a controller to the path and reach nothing new |
| Request authorization: who may call what | **The edge and the application**, per [ADR-0304](0304-identity-and-authorization.md) | The subject is a request, not an object, so no admission layer sees it |

**A rule appears in one row.** Where two layers could hold a rule, the table above decides. The losing layer does not carry a weaker copy for feedback. That copy is the drift that this ADR prevents.

**One rule is enforced twice on purpose, and this exception shows the test.** Admission enforces the digest pin of every first-party image, per [ADR-0113](0113-supply-chain-security.md). CI rejects a moving tag, and a prod values file that sets a tag with no digest. The two checks have different subjects. The lint reads the files that a human edits. Admission reads the pod spec that a chart rendered. Neither is a copy of the other, because a rendered pod spec can carry a tag that no values file contains.

### Each layer fails differently, and the difference is the price

| Layer | On failure | Blast radius |
| --- | --- | --- |
| CI lints | **open.** A check that did not run counts as passed | one merge, and everything that follows from it |
| Pod Security Admission | fails with the API server | nothing separate. If it is down, nothing is admitted anyway |
| Kyverno | **closed, cluster-wide.** A failing webhook blocks admission for everything it matches | every deploy, including the deploy that would fix it. This is the largest single-component blast radius on the floor, per [`operational-surface.md`](../operational-surface.md). The break-glass is [docs/guide/break-glass.md](../guide/break-glass.md), plus removal of the webhook configuration |
| CiliumNetworkPolicy | **last known good.** Policy that is already programmed stays in the eBPF maps when the agent restarts | New pods get no policy until the agent is back. So avoid scheduling during an agent outage |

Kyverno's row is the reason driver 3 is a separate driver. It is the only layer here whose own outage is an incident. For the same reason, its scope stays at image provenance and the amendments in Rules. It does not grow to everything a policy engine can express.

### The annotation is the index

The Rules annotations from [ADR-0001](0001-documentation-conventions.md) name the layer:

- `(CI: <task>)` is a lint.
- `(enforced: <policy>)` is admission or the datapath.
- `(ref: <standard>)` is an adopted external standard.

Review enforces an unannotated rule. This is a stated position, not an omission. A rule may name a layer that the table above does not assign to its class. That mismatch is a defect in the rule or in the table.

### The security standing shows what holds

**The repo states its security standing in `docs/reference/security-standing.md`.** It has a fixed row for each area: the 17 chapters of OWASP ASVS 5.0, then the areas outside it. Each row states whether the area applies, the target that an ADR claims, the status, the evidence, and the date of the last check. A gap shows in that one table.

**The repo claims no security bar unless an ADR claims one.** The Target of a row cites that ADR. With no claim, the Target says `not claimed`, so the lack of a bar reads as a decision and not as an omission.

| Option | Verdict |
| --- | --- |
| **One table with a fixed row for each area** | **Chosen.** No area goes unstated, and the repo adopts more security one row at a time *(reasoned)* |
| The standing as prose in `SECURITY.md` | Rejected. Prose holds no status for each area, so a gap hides in a sentence *(reasoned)* |
| The OpenSSF `SECURITY-INSIGHTS.yml` | Rejected. It records facts for tools, not a status for each area, and it would be a second copy *(reasoned)* |
| Rows only for the areas that apply | Rejected. An area left out reads the same as an area never considered, and a new web surface changes the shape and not a row *(reasoned)* |

## Consequences

### Positive

- A reviewer of a new rule answers one question: which class of invariant this is. The layer follows from the answer.
- The four mechanisms stop being four independent policies. They become one statement with four implementations.
- The blast-radius table shows the Kyverno concentration where it is decided. Nobody has to discover it during an outage.
- An argument against scope growth in the policy engine is on record. A refusal of the next rule that Kyverno could express costs a link, not a debate.

### Negative and Risks

- **Review enforces the layer assignment.** A rule can sit at the wrong layer, and nothing rejects it. The annotation makes the mistake visible in a diff, but it does not prevent it.
- **The rule of earliest and unbypassable has a conflict in it**, and unbypassable wins every time. This delays feedback for the image-provenance class: a violation shows at deploy, not at merge.
- **CI lints fail open by design.** Nothing here changes that. The class assigned to them is the class where failing open is acceptable, because the subject never reaches the cluster.
- **The table is only as true as its last check.** A row that nobody examined says `never`, and review keeps the Checked column true.

## Rules

- Every rule is enforced at one layer: the earliest layer that its constrained party cannot bypass. A second implementation at another layer is not added for feedback. A hook that runs the same recipe or tool config as the gate is the same check run earlier, not a second copy.
- A rule carries the annotation of the layer that enforces it. Review enforces a rule with no annotation. `(ref: ADR-0001)`
- A rule that fails in review twice gets a check at the earliest layer that can hold it.
- No component is added whose only purpose is to enforce a rule that an existing mechanism already enforces.
- Every Kyverno policy is a `policies.kyverno.io` type, because Kyverno 1.20 does not execute the `kyverno.io` types.
- CI enforces repository properties. Pod Security Admission enforces workload privilege. Kyverno enforces image provenance. CiliumNetworkPolicy enforces reachability. In-tree API objects enforce resource governance.
- Kyverno's scope is image provenance. An extension to a class that this ADR assigns elsewhere requires an amendment to this ADR.
- Amendment: Kyverno copies the registry pull credential into each `design-pr-<n>` namespace. Those namespaces come and go with pull requests, so no committed Secret can name them, per [ADR-0701](0701-product-design-and-discovery.md).
- Amendment: Kyverno rolls every Deployment and StatefulSet that references a changed Secret, per [ADR-0202](0202-secrets.md). No in-tree object does it.
- The repo states its security standing in `docs/reference/security-standing.md`, with the rows and columns that tabkit holds. `(CI: lint-prose)`
- The repo claims no security bar unless an ADR claims one. A Target in the security standing cites that ADR.
