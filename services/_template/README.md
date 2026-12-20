# `_template` service

The starting skeleton for every backend service. **Do not edit this directory to add features.** Copy it to `services/<your-name>/` and strip the build tags. `tabkit-ops new-service <name>` does this for you.

## Contents

| Path | Purpose |
| --- | --- |
| `openapi.yaml` | The service contract, per ADR-0303. It is the source of truth. |
| `requirements.md` | What the service must do, as EARS requirements that tests cite, per ADR-0602 |
| `cmd/server/main.go` | HTTP server entry point. It calls `obs.Init`, `dbmw`, and the other wiring. |
| `cmd/worker/main.go` | Temporal worker entry point, per ADR-0302 |
| `internal/handlers/` | Implements the ogen-generated `Handler`. It reads and writes through the sqlc store |
| `internal/workflows/` | Owned Temporal workflows, per ADR-0302 |
| `internal/activities/` | Owned Temporal activities |
| `internal/store/queries/` | sqlc input: SQL files, per ADR-0300 |
| `internal/store/` | Generated sqlc output: typed Go |
| `migrations/` | dbmate migrations, per ADR-0300 |
| `sqlc.yaml` | sqlc config for this service |
| `justfile` | The recipes of the service: `server`, `worker`, `test`, `lint`, `migrate`, `generate`, and `build` |
| `Dockerfile` | Multi-stage build with a `CMD` build arg, per ADR-0111 |

## Checklist for a new service

`tabkit-ops new-service` copies the skeleton. It cannot decide the items below for you. The service contract in [ADR-0600](../../docs/adr/0600-local-development-loop.md) gives the full reasons. `just lint-service-contract` fails on any item you miss.

1. **Register a local port** in `scripts/lib/ports.sh`. Set the same `PORT` in its `justfile`. The skeleton ships `80XX`, so the lint fails until you do. Ports must be unique, and `:8080` is reserved for the local edge mapping.
2. **Trim `dep-*`** to what the service reads. Drop `dep-temporal` if there is no worker, and `dep-postgres` if there is no database.
3. **Add `svc <name>`** for every other service that you call over HTTP. If you miss one, the service starts cleanly and then fails on the first outbound call.
4. **Write `.env.example`** with every variable that you read. It creates a fresh clone's `.env`, so an unlisted variable gets a default with no warning.
5. **Add a values file per environment** under `infra/gitops/services/<env>/values/`. This step deploys the service. The ApplicationSet generates one Argo Application *per values file*. If you skip an environment, the service is absent there and nothing reports it. If that is on purpose, declare `# platform/not-deployed: <env>` in its `justfile` instead.
6. **Decide your edge exposure** in those values: `ingress.enabled`, `ingress.resources`, and `networkPolicy.allowFrom` for east-west callers. An internal service must set `networkPolicy.allowFromGateway: false`. `services/authz` is a worked example.
7. **Write `requirements.md`** under a new prefix, and cite each ID in a test name, per [ADR-0602](../../docs/adr/0602-behaviour-requirements.md). `just lint-prose` fails while the prefix is `TPL` or a requirement has no test.
8. **Replace this README** with one that describes the purpose of the service.
9. **Keep what the skeleton gives you.** The service lives at `services/<name>/`, with the same name everywhere, because `cluster-add` resolves names by it. It exposes `server`, `test`, `lint`, and `build`, plus `worker`, `migrate`, and `generate` when it has them, because CI and `cluster-add` call them by name. It ships a `Dockerfile`, so CI and `cluster-add` build the image by one path. It binds `httpmw.ListenAddr()`, which is `:8080` in the cluster, where the chart, the IngressRoutes, and the NetworkPolicies expect it.

## Standard tasks

```sh
just server     # HTTP server
just worker     # Temporal worker
just test
just lint
just migrate    # dbmate up
just generate   # sqlc and openapi codegen
just build      # go build
```

## Build tags

Every `*.go` file in this directory has `//go:build _template`. This keeps the template out of the repo-wide `go build ./...`. When you scaffold a new service, `tabkit-ops new-service` strips these tags.
