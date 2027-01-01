# Every task, per ADR-0103 and ADR-0111. A recipe that calls a tool runs only inside the dev shell of flake.nix.
# A recipe name is `group-member`. What a recipe acts on is an argument: `just cluster-add catalog`.

set shell := ["bash", "-euo", "pipefail", "-c"]
set positional-arguments

import? 'template/justfile'
import? 'infra/hypervisor/justfile'
import? 'infra/forge-host/justfile'

# List the recipes
default:
    @just --list

# Build the dev shell, install the locked dependencies, and install the git hooks
setup:
    nix develop --command just setup-node

# Fetch every tool of the dev shell now, before work offline. Otherwise each one is fetched on its first use
tools-fetch: in-shell
    tabkit-tools fetch

# Install the locked node_modules of the workspace, in the hoisted layout that Next.js and the checks of flake.nix use
setup-node: in-shell
    bun install --frozen-lockfile --linker=hoisted

# Turn this copy into a project: answer the seven questions, rename, and apply the setup modes, per ADR-0117
init *args:
    bash scripts/project-init.sh "$@"

# Set up a fresh checkout: dependencies, .env, and the SOPS keys of a new project. It runs again safely
bootstrap: setup-node
    tabkit-ops bootstrap

# Start the inner loop as host processes: Postgres, Kratos, Oathkeeper, Mailpit, and the edge, per ADR-0600
up: in-shell
    tabkit-ops native up

# Stop every process of the inner loop
down: in-shell
    tabkit-ops native down

# Show the processes of the inner loop and their state
native-status: in-shell
    tabkit-ops native status

# Show the last lines of one process of the inner loop, such as `just native-logs kratos`
native-logs process: in-shell
    tabkit-ops native logs {{ process }}

# Postgres is in the floor of the inner loop. A service lists its own dependencies
dep-postgres: up

# Start the Temporal dev server in the inner loop
dep-temporal: in-shell
    tabkit-ops native start temporal

# Start the in-memory OpenFGA in the inner loop
dep-openfga: in-shell
    tabkit-ops native start openfga

# Make one service answer on its registered local port, such as `just svc catalog`
svc service: in-shell
    tabkit-ops native svc {{ service }}

# Create or resume the local cluster, which runs the platform charts, per ADR-0600
cluster-up: in-shell
    tabkit-ops cluster up

# Run a service natively with the decrypted secrets of an environment, per ADR-0202
secrets-run env service: in-shell
    sops exec-env infra/gitops/platform/{{ env }}/secrets/platform.enc.yaml -- just --justfile services/{{ service }}/justfile server

# Apply the host-only edge glue again: the catch-all route to the host next dev, and the EndpointSlice behind it
[private]
cluster-glue: in-shell
    tabkit-ops cluster glue

# Stop the nodes of the cluster and keep them, so the next cluster-up resumes with no new pull
cluster-stop: in-shell
    tabkit-ops cluster stop

# Delete the cluster and its image cache
cluster-down: in-shell
    tabkit-ops cluster down

# Recover a cluster after a host reboot, when pods cannot reach the API
cluster-heal: in-shell
    tabkit-ops cluster heal

# Show what runs in the cluster and how to reach it
cluster-status: in-shell
    tabkit-ops cluster status

# Test the dataplane from a pod in the current kubectl context. A 401 from the API is success. A failed name lookup means that Service routing is dead
dataplane-probe: in-shell
    kubectl run "probe-$(date +%s)" --rm -i --restart=Never --image=docker.io/library/busybox:1.37 -- \
      sh -c 'wget -T10 -O/dev/null https://10.96.0.1:443/version; nslookup kubernetes.default.svc.cluster.local'

# Check that a tier is up and serving, per ADR-0600. VERIFY_HOST=<apex> checks a deployed environment
verify: in-shell
    bash scripts/verify.sh

# Copy the first-party images into the zot of the full tier, per ADR-0113
cluster-populate-zot: in-shell
    tabkit-ops populate-zot

# Log Docker in to REGISTRY as REGISTRY_USER. The password comes from REGISTRY_PASSWORD, never from an argument
registry-login: in-shell
    printf '%s' "$REGISTRY_PASSWORD" | docker login "$REGISTRY" --username "$REGISTRY_USER" --password-stdin

# Check this machine's egress and write the files that need root, per the egress ADR of tabkit. Pass --check to change nothing
egress-setup *args: in-shell
    tabkit-ops egress setup "$@"

# Print the Talos patch of the proxy, per the egress proxy ADR of tabkit. Each argument joins the bypass list
egress-talos *args: in-shell
    tabkit-ops egress talos "$@"

# Pause the Argo CD application controller for a live patch
argo-pause: in-shell
    tabkit-ops argo pause

# Give the cluster back to GitOps after a live patch
argo-resume: in-shell
    tabkit-ops argo resume

# Point the local bootstrap at a pushed branch, so cluster-up deploys from it. Never commit the result
argo-track branch: in-shell
    sed -i -E 's/(revision|targetRevision): master/\1: {{ branch }}/' infra/gitops/local-bootstrap/*.yaml

# Run next dev on the host, where the local edge routes `/`, per ADR-0400
dev-frontend: in-shell
    tabkit-ops dev-frontend

# Show the internal API in a local RapiDoc page, per ADR-0400. Stop it with Ctrl+C
api-docs: in-shell
    tabkit-api-docs apps/frontend/public/devportal/openapi/internal.json

# Serve the committed internal.json projection with Prism behind the inner loop's edge, per ADR-0600
mock-start: in-shell
    tabkit-ops native mock on

# Stop the API mock, so `/api` goes to the services again
mock-stop: in-shell
    tabkit-ops native mock off

# Show the requests that matched no operation and the bodies that failed the spec
mock-logs: in-shell
    tabkit-ops native logs mock

# Apply the pending migrations of every service
db-migrate *args: in-shell
    tabkit-ops db-migrate "$@"

# Build the admin console for production, per ADR-0401
admin-build: in-shell
    cd apps/admin && node --run build

# Run the admin console on :3001 with live reload. ADMIN_SERVICE_URL points it at a service, per ADR-0401
admin-run: in-shell
    cd apps/admin && node --run dev

# Type-check the admin console, per ADR-0401
admin-lint: in-shell
    cd apps/admin && node ../../node_modules/typescript/bin/tsc --noEmit -p .

# Build desk for production, per ADR-0115
desk-build: in-shell
    cd apps/desk && node --run build

# Run desk on :3002 with live reload, on its design data and with no forge, per ADR-0115 and ADR-0701
desk-run: in-shell
    cd apps/desk && DESK_FIXTURES=1 node --run dev

# Type-check desk, per ADR-0115
desk-lint: in-shell
    cd apps/desk && node ../../node_modules/typescript/bin/tsc --noEmit -p .

# Build the frontend for production, per ADR-0400
frontend-build: in-shell
    cd apps/frontend && node --run build

# Seed the committed test identities into a running Kratos, per ADR-0601
auth-seed: in-shell
    bash scripts/identity-seed.sh

# Run every generator, then format the data files they write. The edge reads no OpenAPI spec, so it has no generator, per ADR-0304
gen: gen-shared-components gen-openapi gen-openapi-public gen-zod gen-sqlc gen-admin gen-adr-rules gen-data-classes gen-image-allowlist gen-build-path gen-deferred-components gen-smoke-paths gen-parity-gaps
    dprint fmt --excludes '**/templates/**' '**/*.enc.yaml' >/dev/null

# Write the rules index and the security baseline from the Rules sections, per ADR-0203
gen-adr-rules: in-shell
    tabkit gen rules-index

# Write the machinery table in docs/reference/build-path.md, per ADR-0000
gen-build-path: in-shell
    tabkit gen build-path

# Write the deferred components of docs/reference/deferral-register.md from the Scale table of docs/operational-surface.md
gen-deferred-components: in-shell
    tabkit gen deferred-components

# The table of integration-point paths in ADR-0111, from .config/tabkit.toml, per ADR-0601
gen-smoke-paths: in-shell
    tabkit gen smoke-paths

# Write the permitted-gap table of ADR-0205 from infra/gitops/parity-gaps.yaml
gen-parity-gaps: in-shell
    bash scripts/gen-parity-gaps.sh

# Write the registry of data classes and retention, per ADR-0300
gen-data-classes: in-shell
    tabkit gen data-classes

# Write the zod schemas of each request body from the OpenAPI specs, per ADR-0303
gen-zod: gen-shared-components
    tabkit gen zod

# Write the shared error, money, and timestamp components into every spec, per ADR-0303
gen-shared-components: in-shell
    tabkit gen shared-components

# Write the Go and TypeScript clients and servers from each OpenAPI spec, per ADR-0303
gen-openapi: gen-shared-components
    tabkit-ops gen-openapi

# Write the admin page manifest from the OpenAPI specs, per ADR-0401
gen-admin: gen-openapi
    tabkit-ops gen-admin

# Write the filtered OpenAPI projections for the developer portals, per ADR-0303
gen-openapi-public: in-shell
    tabkit-ops gen-openapi-public

# Write infra/auth/openfga/model.json from the model.fga DSL, per ADR-0304
gen-authz-model: in-shell
    fga model transform --file infra/auth/openfga/model.fga --output-format json | jq -S . > infra/auth/openfga/model.json

# Write the typed Go database access from the queries of each service, per ADR-0300
gen-sqlc: in-shell
    tabkit-ops gen-sqlc

# Delete the generated SDKs and write them again, which removes orphans
gen-clean: in-shell
    rm -rf libs/go/sdks/* libs/ts/sdks/*
    just gen

# Write the image allow-list from the charts, per ADR-0113
gen-image-allowlist: in-shell
    tabkit-ops gen-image-allowlist

# Apply every formatter and every safe lint fix
format: format-go format-ts format-md format-shell format-data
    just --fmt

# Format Go: the gostyle fixes, then the formatters of golangci-lint, per ADR-0110
format-go: in-shell
    tabkit fix
    golangci-lint fmt --config .config/golangci.yml ./...

# Format TypeScript, JavaScript, and CSS with Biome, per ADR-0110
format-ts: in-shell
    biome check --config-path .config --write .

# Format Markdown with rumdl, per ADR-0104
format-md: in-shell
    rumdl check --fix .

# Format shell with shfmt, over the files that lint-shell reads
format-shell: in-shell
    tabkit-ops format-shell

# Format JSON, JSONC, TOML, YAML, and Nix, per ADR-0104
format-data: in-shell
    dprint fmt --excludes '**/templates/**' '**/*.enc.yaml'
    nixfmt $(git ls-files --cached --others --exclude-standard '*.nix')

# Run every linter
lint: lint-go lint-gostyle lint-template-build lint-determinism lint-ts admin-lint desk-lint lint-prose lint-md lint-data lint-nix lint-just lint-secrets lint-platform

# The gates of the platform that run with no network and no cluster. CI runs them in the sandbox
lint-platform: lint-sql lint-service-deps lint-activity-register lint-authz-dual-write lint-money lint-naming lint-helm-deps lint-app-versions lint-openapi lint-api-audience lint-floating-tags lint-shell lint-node-scope lint-auth-inline lint-authz lint-log-vocab lint-resource-governance lint-ports lint-l7-routes lint-service-databases lint-workspace-copies lint-service-contract lint-adr-xref lint-readme-drift lint-rules-index lint-data-classes lint-image-allowlist lint-thin-workflows lint-workarounds lint-dns lint-contrast lint-i18n lint-fixtures lint-tool-register lint-alert-severity lint-parity lint-gitops-env-scope lint-native-versions lint-etcd-addresses lint-scrape-keep lint-edge-alias lint-pod-storage

# Go correctness and style with golangci-lint, per ADR-0110
lint-go: in-shell
    golangci-lint run --config .config/golangci.yml ./...

# The custom Go style analyzers
lint-gostyle: in-shell
    tabkit check --only go/call-args

# Vet services/_template, which `go build ./...` cannot see behind its build tag
lint-template-build: in-shell
    go vet -tags _template ./services/_template/cmd/... ./services/_template/internal/...

# Temporal workflow determinism, per ADR-0302
lint-determinism: in-shell
    go tool workflowcheck ./services/...

# Biome with warnings as errors, the compiler on the libraries and the e2e suite, and every type-aware rule of Oxlint, per ADR-0110
lint-ts: in-shell
    biome ci --config-path .config --error-on-warnings .
    cd libs/ts && node ../../node_modules/typescript/bin/tsc --noEmit -p .
    cd test/e2e && node ../../node_modules/typescript/bin/tsc --noEmit -p .
    cd apps/frontend && node ../../node_modules/next/dist/bin/next typegen >/dev/null
    oxlint --type-aware --threads=1 --config .config/oxlint.json --deny-warnings apps libs/ts test/e2e

# Prose, comments, ADRs, and the requirement trace, per ADR-0001 and ADR-0602
lint-prose: in-shell
    tabkit check

# Markdown structure and format, per ADR-0001
lint-md: in-shell
    rumdl check .

# JSON, JSONC, TOML, and YAML format, per ADR-0104
lint-data: in-shell
    dprint check --excludes '**/templates/**' '**/*.enc.yaml'

# Nix format, per ADR-0104
lint-nix: in-shell
    nixfmt --check $(git ls-files --cached --others --exclude-standard '*.nix')

# justfile format, per ADR-0104
lint-just:
    just --fmt --check

# No committed file holds a plaintext secret, per ADR-0202
lint-secrets: in-shell
    tabkit-ops lint-secrets

# The secret scan over the whole git history, per ADR-0202
lint-secrets-history: in-shell
    GITLEAKS_HISTORY=1 tabkit-ops lint-secrets

# Helm dependency calls resolve from Chart.yaml alone, per ADR-0111
lint-helm-deps: in-shell
    tabkit check --only helm/dependency-fallback

# Each chart's appVersion names the release that the chart deploys, per ADR-0111
lint-app-versions: in-shell
    tabkit check --only helm/app-version

# SQL with sqruff, and the pii class of each column with personal data, per ADR-0300
lint-sql: in-shell
    tabkit-ops lint-sql

# Every spec against the platform ruleset, and the owner of each resource prefix, per ADR-0303
lint-openapi: in-shell
    tabkit-ops lint-openapi

# Every service provides the same artifacts, per ADR-0205
lint-service-contract: in-shell
    tabkit check --only service/contract

# The frontend image build copies every TypeScript workspace member
lint-workspace-copies: in-shell
    tabkit check --only service/workspace-copies

# A service with migrations has a database, per ADR-0300
lint-service-databases: in-shell
    tabkit check --only service/databases

# The local ports are unique and registered, per ADR-0205
lint-ports: in-shell
    tabkit check --only service/ports

# A caller limited to some routes uses only the cluster operations of the spec, per ADR-0304
lint-l7-routes: in-shell
    tabkit check --only edge/l7-routes

# The audience of a spec matches its route at the edge, per ADR-0303
lint-api-audience: in-shell
    tabkit check --only api/audience

# The dependency graph of the inner loop matches the code, per ADR-0600 and ADR-0205
lint-service-deps: in-shell
    tabkit check --only go/service-deps

# Every activity that a workflow names is registered on its worker, per ADR-0302
lint-activity-register: in-shell
    tabkit check --only go/activity-register

# An authorization tuple is written from an activity, never from a handler, per ADR-0304
lint-authz-dual-write: in-shell
    tabkit check --only go/authz-dual-write

# The severity of every alert, per ADR-0502
lint-alert-severity: in-shell
    tabkit check --only alert/severity

# A money value is the shared Money component and never a float, per ADR-0110 and ADR-0300
lint-money: in-shell
    tabkit check --only money

# The resource name grammar of ADR-0003
lint-naming: in-shell
    tabkit check --only naming/resource

# Render every chart and check its resources against the guardrails, per ADR-0204
lint-resource-governance: in-shell
    tabkit check --only kube/resource-governance

# An environment's bootstrap folder names only that environment, per ADR-0201
lint-gitops-env-scope: in-shell
    tabkit check --only gitops/env-scope

# The inner loop runs the Kratos, Oathkeeper, and Traefik that the charts pin, per ADR-0600
lint-native-versions: in-shell
    tabkit-ops native versions

# Every key of a deployed environment exists in the local overlay, per ADR-0205
lint-parity: in-shell
    tabkit check --only gitops/parity
    bash scripts/gen-parity-gaps.sh --check

# The etcd metric addresses match the node inventory, per ADR-0500
lint-etcd-addresses: in-shell
    tabkit-ops lint-etcd-addresses

# An image reference pins a digest or a full version, per ADR-0111 and ADR-0113
lint-floating-tags: in-shell
    tabkit check --only image

# A project has its own name before it pushes, per ADR-0117
lint-project-identity: in-shell
    tabkit check --only project/identity

# Resolve a tag to the index digest that a pin uses, per ADR-0111 and ADR-0113
image-digest *args: in-shell
    tabkit-ops image-digest "$@"

# The adoption documents and the deferral register agree with the ADRs, per ADR-0001
lint-adr-xref: in-shell
    tabkit check --only adr/adoption-components,adr/deferral-register

# The README matches the decisions it summarizes
lint-readme-drift: in-shell
    tabkit check --only docs/stack-table,docs/principles,docs/headcount

# The drift check of the image allow-list
lint-image-allowlist: in-shell
    tabkit-ops gen-image-allowlist --check

# Every metric that a dashboard or an alert reads from a scraped exporter passes the keep-list of its job, per ADR-0500
lint-scrape-keep: in-shell
    bash scripts/lint-scrape-keep.sh

# An in-cluster caller of the environment host resolves it to edge-internal through a hostAlias, per ADR-0304
lint-edge-alias: in-shell
    bash scripts/lint-edge-alias.sh

# Every emptyDir is bounded, every root is read-only, and a pod mounts only the CA of a TLS Secret, per ADR-0601
lint-pod-storage: in-shell
    bash scripts/lint-pod-storage.sh

# The drift check of the data-class registry
lint-data-classes: in-shell
    tabkit gen data-classes --check

# The drift check of the generated rule documents
lint-rules-index: in-shell
    tabkit gen rules-index --check

# shellcheck over every shell file, per ADR-0111
lint-shell: in-shell
    tabkit-ops lint-shell

# Scripts use the log vocabulary of ADR-0001
lint-log-vocab: in-shell
    tabkit check --only script/log-vocabulary

# Bun installs every workspace, and no other package manager leaves a lockfile, per ADR-0110
lint-node-scope: in-shell
    tabkit check --only service/node-scope

# The auth config has one source, per ADR-0304
lint-auth-inline: in-shell
    tabkit check --only edge/auth-inline

# The OpenFGA model, its assertions, and the access rules of the edge, per ADR-0304
lint-authz: in-shell
    bash scripts/validate-openfga.sh
    tabkit check --only edge/authorizer,edge/api-wildcard,edge/strip-headers

# The register rules of ADR-0002
lint-tool-register: in-shell
    tabkit check --only adr/tool-register

# Every string is in the message catalogues, per ADR-0400
lint-i18n: in-shell
    tabkit check --only frontend/message-parity,frontend/logical-property

# Every fixture is typed against a generated SDK, per ADR-0701
lint-fixtures: in-shell
    tabkit check --only frontend/fixture

# The contrast of the design tokens, per ADR-0400
lint-contrast: in-shell
    tabkit check --only frontend/contrast

# Every workaround matches the version its file pins, per ADR-0001
lint-workarounds: in-shell
    tabkit check --only comment/workaround

# Workflow YAML checks out, sets up the toolchain, and calls a recipe, per ADR-0116
lint-thin-workflows: in-shell
    tabkit check --only workflow/thin

# infra/dns/dnsconfig.js is a valid zone, per ADR-0214
lint-dns: in-shell
    dnscontrol check --config infra/dns/dnsconfig.js

# Conventional Commits over the commit range of a pull request, per ADR-0101
lint-commits: in-shell
    commit-range

# Label the breaking contract changes for review, per ADR-0303
lint-api-breaking: in-shell
    tabkit-ops lint-api-breaking

# Run every test
test: test-go test-ts test-frontend test-alerts

# Every alert with simulated time, per ADR-0500
test-alerts: in-shell
    tabkit-ops test-alerts

# Every Go test without a build tag, with the coverage floor of the hand-written code, per ADR-0601
test-go: in-shell
    bash scripts/test-go.sh

# The Go tests behind the integration tag, against a PostgreSQL that lives for one run, per ADR-0601
test-integration: in-shell
    tabkit-ops test-integration

# The tests of the shared TypeScript libraries, the admin console, and desk, on Vitest, per ADR-0110
test-ts: in-shell
    node node_modules/vitest/vitest.mjs run --config .config/vitest.config.ts

# The frontend tests, with a coverage floor for each route group, per ADR-0400
test-frontend: in-shell
    bash scripts/test-frontend.sh

# Compile the Go module and build the three Next.js apps, per ADR-0111
build: in-shell frontend-build admin-build desk-build
    go build ./...

# Format, then run every linter
pre-commit: format lint

# The fast gate: run it before you finish a change
check: lint test build

# Run every check of flake.nix in the Nix sandbox. CI runs it on each push, beside its slower jobs
ci:
    nix flake check --print-build-logs --max-jobs auto

# Push what CI built to the binary cache, per ADR-0101. Without NIX_CACHE_URL it does nothing
cache-push: in-shell
    nix-cache-push

# Make the labels of the forge match .github/labels.yml and .github/labels.extra.yml, per ADR-0101. It deletes every other label
labels: in-shell
    tabkit-labels --prune --forge "$(yq -r '.forge' infra/project.yaml)"

# Make the ruleset of master on GitHub match .github/ruleset.json, per ADR-0116. The forgejo mode applies its protection with forge-apply
ruleset: in-shell
    tabkit-ruleset

# The services and apps that a change affects, as JSON, per ADR-0111
ci-affected *args: in-shell
    tabkit affected "$@"

# The pull request title, which becomes the squash commit, per ADR-0101
lint-pr-title: in-shell
    if [[ "$PR_TITLE" =~ \#[0-9] ]]; then echo "error: the pull request title names an issue. Link the issue in the body, per ADR-0101." >&2; exit 1; fi
    git config user.name "$GITHUB_ACTOR"
    git config user.email "$GITHUB_ACTOR@users.noreply.github.com"
    cog --config .config/cog.toml verify "$PR_TITLE"

# The checks of a pull request that need the git history: commits, the secret history, and breaking contracts
ci-lint: lint-commits lint-secrets-history lint-api-breaking lint-go-mod

# go.mod and go.sum match what the code needs. It needs the network, so it runs in ci-lint, per ADR-0110
lint-go-mod: in-shell
    go mod tidy -diff

# The vulnerability gate, per ADR-0113
ci-scan: in-shell
    tabkit-ops scan

# Every finding of every severity, for triage. It is not a gate
scan-report: in-shell
    tabkit-ops scan report

# The tests that CI runs
ci-test: test

# The affected manifest, split into the arrays of the image jobs, per ADR-0116
ci-affected-matrix *args: in-shell
    tabkit-ops ci-affected-matrix "$@" >>"${GITHUB_OUTPUT:-/dev/stdout}"

# Delete the first-party image tags that nothing pins, per ADR-0113
ci-prune-registry: in-shell
    tabkit-ops ci-prune-registry

# Commit the values of a promotion and push them, per ADR-0201
ci-push-promotion *args: in-shell
    tabkit-ops ci-push-promotion "$@"

# Run Renovate over this repository, per ADR-0117
ci-renovate: in-shell
    tabkit-ops ci-renovate

# Open the prod pin as a pull request, per ADR-0201
ci-release-pr: in-shell
    tabkit-ops ci-release-pr

# Publish the forge release for $VER, per ADR-0112
ci-release-publish: in-shell
    tabkit-ops ci-release-publish

# Sign an image and attach its SBOM and provenance, per ADR-0113
ci-sign *args: in-shell
    tabkit-ops ci-sign "$@"

# Verify the SBOM of every pinned image and record its contents, per ADR-0113
supply-chain-inventory: in-shell
    tabkit-ops supply-chain-inventory

# Break each service in a scratch worktree and check that affected detection names it
ci-affected-adversarial: in-shell
    tabkit-ops ci-affected-adversarial

# Whether a pull request runs the smoke suite, per ADR-0601
ci-e2e-gate: in-shell
    tabkit-ops ci-e2e-gate

# Fail while the last nightly e2e run on master is red, unless the pull request fixes master or reverts, per ADR-0601
ci-master-green: in-shell
    tabkit-ops ci-master-green

# Record the start of a CI stage, for ci-stage-budget, per ADR-0601
ci-stage-start: in-shell
    tabkit-ops ci-stage-start

# Report the duration of a CI stage against .config/stage-budgets.yaml, per ADR-0601
ci-stage-budget stage: in-shell
    tabkit-ops ci-stage-budget {{ stage }}

# Report a stage that was over its budget in every run of the last week, per ADR-0601
ci-stage-report stage: in-shell
    tabkit-ops ci-stage-report {{ stage }}

# Whether a pull request runs Lighthouse, per ADR-0400
ci-lighthouse-gate: in-shell
    tabkit-ops ci-lighthouse-gate

# Whether the nightly suite runs tonight, per ADR-0601
ci-nightly-gate: in-shell
    tabkit-ops ci-nightly-gate

# Build, push, and sign every affected image: services or apps
ci-build-images *args: in-shell
    tabkit-ops ci-build-images "$@"

# The Docker build context of an app
ci-build-context *args: in-shell
    tabkit-ops ci-build-context "$@"

# Cut a CalVer release of the repo, per ADR-0112
release *args: in-shell
    tabkit-ops release "$@"

# A release tag as a version and a commit, per ADR-0112
ci-release-info *args: in-shell
    tabkit-ops ci-release-info "$@" >>"${GITHUB_OUTPUT:-/dev/stdout}"

# Pin the dev and staging values of $SERVICES and $APPS to $SHA
promote-dev-staging: in-shell
    tabkit-ops promote-dev-staging

# Pin every prod values file to $SHA, and label the images $VER
promote-prod: in-shell
    tabkit-ops promote-prod

# Wait until prod runs $SHA
promote-verify: in-shell
    tabkit-ops promote-verify

# The preview environment of a pull request, per ADR-0205
ci-preview *args: in-shell
    tabkit-ops ci-preview "$@"

# The design preview of a pull request, per ADR-0701: build or comment
ci-design-preview *args: in-shell
    tabkit-ops ci-design-preview "$@"

# Apply the committed branch protection, checks, and team access to the forge, per ADR-0116
forge-apply: in-shell
    tabkit-ops forge-apply

# Start the sprint of today in every repository. It moves no issue, per ADR-0115
forge-sprint: in-shell
    tabkit-ops forge-sprint

# Create or refresh the ci machine user and its tokens, per ADR-0116
forge-ci-user: in-shell
    tabkit-ops forge-ci-user

# Generate and format everything, and fail on a change, per ADR-0111 and ADR-0303
ci-gen: in-shell
    tabkit-ops ci-gen

# Lay the bootstrap floor of an environment and apply its root Application, per ADR-0200
argocd-bootstrap *args: in-shell
    tabkit-ops argocd-bootstrap "$@"

# Put a service, an app, or a chart into the cluster, per ADR-0600
cluster-add *args: in-shell
    tabkit-ops cluster add "$@"

# Take a service, an app, or a chart out of the cluster
cluster-remove *args: in-shell
    tabkit-ops cluster remove "$@"

# Create a Kratos session token for local calls. It needs the full tier
auth-token *args: in-shell
    tabkit-ops auth-token "$@"

# Erase a subject in every store, per ADR-0300: just privacy-erase <identity-id>
privacy-erase *args: in-shell
    tabkit-ops privacy erase "$@"

# Export the data of a subject as JSON, per ADR-0300: just privacy-export <identity-id>
privacy-export *args: in-shell
    tabkit-ops privacy export "$@"

# Grant an operator role while the admin console is down, per ADR-0304
ops-grant *args: in-shell
    tabkit-ops ops-grant "$@"

# Port-forward grafana, hubble, or argocd past the auth gate, with a kubeconfig from a separate channel. See docs/guide/break-glass.md
ops-forward ui: in-shell
    #!/usr/bin/env bash
    set -euo pipefail
    case "{{ ui }}" in
      grafana) kubectl -n platform port-forward svc/grafana 3000:80 ;;
      hubble) kubectl -n kube-system port-forward svc/hubble-ui 8080:80 ;;
      argocd) kubectl -n argocd port-forward svc/argocd-server 8081:80 ;;
      *) echo "error: ops-forward takes grafana, hubble, or argocd" >&2; exit 2 ;;
    esac

# Print the id and secret that hydra-maester wrote for a machine client of the public API, per docs/guide/offer-the-api.md
hydra-client name: in-shell
    kubectl -n platform get secret "api-client-{{ name }}" -o json | jq '.data | map_values(@base64d)'

# Print the credential of the first operator of an environment, per ADR-0304
ops-first-login env: in-shell
    sops -d infra/gitops/platform/{{ env }}/secrets/platform.enc.yaml | yq '.spec.secretTemplates[] | select(.name == "first-operator").stringData'

# Generate the key pair that signs images, per ADR-0113
secrets-cosign: in-shell
    tabkit-ops secrets-cosign

# Generate the commit signing keys of the forge and the ci user, per ADR-0116
secrets-gpg: in-shell
    tabkit-ops secrets-gpg

# Import the signing key of the forge into its Forgejo user, per ADR-0116
forge-signing: in-shell
    bash infra/forge-host/forge.sh signing

# Create your age key and write `.config/sops.yaml`, per ADR-0202. It runs again safely
secrets-age: in-shell
    tabkit-ops secrets-age

# Encrypt every SOPS file again to the recipients in `.config/sops.yaml`, per ADR-0202
secrets-updatekeys: in-shell
    tabkit-ops secrets-updatekeys

# The dependencies of the e2e suite from the root Bun lockfile, per ADR-0601. The browsers come from nixpkgs
e2e-install:
    nix develop .#e2e --command bun install --frozen-lockfile

# The full browser suite against a running full tier, per ADR-0601
e2e *args:
    nix develop .#e2e --command tabkit-ops e2e test "$@"

# Print the errors of the workloads on the path of an ops route, after a failed e2e run
e2e-diagnose: in-shell
    bash scripts/e2e-diagnose.sh

# The @smoke subset of the browser suite, per ADR-0601
e2e-smoke *args:
    nix develop .#e2e --command tabkit-ops e2e test:smoke "$@"

# The quarantined tests, in a step that reports and does not gate, per ADR-0601
e2e-quarantine *args:
    nix develop .#e2e --command tabkit-ops e2e test:quarantine "$@"

# List each test of the last run that passed only on retry, per ADR-0601
e2e-flaky: in-shell
    tabkit-ops e2e-flaky test/e2e/test-results/results.json

# Only the axe scan, per ADR-0400
e2e-a11y *args:
    nix develop .#e2e --command tabkit-ops e2e test:a11y "$@"

# Only the screenshot baselines, per ADR-0601. Add --update-snapshots to write them again
e2e-visual *args:
    nix develop .#e2e --command tabkit-ops e2e test:visual "$@"

# Web vitals and the bundle budget of each route, per ADR-0400
lighthouse *args:
    # A nested dev shell nests its temp folder, and Chrome cannot start when its socket path passes 108 characters.
    TMPDIR="$(mktemp -d /tmp/lh.XXXXXX)" nix develop .#e2e --command tabkit-ops e2e lighthouse "$@"

# The Lighthouse origin with no cluster, per ADR-0400
lighthouse-up: in-shell
    tabkit-ops lighthouse-stack up

# Remove the containers and the network of lighthouse-up
lighthouse-down: in-shell
    tabkit-ops lighthouse-stack down

# The steady load baseline, per ADR-0601. It needs the full tier
perf: in-shell
    bash test/perf/run.sh browse load
    bash test/perf/run.sh checkout load

# Both scenarios with one virtual user for a few seconds
perf-smoke: in-shell
    bash test/perf/run.sh browse smoke
    bash test/perf/run.sh checkout smoke

# Ramp to saturation to find the knee. The thresholds are expected to fail
perf-stress: in-shell
    bash test/perf/run.sh browse stress
    bash test/perf/run.sh checkout stress

# Sustained load for about 30 minutes, to find leaks
perf-soak: in-shell
    bash test/perf/run.sh browse soak

# Seed bulk catalog products, 5000 by default. --clean removes them
perf-seed *args: in-shell
    bash test/perf/seed/seed.sh "$@"

# Compute again the measured numbers that the ADRs state, per ADR-0001
perf-re-derive: in-shell
    tabkit-ops perf-rederive

# Collect the browser source maps of a release build, per ADR-0500
frontend-sourcemaps *args: in-shell
    tabkit-ops frontend-sourcemaps "$@"

# Run a workflow locally with act
act-local *args: in-shell
    tabkit-ops act-local "$@"

# Report how the zones of the provider differ from infra/dns/dnsconfig.js, per ADR-0214
dns-check: in-shell
    tabkit-ops dns check

# The nightly image audit, per ADR-0208. IMAGE_AUDIT_KUBECONFIG holds a kubeconfig that may list the pods of the environment
ci-image-audit env: in-shell
    source infra/hypervisor/site-images.sh; \
    list="$(mktemp)"; site_images >"$list"; \
    if [ -n "${IMAGE_AUDIT_KUBECONFIG:-}" ]; then export KUBECONFIG="$(mktemp)"; printf '%s\n' "$IMAGE_AUDIT_KUBECONFIG" >"$KUBECONFIG"; fi; \
    tabkit-ops image-audit "$1" --list "$list"

# The drift job of dns.yml. An internal or airgap site reaches no provider, so it skips there, per ADR-0214
ci-dns-drift: in-shell
    eval "$(tabkit-ops egress env)"; \
    case "${TABKIT_EGRESS:-direct}" in \
    internal | airgap) echo "skipped: the ${TABKIT_EGRESS} level reaches no DNS provider. Run 'just dns-check' from a workstation" ;; \
    *) tabkit-ops dns check ;; \
    esac

# Make the zones of the provider match infra/dns/dnsconfig.js, per ADR-0214
dns-apply: in-shell
    tabkit-ops dns apply

# Write the hashes of the Go modules and the subcharts into flake.nix again, after a change to go.sum or a Chart.lock
nix-hashes: in-shell
    tabkit-ops nix-hashes

# Commit the subcharts that each Chart.lock pins, so Argo CD renders with no network, per ADR-0201. It stages them
helm-vendor: in-shell
    #!/usr/bin/env bash
    set -euo pipefail
    charts="$(nix build --no-link --print-out-paths .#helm-charts)"
    while read -r dir; do
      git ls-files -z "$dir/*.tgz" | xargs -0r git rm -q --cached --
      mkdir -p "$dir"
      install -m 0644 "$charts/$dir"/*.tgz "$dir/"
      for file in "$charts/$dir"/*.tgz; do git add -f "$dir/$(basename "$file")"; done
    done < <(cd "$charts" && find infra -type d -name charts | sort)

# Rebuild the common-password hashes from a local copy of a list in frequency order, per ADR-0304. It needs no network.
# The file holds the SHA-1, in lowercase hex, of each lowercased password, so the repo holds no password in clear text
common-passwords file: in-shell
    LC_ALL=C awk 'length($0) >= 12 && /^[ -~]+$/ { p = tolower($0); if (!seen[p]++) { print p; if (++n == 10000) exit } }' "{{ file }}" | while IFS= read -r p; do printf '%s' "$p" | sha1sum | cut -c1-40; done | jq -R . | jq -s -c . > apps/frontend/src/lib/auth/common-passwords.json

# Write the files that follow a dependency change, per ADR-0117
deps-sync: playwright-sync bun-nix nix-hashes helm-vendor

# Set @playwright/test to the playwright-driver of nixpkgs, per ADR-0601
playwright-sync: in-shell
    #!/usr/bin/env bash
    set -euo pipefail
    version="$(nix eval --raw --inputs-from . nixpkgs#playwright-driver.version)"
    cd test/e2e
    bun add --dev --exact "@playwright/test@$version" "playwright-core@$version"

# Write bun.nix again from bun.lock. Run it after each change of a dependency
bun-nix: in-shell
    bun2nix -o bun.nix
    nixfmt bun.nix

# Pin the template that this repo came from to one commit, per ADR-0102
template-pin rev: in-shell
    tabkit-template pin {{ rev }}

# List each shared file that differs from the pinned template, per ADR-0102
template-drift: in-shell
    tabkit-template drift

# Copy each shared file that differs from the pinned template, per ADR-0102
template-sync: in-shell
    tabkit-template sync

[private]
in-shell:
    @test -n "${IN_NIX_SHELL:-}" || { echo "Enter the dev shell first: run nix develop, or allow direnv." >&2; exit 1; }
