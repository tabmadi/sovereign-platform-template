# ADR-0116: Source Control and CI Platform

- **Status:** Accepted
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0100](0100-toolchain.md), [ADR-0113](0113-supply-chain-security.md), [ADR-0117](0117-updates-and-setup-modes.md), [ADR-0201](0201-gitops.md), [ADR-0202](0202-secrets.md), [ADR-0207](0207-cluster-storage.md), [ADR-0601](0601-testing-strategy.md)
- **Decides:** Forgejo is the forge and Forgejo Actions the pipeline runner, entered through `just` recipes so the forge stays cheap to leave.

## Context

Principle 3 of [ADR-0000](0000-foundations.md) makes source control and CI a first-class decision, not a signup. A forge bundles four concerns that a managed provider hides:

- the repository
- the review record
- the pipeline
- the identity that signs artefacts

The pipeline builds and signs artefacts, per [ADR-0113](0113-supply-chain-security.md). So whoever runs it decides what the platform can prove that it built.

A managed forge is the one dependency that pinning or a contract cannot reconcile with principle 3. The reason is that the trust root is the thing that is outsourced.

## Decision drivers

1. **Operational sovereignty**, per principle 3 of [ADR-0000](0000-foundations.md). Source, review, and build run on infrastructure that the organisation controls.
2. **Thinnest viable platform**, per principle 2. A forge is one component. A suite that arrives with its own datastore fleet is a different purchase.
3. **Exit cost stays low**, per principle 4. The pipeline definition must not become the place where build logic lives. If it does, leaving means rewriting the pipeline, not re-pointing it.
4. **One primitive per concern**, per principle 5. Source, review, and pipelines are one purchase or several. Each additional system is operational surface that the platform team carries.
5. **The build environment is part of the supply chain**, per [ADR-0113](0113-supply-chain-security.md). Whoever runs the pipeline can change what is built, whatever is signed after it.

## Considered options

### The forge

| Option | 1 Sovereignty | 2 Thin floor | 3 Cheap to leave | 4 One primitive per concern | Verdict |
| --- | --- | --- | --- | --- | --- |
| **Forgejo with Forgejo Actions** | **Yes. Self-hosted, GPL-3.0-or-later, under the non-profit Codeberg e.V.** | **One Go binary and a Postgres** | **Yes. Actions reads the workflow syntax of GitHub** | **Yes. CI is built in** | **Chosen** |
| Gitea with Gitea Actions | Yes, self-hosted. A company, Gitea Ltd, steers it | The same | The same | The same | Rejected. The technical rows tie, and governance is the only difference, per principle 4 of [ADR-0000](0000-foundations.md). It is the runner-up |
| Gogs | Yes | One Go binary | No CI | No. A second CI engine | Rejected on driver 4 |
| GitLab CE | Yes | No. Gitaly, Redis, Sidekiq, Postgres, and several web services | Its own CI syntax | Yes | Rejected on driver 2 |
| A forge with a separate CI engine: Woodpecker, Tekton, or Argo Workflows | Yes | Two components | Each has its own syntax | No | Rejected on driver 4 |
| A managed forge | No. A third party holds the identity that signs | Nothing to run | Yes | Yes | Rejected on driver 1. It is the start, per *Provider-hosted workflows are the start* |

Sources:

- Forgejo, its licence, and its home at Codeberg e.V.: [Forgejo](https://forgejo.org/), [LWN, Forgejo moves to GPL](https://lwn.net/Articles/986998/).
- Forgejo Actions reads the GitHub workflow syntax: [Forgejo docs, Actions](https://forgejo.org/docs/latest/user/actions/overview/).
- Gitea Ltd and the Gitea project: [Gitea, the company](https://about.gitea.com/).
- The components of GitLab: [GitLab docs, architecture](https://docs.gitlab.com/development/architecture/).
- Gogs has no built-in CI: [Gogs](https://gogs.io/).

### The two tools the pipeline runs on

| Concern | Option | 2 Thin floor | 5 The build environment is pinned | Verdict |
| --- | --- | --- | --- | --- |
| Image builds | **BuildKit, through buildx on the Docker of the runner** | **Yes. The runner already has Docker for kind** | **Base images by digest, Go modules by `go.sum`** | **Chosen** |
| Image builds | Nix with `dockerTools`, from the same `flake.lock` as the dev shell | Yes | Yes, every input of the build, down to the system libraries, per [ADR-0100](0100-toolchain.md) | The next candidate. It wins on driver 5. The switch rewrites the image path of every tier: CI, `cluster-add`, and the preview |
| Image builds | Buildah or Kaniko | Yes | The same as BuildKit | Rejected. They add a second builder beside the Docker that the runner holds |
| Local workflow runs | **act** | **One binary** | **Not applicable** | **Chosen. A recipe runs most checks directly, and `act` covers the workflow wiring** |
| Local workflow runs | A push to a branch, or a runner on the workstation | Yes | Not applicable | Rejected. Each run costs a push or a second runner |

Sources:

- BuildKit is the builder of Docker: [Docker docs, BuildKit](https://docs.docker.com/build/buildkit/).
- Image builds with Nix: [nixpkgs manual, dockerTools](https://nixos.org/manual/nixpkgs/stable/#sec-pkgs-dockerTools).
- Buildah and Kaniko: [Buildah](https://buildah.io/), [Kaniko](https://github.com/GoogleContainerTools/kaniko).
- act runs workflows locally: [act](https://github.com/nektos/act).

## Decision

| Concern | Decision |
| --- | --- |
| Forge | **Forgejo**, self-hosted on its own host, with its Postgres on that same host |
| Pipelines | **Forgejo Actions**, with runners on infrastructure we control |
| Workflow content | checkout, toolchain setup, then `nix develop --command just <recipe>`, or `nix develop .#<shell> --command just <recipe>` for a small dev shell. Logic does not live in YAML |
| Review record | pull requests on the forge. Branch protection and required checks are configuration in the repository, per principle 1 of [ADR-0000](0000-foundations.md) |
| Registry | **not** the package registry of the forge. [ADR-0113](0113-supply-chain-security.md#image-registry) decides it separately |

**Workflow YAML is a portable subset.** Its steps are `actions/checkout`, the own composite setup action of the repository, which installs Nix, and `just` recipes in the dev shell. That subset runs on Forgejo Actions and on the provider-hosted workflows in `.github/workflows/`. This makes the forge cheap to leave in either direction. The one exception is `check.yml`, the [quality gate](https://glossary.istqb.org/en_US/term/quality-gate) that every template copies unchanged. It installs Nix with its own step and runs on `ubuntu-latest`.

**A runner gives an ubuntu job a machine, not a container.** Every platform workflow runs on `ubuntu-26.04`, and `check.yml` runs on `ubuntu-latest`. The runner offers both labels, and each one names the machine itself. The portable subset assumes what a provider-hosted job gets: a host with Docker, whose loopback and filesystem the job owns. A job that starts kind publishes its API and a registry on loopback, and bind-mounts its checkout. Inside a job container, neither the loopback nor the filesystem belongs to the host. So a Forgejo runner executes jobs on a dedicated machine that holds nothing else. It never uses a workload-cluster node, because a job controls the Docker of that machine, which is root on it. A machine that runs two jobs at once has one registry port and one set of edge ports. So in CI, `cluster-up` waits while another job holds them, and `cluster-down` removes only its own.

**CI capacity is its own concern, apart from the test strategy of [ADR-0601](0601-testing-strategy.md).** A full-platform job runs a cluster, and the etcd of that cluster needs a fast disk. The [etcd hardware guide](https://etcd.io/docs/v3.6/op-guide/hardware/) names a slow disk as a threat to cluster stability. A runner that shares its disk and CPU with other work meets the [noisy neighbor antipattern](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/noisy-neighbor/noisy-neighbor): the other work slows every job on it. The suite then fails for reasons outside the change. So a runner machine runs one full-platform job at a time, on hardware that it shares with no other system.

### Provider-hosted workflows are the start

A new project needs CI from its first commit. At that point, no cluster exists to run a forge on. So the workflows under `.github/workflows/` are the bootstrap path, not a competing decision. A project that runs its own forge chooses the `forgejo` mode of [ADR-0117](0117-updates-and-setup-modes.md). That mode moves the workflows to `.forgejo/workflows/`, the folder that Forgejo reads first. It drops the `permissions` keys that Forgejo ignores, and it pins `upload-artifact` to v3, the last version that Forgejo accepts. No step changes.

| Field | Value |
| --- | --- |
| **Trigger** | the platform cluster serves its first environment |
| **Extension point** | ✓ the thin-YAML rule above. A move re-targets the same recipes, and does not rewrite pipeline logic |
| **Cost if adopted late** | the pipeline migration is flat, because the thin-YAML rule makes it a re-target, not a rewrite. **The review record is not flat.** Pull requests, review comments, and issues are native to the forge and do not travel with a `git push`. So that body grows for as long as the decision waits. Until the move lands, sovereignty is also only asserted, not held |

### Signing identity

[ADR-0113](0113-supply-chain-security.md) signs with a key pair held in SOPS, not against a third-party certificate authority. The purpose is that the signing identity does not depend on which forge runs the pipeline. A forge move re-targets the workflow and leaves the trust root untouched.

Forgejo does mint [per-job OIDC tokens for Actions](https://forgejo.org/docs/latest/user/actions/security-openid-connect/), together with ephemeral runners. That capability is available for anything that wants a short-lived workload identity. It does not sign images.

## Where the forge runs

**The forge runs outside the workload cluster, on its own host.** [ADR-0207](0207-cluster-storage.md) makes the same decision for the production object store, for the same reason. A component that exists to recover a cluster must not share the failure domain of that cluster.

The forcing argument is circularity. Argo CD reconciles the platform from git, and git lives in the forge. In the cluster, Argo would deploy the forge. So a full-cluster loss leaves nothing to reconcile *from*, and recovery starts with a manual rebuild of the forge from a backup. Outside the cluster, Argo syncs from a forge that Argo never deployed, and the cycle is gone.

**Its database goes with it.** Take a forge on its own host whose Postgres is the CNPG of the workload cluster. It has moved the binary and left the state behind. The same cluster loss still takes the repositories, the pull requests, and the review record. The recovery still starts with a database restore from a backup, before anything can reconcile. The forge host has its own Postgres for the same reason that the forge has its own host.

| | In the workload cluster | Outside it |
| --- | --- | --- |
| Recovery from full-cluster loss | rebuild the forge first, by hand, from a backup | the source is already there, and Argo reconciles |
| Bootstrap order | the forge must be installed imperatively before Argo, like Argo itself | no ordering constraint at all |
| Operational cost | one fewer host | one more host, patched and backed up separately |
| Blast radius of a cluster mistake | takes the source of truth with it | does not |

The cost is a host. Someone patches it, backs it up, and monitors it outside the own observability of the platform. The platform already pays the same price for the object store.

**zot is the same question with a different answer.** The registry is on the critical path for every pod start. So during a cold start, an in-cluster registry cannot serve the cluster it lives in. Unlike the forge, it holds no source of truth. It is backed by object storage, and a redeploy rebuilds its contents, per [ADR-0113](0113-supply-chain-security.md#image-registry). It needs its **bucket** to be outside the cluster. [ADR-0207](0207-cluster-storage.md) already requires this in production. The registry itself stays in-cluster.

### The forge and the runner machines

Both machines are NixOS configurations of this flake, on the server base of tabkit, per [ADR-0100](0100-toolchain.md). `infra/forge-host/forge.nix` runs Forgejo and its Postgres. `infra/runner/runner.nix` runs Docker and one forgejo-runner unit for each instance. `flake.lock` pins every version on both, so no machine downloads a release of its own. A deploy applies every change, and `infra/forge-host/README.md` gives the steps, in the forgejo mode.

A secret of either machine never enters the Nix store. The signing key and the tokens are files that a data step writes on the machine.

## Consequences

### Positive

- Source, review, pipelines, and the build identity run on controlled infrastructure. Axis B of [ADR-0000](0000-foundations.md) is held, not only asserted.
- Forgejo Actions reuses the workflow syntax that is already in the repository. So the migration re-targets, and does not rewrite.
- There is no second CI engine. The database of the forge is a single Postgres on the forge host. That is the one place where it does not re-enter the failure domain of the cluster.

### Negative and Risks

- **The forge joins Core.** A forge outage blocks merges and builds. Argo CD keeps reconciling from the last synced commit, so a forge outage does not stop the running system.
- **Self-hosted runners are compute that the platform team owns**, including their cache and their isolation. Execution of untrusted PRs is a policy question. A public repository must answer it before it enables such execution.
- **The pipeline feature set of Forgejo is behind the provider it imitates.** The thin-YAML rule limits the exposure: the surface in use is checkout, setup, and a task call.

## Rules

- The forge is Forgejo, self-hosted on a host outside the workload cluster it serves, with its Postgres on that host. *Where the forge runs* gives the reason.
- Pipelines run on Forgejo Actions, with runners on controlled infrastructure. No second CI engine is introduced, per principle 5 of [ADR-0000](0000-foundations.md).
- A runner offers the labels `ubuntu-26.04` and `ubuntu-latest`, and it executes their jobs on a dedicated machine. It never runs them inside a job container or on a workload-cluster node.
- A runner machine runs one full-platform job at a time, on hardware that it shares with no other system.
- The forge and the runner are NixOS machines, built from `infra/forge-host/forge.nix` and `infra/runner/runner.nix`. A deploy applies every change. `(CI: ci)`
- A secret of the forge or the runner never enters the Nix store. A data step writes it on the machine.
- The repository lives at `forge.<apex>/platform/<project>`. An organisation owns it, never a person, and Argo CD reconciles from that URL.
- Workflow YAML checks out, sets up the toolchain, and calls a `just` recipe. Pipeline logic is not written in YAML. `(CI: lint-thin-workflows)`
- Branch protection and required checks are configuration in the repository, never set through the forge UI, per principle 1 of [ADR-0000](0000-foundations.md). On GitHub, `just ruleset` applies `.github/ruleset.json`, and the promotion commit pushes with the token of GitHub Actions, the one bypass actor. On Forgejo, `just forge-apply` applies `infra/forge/branch-protection.yaml`.
- The default branch takes a direct push from one identity only: the `ci` machine user. Its `PROMOTE_TOKEN` pushes the dev and staging promotion commit, per [ADR-0201](0201-gitops.md). Every other change reaches the branch through a reviewed pull request.
- **Every commit on the default branch is signed**, by the forge or by the `ci` machine user. Branch protection sets `require_signed_commits`, and Forgejo checks it on each push.
- Pull requests merge by squash only. Each commit on the default branch is one reviewed pull request. Its title is the pull request title and the pull request reference, and it has no body. `.forgejo/default_merge_message/SQUASH_TEMPLATE.md` sets this message. The repository settings in `infra/forge/branch-protection.yaml` turn the other merge styles off.
- The forge signs each squash commit with its own key, and `repository.signing` `MERGES` is `always`. The default value also needs signed branch commits, so the forge would sign no merge of a contributor. Contributors need no key.
- `ci` signs its promotion commits with its own key, which is a SOPS secret that only CI decrypts, per [ADR-0202](0202-secrets.md). The public half is a key of the `ci` account, and its email is a listed email of that account.
- Forgejo has no linear history rule, so a direct push can still add a merge commit.
- Contributors work in a fork. The Developers team only reads the repository's code, so only the Owners team and the `ci` machine user push a branch to it.
- Only the Owners team and the `ci` machine user merge into the default branch. `ci` merges the prod pin pull request, per [ADR-0201](0201-gitops.md).
- An approval counts toward the required review only when it comes from the Owners team or the Developers team.
- Container images are published to the registry in [ADR-0113](0113-supply-chain-security.md), not to the package registry of the forge.
