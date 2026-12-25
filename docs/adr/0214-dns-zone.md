# ADR-0214: DNS Zone as Code

- **Status:** Accepted
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0200](0200-cluster-topology.md), [ADR-0202](0202-secrets.md), [ADR-0206](0206-cluster-networking.md), [ADR-0208](0208-hypervisor-host.md), [ADR-0307](0307-outbound-email.md)
- **Decides:** Every DNS record of a project is declared in `infra/dns/` and applied with dnscontrol, so the provider holds no undeclared record.

## Context

[ADR-0206](0206-cluster-networking.md) puts the address records of each environment in front of the edge, and [ADR-0307](0307-outbound-email.md) adds the mail records. Every record lives at a DNS provider outside the cluster. A record that someone sets in the console of the provider is state that no reviewer sees.

The wildcard records of ADR-0206 leave few records, and few records make the whole zone declarable. So the question is which tool makes the provider match a committed file.

## Decision drivers

1. **The repository is the state**, per principle 1 of [ADR-0000](0000-foundations.md). No console and no state file holds a record that the repository does not.
2. **A thin floor**, per principle 2 of [ADR-0000](0000-foundations.md). The tool adds no runtime that the repository does not already pin.
3. **The deletion is trusted code.** An apply deletes every record that the file does not declare. That logic must run on far more zones than this platform holds.

## Considered options

| Option | 1 State to keep | 2 Runtime cost | Verdict |
| --- | --- | --- | --- |
| **dnscontrol** | **none: the zone file is the state, and each run reads the provider** | **a pinned binary, run on demand** | **Chosen.** It is one Go binary on a toolchain that is already Go. Its deletion logic runs across many more zones than this platform holds *(reasoned)* |
| OctoDNS | none, with the same model | a Python runtime that this repository does not pin | The nearest equivalent. It is the right answer for a project that already carries Python or spans several providers. It is the runner-up |
| OpenTofu's provider | a state file per zone, kept somewhere and never lost | none beyond the binary | Rejected on driver 1. It brings in a provisioning tool that the repo does not run, for a few records. A lost state file leaves the zone harder to recover than the file that describes it |
| A script against the provider API | none | none | Rejected on driver 3. Deletion is the one operation where custom code is hardest to justify. The failure is silent, remote, and hard to reverse |
| The provider's console | none committed | none | Rejected on driver 1. The truth lives where no reviewer sees it |
| `external-dns` | none, the cluster is the state | a controller in each cluster | Rejected. It reconciles records for Kubernetes objects, and the wildcard records leave none to reconcile |

Sources:

- [dnscontrol](https://docs.dnscontrol.org/), [OctoDNS](https://github.com/octodns/octodns), [OpenTofu](https://opentofu.org/docs/), [external-dns](https://github.com/kubernetes-sigs/external-dns).

## Decision

**The zone is declared in the repository and applied from it** by dnscontrol. `infra/dns/dnsconfig.js` states every record. `just dns-apply` deletes every record that the provider holds and the file does not declare. dnscontrol owns the zone in every mode, per [ADR-0200](0200-cluster-topology.md).

| Recipe | What it does |
| --- | --- |
| `just lint-dns` | checks the declaration with no credential, in every CI run |
| `just dns-check` | reports how the provider differs from the file, and changes nothing |
| `just ci-dns-drift` | the `dns` workflow runs it every night and after each change to `infra/dns/`. It fails when the provider and the file differ |
| `just dns-apply` | a person runs it to make the provider match the file |

The provider credential is a SOPS file that a person or CI decrypts, per [ADR-0202](0202-secrets.md). No cluster reads it.

At the internal and airgap levels of [ADR-0208](0208-hypervisor-host.md), the provider is outside the gap. The drift job skips there, and a person runs `just dns-check` from a workstation before each apply.

## Consequences

### Positive

- A change to the zone is a pull request, and a record set in the console shows as drift the next night.
- There is no state file to keep, back up, or lose.
- The tool is one binary that Nix pins, with no runtime of its own.

### Negative and Risks

- **An apply deletes a record that someone added by hand.** That is the intent, and the drift job reports the record before any apply.
- **The internal and airgap levels have no automatic drift check.** The check before each apply is a step that a person runs.
- **The provider needs a dnscontrol provider.** A provider without one cannot hold a zone of this platform.

## Rules

- Every record in every zone that the project owns is declared in `infra/dns/` and applied from it. A record created in the provider's console does not survive the next apply. `(CI: ci-dns-drift)`
- At the internal and airgap levels, per [ADR-0208](0208-hypervisor-host.md), the provider is outside the gap, and the drift job skips. A person runs `just dns-check` from a workstation before each `just dns-apply`.
- `infra/dns/dnsconfig.js` is a valid dnscontrol declaration. `(CI: lint-dns)`
