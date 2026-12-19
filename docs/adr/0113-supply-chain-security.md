# ADR-0113: Supply-Chain Security

- **Status:** Accepted
- **Date:** 2026-08-06
- **Deciders:** Platform team
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0112](0112-release-and-versioning.md), [ADR-0116](0116-forge-and-pipelines.md), [ADR-0200](0200-cluster-topology.md), [ADR-0201](0201-gitops.md), [ADR-0203](0203-policy-enforcement.md), [ADR-0701](0701-product-design-and-discovery.md)
- **Decides:** Images are signed with cosign, carry SBOM and provenance attestations, are verified at admission, and live in one zot for each environment.

## Context

The platform runs first-party images built in CI, plus third-party charts and images. With no control, the provenance of a running image is inferred from the registry it came from. A registry records where a thing was found, not who made it.

The platform team is small compared with the whole fleet, per [ADR-0000](0000-foundations.md). It also grows much more slowly than the fleet. So CI must apply the controls by default, and admission must enforce them. A manual audit does not scale and does not block.

## Decision drivers

1. **The origin of a running image is verifiable.** It is not inferred from where the image was found.
2. **No hardware custody and no credential held by a human.** A team this size cannot operate an HSM. A key that a person can copy is not a signing identity. The key must sit in machinery that the platform already runs.
3. **A control that the constrained party can bypass is not a control.** The gate for an image must sit where the deploying party cannot route around it.
4. **In-tree with GitOps**, per [ADR-0201](0201-gitops.md). Admission policy is files in the repo, per principle 1 of [ADR-0000](0000-foundations.md).
5. **The trust root survives a forge migration**, per [ADR-0116](0116-forge-and-pipelines.md). A change in the middle of its life means re-signing every image, or keeping two verification paths for good.

## Considered options

### Signing

| Option | 1 Verifiable origin | 2 No hardware, no human key | 5 Survives a forge move | Floor added | Verdict |
| --- | --- | --- | --- | --- | --- |
| **cosign with a key pair in SOPS** | **Yes** | **Yes. The private half is a SOPS secret that only CI decrypts, per [ADR-0202](0202-secrets.md)** | **Yes. The key does not depend on the forge** | **None** | **Chosen** |
| cosign keyless against the public Fulcio and Rekor | Yes | Yes | No. Fulcio signs only for OIDC issuers in its own configuration, so a self-hosted forge must be accepted upstream | None, and a third party holds the trust root | Rejected on driver 5 and principle 3 |
| cosign keyless against a self-hosted Fulcio and Rekor | Yes | A CA root key, which can sit in the same machinery | Yes | Fulcio, Rekor, TUF metadata, and a timestamp authority, for one verifier | Rejected on principle 2 |
| notation, from the Notary Project | Yes | Yes, with a key in the same machinery | Yes | None | Rejected. Kyverno verifies both, and the tooling around cosign is wider. It is the runner-up |
| A detached GPG signature beside the image | Not at admission. It is not an OCI referrer | Yes | Yes | None | Rejected on driver 1 |
| No signing, digest pins only | No. A pin proves immutability, not origin | Yes | Yes | None | Rejected on driver 1 |

Sources:

- Signing with a key pair: [Sigstore docs, signing with self-managed keys](https://docs.sigstore.dev/cosign/key_management/overview/).
- The OIDC issuers that the public Fulcio accepts: [Sigstore docs, OIDC in Fulcio](https://docs.sigstore.dev/certificate_authority/oidc-in-fulcio/).
- The services of a self-hosted Sigstore: [Fulcio setup](https://github.com/sigstore/fulcio/blob/main/docs/setup.md).
- Kyverno verifies cosign and notation signatures: [Kyverno docs, verify images](https://kyverno.io/docs/policy-types/cluster-policy/verify-images/).

**Keyless is a technology for axis B low.** It works by trusting somebody else to attest who the signer is. Its payoff is a public, tamper-evident log that a stranger can check without the help of the signer. This platform has no such audience. That is the *signal with no reader* of [ADR-0000](0000-foundations.md), applied to a signature. [ADR-0112](0112-release-and-versioning.md) applies it to a version number in the same way. The reader is named, and here nobody stands in that position.

### Admission enforcement

| Option | 1 Verifiable origin at admission | 3 Not bypassable by the deployer | 4 Policy as files | Floor added | Verdict |
| --- | --- | --- | --- | --- | --- |
| **Kyverno** | **Yes, signatures and attestations, natively** | **Yes. It is an admission webhook** | **Yes, YAML** | **One controller** | **Chosen** |
| OPA Gatekeeper | Only through an external data provider | Yes | Yes, Rego | One controller and a second policy language | Rejected on driver 1 |
| Ratify with Gatekeeper | Yes, as an external verifier | Yes | Yes, Rego and verifier CRDs | Two components and a second language | Rejected on principle 2 |
| Kubernetes `ValidatingAdmissionPolicy` | No. A CEL expression cannot read a registry | Yes | Yes, CEL | None | Rejected on driver 1 |
| Checks in CI only | Yes, in the pipeline | No. The deploying party owns the pipeline | Yes | None | Rejected on driver 3 |

Sources:

- Kyverno image verification: [Kyverno docs, verify images](https://kyverno.io/docs/policy-types/cluster-policy/verify-images/).
- Gatekeeper reads outside data through providers: [Gatekeeper docs, external data](https://open-policy-agent.github.io/gatekeeper/website/docs/externaldata/).
- Ratify as a Gatekeeper verifier: [Ratify](https://ratify.dev/).
- CEL admission policies run in the API server with no outside calls: [Kubernetes docs, ValidatingAdmissionPolicy](https://kubernetes.io/docs/reference/access-authn-authz/validating-admission-policy/).

### Scanning and SBOM generation

Both are Tier 2, per [ADR-0002](0002-tool-adoption.md). Each reads an image and writes a report. So a swap changes a task and leaves the artefacts alone.

| Concern | Chosen | Picked over | Why |
| --- | --- | --- | --- |
| Vulnerability scanning | **Trivy** | Grype, Clair, a registry-side scanner, Snyk | One binary covers OS packages, language dependencies, infrastructure-as-code, and secrets. So one gate covers surfaces that would otherwise need several. Grype is the closest, and it scans packages only. A registry-side scanner runs after the push, which is after the merge that this gates *(reasoned)* |
| SBOM generation | **Trivy** | syft, cdxgen, the SBOM of the build system | Trivy already reads every image at the merge gate, and it writes the SPDX document that the attestation carries. syft would be a second tool for the same read |

Sources:

- What Trivy scans: [Trivy docs, scanners](https://trivy.dev/latest/docs/scanner/vulnerability/).
- What Grype scans: [Grype](https://github.com/anchore/grype).
- Trivy writes SPDX and CycloneDX: [Trivy SBOM](https://trivy.dev/docs/latest/supply-chain/sbom/).

**Trivy works at push time, and that is a property, not a defect.** It sees what is being built. Nothing here notices that a CVE published today affects an image built months ago. That is the pull-time half. It is the Dependency-Track row of [`../operational-surface.md`](../operational-surface.md), deferred on the operational budget, with its triggers stated there.

## Decision

| Concern | Decision |
| --- | --- |
| Image signing | **cosign with a key pair**, generated at bootstrap and held in SOPS, per [ADR-0202](0202-secrets.md). Every first-party image is signed |
| SBOM | generated with **Trivy** in [SPDX](https://spdx.dev/) form, and attached as a cosign attestation. So the bill of materials travels with the image |
| Provenance | **[SLSA](https://slsa.dev/) build provenance**: what source and what builder. It is emitted as an [in-toto](https://github.com/in-toto/attestation) attestation, the envelope that SLSA and cosign both speak |
| Admission | **Kyverno** verifies the signature and the required attestations on first-party images. It also requires digest-pinned references |
| Third-party images | pinned by digest and allow-listed. Upstream signatures are verified where the publisher provides them. Where it does not, a pinned digest is accepted |
| Vulnerability scanning | **in CI, where a finding blocks a merge.** The registry does not scan, per [ADR-0113](#image-registry), and the cluster does not scan |

Signatures and attestations are OCI referrers, stored beside the image in the registry of [ADR-0113](#image-registry). So admission verification is a registry read.

**Signing, SBOM, and provenance happen at build time. Kyverno is the runtime gate.** Scanning belongs to the build-time half for the same reason. A scan after admission reports on what already shipped, so it is a dashboard, not a gate. Each instance chooses its scanner, and [`per-instance-hardening.md`](../reference/per-instance-hardening.md) records that choice. The rule that the scan runs before merge is not a choice.

**There is one signing identity, and the forge migration does not change it.** The private key is a SOPS-encrypted secret that the CI job decrypts. The public key is committed, and the Kyverno policy names it. Nothing about it depends on which forge runs the pipeline. So a forge move re-targets the workflow and leaves the trust root untouched, as driver 5 requires.

**Escape hatch.** First-party images can be published for consumers outside this organisation to pull and verify. Then public verifiability has a reader, and keyless earns its cost.

| Field | Value |
| --- | --- |
| **Trigger** | a first-party image is published for an external party to verify |
| **Seam** | present. cosign signs and Kyverno verifies in both cases, so the change is which key material the policy names |
| **Cost if adopted late** | images already published carry a signature that only our key can verify. So external verification starts at the switch, and does not cover history |

The digest-pin rule supports [ADR-0112](0112-release-and-versioning.md). Production already pins by digest, and Kyverno makes that structural, not only a convention.

## Consequences

### Positive

- The cluster runs only images that it can prove came from our pipeline. The digest-pin rule closes tag drift.
- The trust root is inside the sovereignty boundary. Nothing outside the organisation is asked to vouch for what we built.
- SBOM and provenance make incident response and CVE triage a lookup, not an investigation.

### Negative and Risks

- **Kyverno is a new Core component**, with the operational surface of an admission controller. This is accepted: it is the enforcement point that makes the rest mandatory.
- **This decision pins the signing tool to a major version, not inertia.** cosign 3 makes the Sigstore bundle format mandatory. The only path that verifies a bundle initialises the public Sigstore TUF root before it reads the key. That puts `tuf-repo-cdn.sigstore.dev` in the path of every admission. That is the third-party trust root that this decision refused. The pin is reviewed again when a bundle can be verified against a bare public key with no trust-root fetch. `(ref: cosign 3 --new-bundle-format; Kyverno verifyImages type: SigstoreBundle)`
- **There is a key, and a key can be stolen.** A compromised signing key signs anything, and no independent log contradicts it. Keyless buys that property, and this option does not. Three things limit the risk: the key never leaves SOPS and the cluster, rotation is a documented procedure and not an improvisation, and Kyverno pins the public key. So a substituted key fails admission and does not pass quietly.
- **Signature history is only as good as the history of the key.** Rotation invalidates nothing already signed. So the policy carries the current and the previous public keys through a rotation window.
- **An admission gate can block a deploy during an incident.** [`docs/guide/break-glass.md`](../guide/break-glass.md) documents the break-glass path, so nobody improvises it.

## Image registry

### Context

Every deployable is a container image referenced by digest, per [ADR-0112](0112-release-and-versioning.md). [ADR-0113](0113-supply-chain-security.md) attaches a cosign signature, an SPDX SBOM, and SLSA provenance to each image, and Kyverno verifies them at admission. Those attachments are **OCI artifacts stored beside the image**. So the registry is part of the supply-chain control, not only a bucket that the pipeline pushes to.

At axis B maximal, the registry is a first-class decision. It also sits on the critical path of every node. During a scale-up or a node replacement, a registry outage stalls pod starts for any image that is not already cached.

### Decision drivers

1. **OCI 1.1 referrers**, so signatures, SBOMs, and attestations live with the image, per [ADR-0113](0113-supply-chain-security.md).
2. **Thinnest viable platform**, per principle 2 of [ADR-0000](0000-foundations.md). The registry is one concern, and must not arrive with a datastore fleet.
3. **A pull depends on as little as possible.** Every node start reads the registry. So anything the registry is coupled to becomes a dependency of scheduling itself.
4. **Configuration in the repository**, per principle 1. Projects, quotas, and retention are files, not UI state.

Object storage as the backend, per [ADR-0207](0207-cluster-storage.md), is a platform constraint, not a driver. Every option below supports it. So it selects nothing, and it appears in the Decision instead.

### Considered options

| Option | 1 OCI 1.1 referrers | 2 Thin floor | 3 A pull depends on little | 4 Config as files | Verdict |
| --- | --- | --- | --- | --- | --- |
| **zot** | **Yes, native** | **One Go binary, on S3-compatible storage** | **Yes. The bucket only** | **Yes. One committed config file** | **Chosen** |
| Harbor | Yes | No. Core, jobservice, portal, registry, its own Postgres, and a Redis | No. Postgres and Redis | Partly. Projects and retention are API objects | Rejected on drivers 2 and 4 |
| Project Quay | Yes | No. Its own Postgres and a Redis | No | Partly, through its config tool | Rejected on drivers 2 and 4 |
| CNCF Distribution | Yes from 3.0. The 2.x line answers only through the fallback tag schema | Yes. One binary | Yes | Yes | Rejected. No auth beyond htpasswd or a token service, and no retention policy. It is the runner-up |
| Forgejo package registry | Partly | Yes. The forge is already there | No. Every pod start would depend on the forge | Partly | Rejected on driver 3 |
| Managed registry | Yes | Yes | No. A provider | No | Rejected on principle 3 |
| Do nothing | No | Yes | No | No | Rejected. It cannot back digest-pinned admission |

Sources:

- zot, its OCI 1.1 support, and its storage drivers: [zot docs](https://zotregistry.dev/latest/).
- The components of Harbor: [Harbor docs, architecture](https://github.com/goharbor/harbor/wiki/Architecture-Overview-of-Harbor).
- Project Quay needs Postgres and Redis: [Project Quay docs](https://docs.projectquay.io/deploy_quay.html).
- The referrers API: [OCI distribution spec, listing referrers](https://github.com/opencontainers/distribution-spec/blob/main/spec.md#listing-referrers).
- The Forgejo package registry: [Forgejo docs, packages](https://forgejo.org/docs/latest/user/packages/).

Harbor loses on component weight, not on capability. Its replication, quota, and multi-tenancy features answer a problem that a single platform team with one registry does not have. Its Postgres and Redis are exactly the always-on floor cost that principle 2 is written to stop. Its Trivy scanner is optional and would stay off in any case, for the reason below.

**No bundled forge registry is eligible, whichever forge is chosen.** GitLab and Forgejo both ship one, so a bundled registry looks free in component count. It is not free. An artefact store inside the build system couples every pod start to forge availability. It also makes the system that produces an image the system that stores what vouches for it, against [ADR-0113](0113-supply-chain-security.md).

This separation lets [ADR-0116](0116-forge-and-pipelines.md) hold that a forge outage does not stop the running system. It is also why the forge cannot settle the registry decision.

### Decision

| Concern | Decision |
| --- | --- |
| Registry | **zot**, one instance per environment, configured by a committed file |
| Storage backend | the object storage of [ADR-0207](0207-cluster-storage.md). Image data is never on a node volume |
| Artefacts | OCI 1.1 referrers hold the cosign signature, SBOM, and provenance from [ADR-0113](0113-supply-chain-security.md) |
| Authentication | pipeline credentials push and prune. Cluster credentials pull. Both are SOPS-encrypted, per [ADR-0202](0202-secrets.md). The pull credential reaches workloads as an `imagePullSecret`, not as node configuration. containerd 2 ignores the registry auth of the node once a hosts.d config path is set, and Talos always sets one, per [infra/talos](../../infra/talos/README.md) |
| Third-party images | pinned by digest, per [ADR-0113](0113-supply-chain-security.md). The `sync` extension of the registry serves them, and it mirrors every upstream that the platform pulls from |
| Retention | after each promotion, the pipeline deletes first-party tags that no environment's values pin and that none of the last ten commits name. It also deletes their signature and attestation tags. The garbage collection of the registry then reclaims the blobs on a schedule |

#### Where the pipeline pushes

The registry that the pipeline pushes to is **configuration, not a constant**. A new project has a forge and no cluster. So the default is the own registry of the forge. A deployment that runs zot re-points the pipeline by setting two forge variables and two secrets. No workflow is edited.

| Setting | Default | Set it to |
| --- | --- | --- |
| `IMAGE_REGISTRY` | `ghcr.io` | the origin of the registry, per [ADR-0306](0306-trust-tiers-and-urls.md) |
| `IMAGE_REPOSITORY` | the forge repository path | the path that images live under |
| `REGISTRY_USERNAME` and `REGISTRY_PASSWORD` | the own token of the forge | the push identity above |

The thin-YAML rule of [ADR-0116](0116-forge-and-pipelines.md) buys the same property for build logic: a move is a re-target, not a rewrite. If the registry could only ever be the one of the forge, the pipeline would have to change when the platform gets its own registry.

**Scanning is not the job of the registry.** [ADR-0113](0113-supply-chain-security.md) makes it a merge gate in CI. zot can run a scanner. It stays off, so the concern stays in one place, per principle 5 of [ADR-0000](0000-foundations.md).

#### Mirroring the upstream registries

zot is also a **pull-through cache** for every upstream that the platform pulls from. On the local tiers, it is the **only** source:

- Each upstream is mirrored at the one address.
- No upstream is configured as a fallback endpoint.
- `cluster-up` fills the cache before it creates the cluster.

The reason is egress surface, not registry performance. Without a mirror, every layer that pulls an image has its own network configuration: each deployed node, each local kind node, and each build host. On a proxied network, one credential and one allow-list entry are then maintained once per puller. When one is missed, the failure never names the network. For example, a node reports `403 Forbidden` while fetching etcd and never bootstraps. Or Traefik sits in `ContainerCreating` while an upstream times out in the middle of the handshake. When every node points at zot, this becomes one component with egress and one firewall rule.

| Option | Verdict |
| --- | --- |
| **The `sync` extension of zot in `onDemand` mode, filled before the cluster** | **Chosen.** zot is already the registry, so this is configuration, not a component. One instance serves every upstream *(reasoned)* |
| `onDemand` alone, filled by the own pulls of the cluster | zot copies a whole image before it answers the manifest request that triggered it. So a cold pull costs tens of seconds. A bring-up asks for all its images at once. zot saturates, and every pull passes the containerd deadline. The pods back off while zot keeps caching images that nothing waits for. Most pods of a full tier sit in `ImagePullBackOff` against a registry that answers correctly. Re-derive this by emptying the cache directory and running `cluster-up full` *(measured)* |
| A push-filled mirror | It needs a list of images derived from the charts, and a hand-maintained list goes stale. An image that nobody adds falls back to the upstream, and the mirror bought nothing. A derivation that does not render the chart cannot see an image behind a conditional in that chart |
| `registry:2` as a pull-through cache | The obvious tool. It proxies exactly **one** upstream per instance, so each upstream is another registry to run |
| Per-node proxy configuration, no mirror | Correct. It is the same configuration repeated once per puller. Every copy must be right, and no copy says so when it is wrong |

**The local tiers run the same registry, as a host container.** The mirror on a laptop is zot, not a second product. So a developer gets the mirroring described above, and the image path is not a place where the environments differ, per [ADR-0205](0205-environment-parity.md). It sits beside the cluster, not inside it. The in-cluster instance stores its images in the object store. So it cannot serve the images that the pods of the object store need to start. Two deltas are local-only, and both are properties of a throwaway host container:

- Its storage is a directory, not a bucket.
- It serves anonymously. A credential on a laptop mirror guards nothing, and every pull would carry it.

**The in-cluster instance still runs on the full local tier, as an exercised chart, not as the registry of the node.** Every platform chart is applied there, so that the tier catches a chart change before a deployed environment, per [ADR-0205](0205-environment-parity.md). zot is no exception. It deploys, the local object store backs it, and it is reached at `zot.ops.<host>`. It is *not* the source that the nodes pull from. That is the host container above, because `*.localtest.me` does not resolve inside a node, per [ADR-0306](0306-trust-tiers-and-urls.md). [ADR-0205](0205-environment-parity.md) permits this node-provisioning delta.

So by default its catalogue is empty. An empty catalogue looks like a broken console, not like the parity artifact it is. So `cluster-up full` mirrors the first-party images into it after the platform is healthy. These are the same images that CI pushes to the in-cluster registry in a deployed environment. Its push path, object-store path, and console path are then exercised locally, not only in production. The nodes keep pulling from the host container. The in-cluster instance holds the same images, so only the one hop that the node networking forbids stays untested.

**The registry is in-cluster because of the placement rule** that [ADR-0207](0207-cluster-storage.md) states. A component lives off-cluster only where its data must outlive the cluster. The contents of the registry are reproducible: CI pushes them again, or they are read again from a surviving bucket. So the registry needs no independent survival. It stays in-cluster, where its object store already is. The backup store is the opposite case, and it goes off-cluster in production for exactly that reason.

**The cache is filled before the cluster exists, and the local nodes have no fallback.** `cluster-up` warms zot from a generated list, one image at a time, with nothing waiting on it. The nodes then read locally. A miss fails loudly and names the image. It does not become a slow direct pull that differs per machine.

A second upstream endpoint looks like a safety net, but it cannot act as one. containerd falls through to the next endpoint only on a fast failure. A saturated mirror fails by timing out, and that ends the pull. The only result is an image path that varies with the network, so no second endpoint is configured.

**This is not an authorization boundary.** The allow-list belongs to Kyverno, per [ADR-0113](0113-supply-chain-security.md), and that separation is deliberate. If a cache silently became an authorization boundary, nobody could safely flush it. Being the only *route* is a determinism property. What may run is still the question of admission.

**The warm list is generated, never written by hand.** This disqualifies the push-filled mirror above, not the mirroring itself. `just gen-image-allowlist` renders every chart and emits two outputs:

- the repository allow-list of Kyverno
- `infra/local/image-refs.txt`, the full references that the warm reads. Its `deployed` tier holds the images that only a deployed environment renders, and the site bundle reads the whole file

One render gives both outputs, and CI checks them for drift. So the warm set cannot fall behind the charts. An image behind a conditional in a chart is as visible as any other.

**Docker Hub is `onDemand` only, and is never polled.** It rate-limits pulls and does not support catalog listing. So a scheduled sync walks a catalog that is not there, and spends the rate limit to find that out.

**This covers only image pulls, and not all of them.** `kind` downloads its node image through the docker of the host. The build path needs egress for base images and language modules. This does not touch traffic that is not images:

- chart repositories
- the git remote that Argo syncs
- ACME
- mail delivery
- DMARC reports

This reduces the number of layers that need a proxy. It does not remove the proxy or the network from a local bring-up.

### Consequences

#### Positive

- One binary on the floor, in place of five workloads and two datastores.
- Registry durability is object-storage durability. A registry rebuild is a redeploy, not a restore.
- Signatures and SBOMs live with their images, so the admission check of [ADR-0113](0113-supply-chain-security.md) is a registry read.

#### Negative and Risks

- **The registry is on the critical path for pod starts.** A registry outage stalls scale-ups and node replacements for uncached images. Statelessness backed by object storage mitigates this, because it makes recovery a redeploy.
- **zot is a younger project than Harbor**, with a smaller operator population. This is accepted under principle 4 on exit cost: images can be pushed again, and the OCI API is the interface. **The exit cost is not the whole cost.** The operator population is a second, independent price. No new engineer has debugged this component before. So the first incident is also the first hour that anyone spends inside it. [ADR-0200](0200-cluster-topology.md) openly accepts the same class of cost for Talos. It is paid at the worst moment, not at adoption.
- **The console reads. It does not administer.** The `ui` and `search` extensions of zot serve the catalogue at `zot.ops.<host>`, per [ADR-0306](0306-trust-tiers-and-urls.md). This shows what is in the registry without a shell. Projects, quotas, and retention stay committed files, and no screen writes them. Scripted inspection is a `crane` or `cosign` call. CVE scanning is a sub-key of the same extension, and it is off. It pulls a vulnerability database on a schedule, and scanning belongs to the merge gate, per [ADR-0203](0203-policy-enforcement.md).
- **The console does not ask for a second login.** The access policy of zot is one configuration for one process. Without a fix, a browser that passed the ops gate would meet the same htpasswd that the distribution API uses. An anonymous read policy would remove the prompt, but it would open every pull on `registry.<host>`. So the credential is presented for the browser instead. A small reverse proxy runs in the zot pod. It adds the `Authorization` header of the pull identity and serves the `zot.ops.<host>` origin, per [ADR-0306](0306-trust-tiers-and-urls.md). The `registry.<host>` origin still reaches zot directly, and its clients authenticate as before. The proxy adds the header on the console path only.
- **Robot credentials are long-lived** where the forge cannot mint short-lived ones. [ADR-0116](0116-forge-and-pipelines.md) records the same constraint for signing identity.

#### What would change this decision

| Change | Effect |
| --- | --- |
| The forge is replaced | **None.** No bundled forge registry is eligible, whichever forge it is, for the coupling reason above |
| Multi-tenancy, quotas, or replication becomes a requirement | **Decisive.** Harbor was rejected for carrying those capabilities. A need for one of them means the concern grew past what a single-instance registry answers |
| The registry needs an administrative console for a non-engineer | **Decisive.** The console above reads the catalogue. A surface that writes projects, quotas, or retention is the capability that Harbor was rejected for carrying |
| Scanning is wanted at the registry, not in CI | **None.** [ADR-0203](0203-policy-enforcement.md) assigns provenance to admission and scanning to the merge gate. A move here would be a policy-layer change, not a registry choice |
| The image estate outgrows one instance per environment | **None** on the component, and decisive on its topology. zot mirrors in the same config file, which is the recorded seam |

## Rules

- CI cosign-signs every first-party image with the platform key pair. Every first-party image carries an SBOM and a provenance attestation. `(CI: ci-sign)`
- Commits are signed by a different mechanism. [ADR-0116](0116-forge-and-pipelines.md) holds the rule. The cosign key signs images only.
- Vulnerability scanning is a merge gate in CI. Neither the registry nor the cluster scans.
- The signing private key exists only as a SOPS-encrypted secret, and only CI decrypts it. The public key is committed, and the Kyverno policy names it. The private key is never held by a person and never stored unencrypted. There is one platform key pair, not one per environment, because an image is built once and the same digest goes through every environment.
- Kyverno rejects at admission any image that lacks a valid signature or is referenced by a floating tag. `(enforced: Kyverno)`
- All images are digest-pinned. `(CI: lint-floating-tags; enforced: Kyverno)`
- The one exception is the design image of [ADR-0701](0701-product-design-and-discovery.md). Its manifest names the commit tag `pr-<n>-<sha>`, and admission verifies its signature and pins the pod to that digest. `(enforced: Kyverno)`
- A `design/` image runs only in a `design-pr-<n>` namespace. `(enforced: Kyverno)`
- Third-party images are pinned by digest and allow-listed. Upstream signatures are verified where the publisher provides them. `(CI: lint-image-allowlist; enforced: Kyverno)`
- Admission policy is committed YAML that Argo CD reconciles, never applied by hand.
- Images are stored in a self-hosted zot registry backed by object storage.
- Registry configuration is a committed file. Projects, quotas, and retention are never set through an API call or a UI.
- A first-party image tag is deleted once no environment's values pin it and it is outside the rollback window of the last ten commits. `(CI: ci-prune-registry)`
- The registry console is served at `zot.ops.<host>` behind the ops forward-auth. The own credentials of the registry gate the distribution API at `registry.<host>`, never an operator session, per [ADR-0306](0306-trust-tiers-and-urls.md).
- The registry of every environment is zot, including the local tiers. There it runs as a host container beside the cluster, per [ADR-0600](0600-local-development-loop.md). Anonymous access and directory storage are permitted there and nowhere else.
- The local registry mirrors only repository paths with a namespace, so a first-party name never reaches an upstream.
- The local nodes pull from that registry and from nowhere else. No upstream is configured as a fallback endpoint, and `cluster-up` warms the registry before it creates the cluster.
- The warm set is generated from the charts together with the allow-list of Kyverno, never written by hand. `(CI: lint-image-allowlist)`
- The image list holds every third-party image that any environment renders. The site bundle reads it, so a closed site needs no image copied by hand. `(CI: lint-image-allowlist)`
- CI starts each local cluster in strict mode, which syncs only the repositories of the image list. A local cluster stays open, and `cluster-up` warns about each repository that the list misses. `(review)`
- Signatures, SBOMs, and provenance are OCI referrers on the image they describe, per [ADR-0113](0113-supply-chain-security.md). `(ref: OCI 1.1)`
- Vulnerability scanning runs in CI, not in the registry.
- Forge variables set the registry that the pipeline pushes to. It is never written into a workflow.
- Deployments reference images by digest, per [ADR-0112](0112-release-and-versioning.md). `(enforced: Kyverno)`
