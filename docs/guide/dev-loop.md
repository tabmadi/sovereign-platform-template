# The local development loop

This page is how to use [ADR-0600](../adr/0600-local-development-loop.md). There are two tiers. This page tells you:

- which tier to pick
- how to run a service, and how to be logged in
- what each tier cannot tell you, by design

## Pick a tier

| You are | Run | Cost |
| --- | --- | --- |
| writing service code | `just server` in the service's folder | seconds. No Docker and no image build |
| working on the UI | `just up`, `just mock-start`, and `just dev-frontend` | the same, plus a mock of the committed contract |
| changing charts, sync waves, or anything Argo delivers | `just cluster-up` | minutes. It is the whole platform |
| about to open a PR | `just cluster-up`, then `just e2e` | the configuration that CI runs |

Only one tier serves at a time, because both use port 8443. Run `just down` before `just cluster-up`, and `just cluster-stop` before `just up`.

## The inner loop

`just up` starts the floor as host processes:

- Postgres, Kratos, and Oathkeeper
- Mailpit, which catches the mail that Kratos sends
- the edge, at `https://dev.localtest.me:8443`
- the committed test identities

Kratos, Oathkeeper, and the edge run the configuration that the charts render. Only the addresses differ from the cluster.

Everything else is opt-in. **The service that needs a dependency declares it.** There are no profiles to pick from, and no table to keep correct.

```sh
(cd services/orders && just migrate)
(cd services/orders && just server)    # starts Postgres, OpenFGA, and Temporal first
(cd services/orders && just worker)    # also starts catalog and payment, which the saga calls
```

`just svc <name>` starts a callee from source on its registered port. It runs the migrations first, as the init container does in the cluster.

`lint-service-deps` checks the `depends` lists against the code. So a dependency that the code has and the list does not have fails in CI. It does not cause a confusing failure at run time.

| Command | Does |
| --- | --- |
| `just native-status` | lists every process and its state |
| `just native-logs <process>` | shows the last lines of one process, such as `kratos` or `svc-catalog` |
| `just down` | stops every process. The data of Postgres stays |

Call a service through `https://dev.localtest.me:8443/api/<resource>`, not on its port. **A call to the port sends your service forged identity headers.** Through the edge, Oathkeeper sends the real ones.

To run a service in the cluster, use `just cluster-add <service>` on the full tier. It builds the image from your working tree and pauses the Argo auto-sync of that app. `just cluster-remove <service>` turns the auto-sync on again.

## Trust the local CA

Both tiers serve a certificate from one mkcert CA on your machine. The first `just up` or `just cluster-up` creates it.

1. Run `mkcert -install` once. It asks for the password of your machine.
2. Restart the browser.

After that, the browser trusts both tiers. `just dev-frontend` makes Node trust them too.

## Be logged in

There is no bypass. Adding one blocks review, per `lint-auth-inline`. Both tiers run the real Kratos, and both seed the committed test identities when they start:

| Identity | Credentials | Level | Gives you |
| --- | --- | --- | --- |
| admin | `admin@localtest.me`, password `1st Password!` | AAL2: password and TOTP | the ops hosts. This is the everyday full-tier account |
| operator | `operator@e2e.localtest.me`, password `0perator-e2e-Sessi0n!` | AAL2: password and TOTP | the same ops hosts. This is the e2e fixture, created again for each suite run |
| user | `user@e2e.localtest.me`, password `Pr0duct-e2e-Sessi0n!` | AAL1: password | the product surface |

`admin` is created once, and nothing changes it after that. On the full tier it is also the first operator that every environment seeds, per [ADR-0304](../adr/0304-identity-and-authorization.md). Every e2e run creates `operator` and `user` again, so the runs are deterministic. So do not build a workflow around their session.

Log in at `https://dev.localtest.me:8443/auth/login`. The ops hosts exist only on the full tier, at `https://<name>.ops.dev.localtest.me:8443`. They answer `401` until you log in.

The second factor is enrolled at run time, not imported, because Kratos cannot import a TOTP credential. The first login with an operator account takes you to the settings flow once, to enrol it.

In the inner loop, an identity gets its org only when the orgs service runs. Run `just svc orgs`, then `just down` and `just up`, so the seed calls it.

## UI work: the mock

```sh
just up
just mock-start     # Prism, serving apps/frontend/public/devportal/openapi/internal.json
just dev-frontend   # next dev on :3000, behind the edge
```

Open `https://dev.localtest.me:8443` and log in as `user`. `just mock-logs` shows the useful part: unmatched routes, and bodies that fail the spec. `just mock-stop` sends `/api` to the services again.

The mock takes over every `/api` route of a service. So it works whether a service runs or not. It sits **behind the real edge** and the real middleware chain. So the request path is the production path: TLS, identity-header stripping, forward-auth, and security headers.

To build a screen for a new API, add the operation to `services/<svc>/openapi.yaml`. Then run `just gen` and `just mock-start`. The mock serves the new operation from its examples.

By design, the mock does not:

- **serve identity.** It returns no `401`, knows no session, and sends no identity headers. Auth behaviour comes from Kratos and Oathkeeper, which are already in the floor.
- **keep state.** Two POSTs return the same thing. Nothing persists, and nothing moves forward. The `status` of a workflow stays at the value in the example.
- **serve a `cluster` endpoint.** Its spec is the `internal.json` projection, which leaves out every east-west operation, per ADR-0303. So a screen that reads an east-west service, such as the analytics screen, shows data only in fixture mode: `NEXT_PUBLIC_FIXTURES=1`.
- **answer an error as the service does.** A request without `Api-Version` gets `422` from the mock and `400` with a problem document from the service.
- **act as a test fixture.** It is forbidden in `test`, `ci-affected`, and the e2e and visual suites. A suite that passes against a mock has only tested the mock.

Its only input is the committed projection. So if a response is wrong, fix it in `services/<svc>/openapi.yaml` and regenerate. This is the purpose: the accuracy comes from the contract, and the whole team gets it there.

## What each tier cannot tell you

**The inner loop cannot tell you:**

- whether it works on the real datastores. Its Postgres is a plain server, not CNPG. It has no pooler, no failover, and no backups. Its stand-ins for Temporal and OpenFGA keep no data after `just down`.
- whether the delivery works. Nothing here reconciles from git. So sync waves, ApplicationSet generators, and secret materialisation stay untested.
- whether a service obeys its NetworkPolicy. No cluster runs, so nothing enforces a policy.

**The full tier cannot tell you:**

- whether your uncommitted change works, unless you put it there. Argo reconciles the committed `master`, not your working tree. Use `cluster-add` or a branch `targetRevision`, per [guide/gitops-local.md](gitops-local.md).
- whether it survives scale. Everything runs at one replica through the `local` values overlay. So a bug that needs two of something does not appear.

**Neither tier tells you about node count or the multi-node failure modes.** Neither tier is a performance measurement: everything shares the CPU of one machine with your compiler. For load tests, run `just perf` against the full tier. Even that gives only a relative number.

## HTTP proxies

Follow the [egress guide](../egress.md) before the first `nix develop` on a restricted network.

## When it breaks

| Symptom | Try |
| --- | --- |
| `just up` says that port 8443 is taken | the full tier runs. `just cluster-stop` first |
| a process of the inner loop failed | `just native-logs <process>` names the cause |
| a service answers 500 on a fresh database | `just migrate` in its folder |
| a pod is stuck pulling | `just cluster-up`. It warms the registry again, then converges |
| the full tier routes nothing after a reboot, with 502 at `/` | `just cluster-heal` |
| everything acts strangely and you want the time back | `just cluster-down` or `just down`, then start the tier again |
| the edge answers 404 for a service you deployed | check that Argo did not revert it: `kubectl -n argocd get app` |

Disk is the usual cause when the full tier half-works. The node evicts pods and garbage-collects images that it cannot pull again. Run `docker system prune`, then rebuild, in that order.

## Read the API

`just api-docs` shows `internal.json` in a local RapiDoc page. It needs no tier and no login. The page reaches only its own local server, so the document stays on your machine.

## Where the rules are

[ADR-0600](../adr/0600-local-development-loop.md) holds the decision and its consequences. This page is how to use it. [guide/gitops-local.md](gitops-local.md) covers tests of uncommitted infrastructure. [guide/first-change.md](first-change.md) is the end-to-end walk through adding something.
