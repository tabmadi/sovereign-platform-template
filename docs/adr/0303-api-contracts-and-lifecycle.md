# ADR-0303: API Contracts, Codegen and Lifecycle

- **Status:** Accepted
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0002](0002-tool-adoption.md), [ADR-0003](0003-naming-and-identifiers.md), [ADR-0110](0110-language-and-runtime.md), [ADR-0111](0111-monorepo.md), [ADR-0112](0112-release-and-versioning.md), [ADR-0302](0302-temporal.md), [ADR-0304](0304-identity-and-authorization.md), [ADR-0400](0400-frontend.md), [ADR-0500](0500-observability.md), [ADR-0701](0701-product-design-and-discovery.md)
- **Decides:** Hand-written OpenAPI 3.1 is the contract, every HTTP service implements its generated handler, and every edge call names its contract date.

## Context

Services expose APIs to three consumer groups:

| Consumer | Transport | Upgrade coupling |
| --- | --- | --- |
| The Next.js frontend, per [ADR-0400](0400-frontend.md) | browser to edge | ships in the same commit and release |
| Other services | in-cluster HTTP | ships in the same release |
| Third parties | edge, as machine clients of Hydra, per [ADR-0304](0304-identity-and-authorization.md) | cannot be forced to upgrade |

The platform needs these things:

- one source of truth per API surface
- generated code in Go and TypeScript
- generated request validation
- a workflow in which contract drift cannot pass CI
- coverage for streaming
- a rule for how a live contract changes

Wire efficiency for internal calls is not a priority. JSON over HTTP is used everywhere. Operational simplicity, browser support, gateway support, and human debugging rank above binary-protocol throughput.

## Decision drivers

1. **One contract, two languages.** The Go server and the TS client come from the same artifact.
2. **A request is validated once.** Two validators disagree at some point, and the disagreement is the bug.
3. **Public API readiness.** Third-party consumers expect OpenAPI docs and SDKs.
4. **A browser is a first-class client.** It reaches the API without an intermediary that translates the protocol.
5. **The spec and the running code cannot disagree.** Whatever is generated is derivable, so drift is detected, not discovered by accident.
6. **Every caller states the contract it is written against.** A client that never names a version cannot be protected when the shape changes, so the date is required from the first call.

## Considered options

### Contract format

| Option | 4 Browser | 3 Public consumers | Cost |
| --- | --- | --- | --- |
| **OpenAPI 3.1, ogen, and openapi-typescript** | native `fetch` | docs and SDKs generated | **Chosen.** One spec drives the server, both clients, docs, and SDKs *(reasoned)* |
| gRPC and `grpc-web` | needs an Envoy or Connect proxy, and loses streaming semantics | expect OpenAPI anyway | a proxy tier plus a second IDL |
| Connect-RPC by Buf | speaks HTTP and JSON | workable | an RPC framework, where OpenAPI and JSON already satisfy every consumer. Its advantage is a binary wire format, and the Context above rules that out as a priority |
| GraphQL | good | a poor fit for service-to-service | a query planner is a platform component that the budget does not hold, per [ADR-0000](0000-foundations.md) |
| tRPC | good | none | TypeScript-only, and the backend is Go |

Sources:

- [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0), [gRPC-Web](https://github.com/grpc/grpc-web), [Connect](https://connectrpc.com/).

### Version scheme

| Option | 6 URL stability | Why not |
| --- | --- | --- |
| **Date in a request header**: `Api-Version: 2026-07-01` | flat resource URL kept | **Chosen.** REST APIs that change continuously converge on this convention. Examples are Stripe's `Stripe-Version` and GitHub's `X-GitHub-Api-Version`. One calendar covers release and contract. Azure also pins a version, but as a query parameter, not a header. That forks the URL for a caching layer and keeps the path *(documented)* |
| SemVer major in the path: `/api/v2/...` | forks the URL | It conflicts with the flat URL that hides the topology, per [ADR-0304](0304-identity-and-authorization.md). Its value is the breaking signal to an independent pinner, and pin-and-sunset already gives that |
| Google AIP path-major | forks the URL | It exposes only the major and serves both from one backend. It is the same idea with a coarser label |
| Query parameter: `?api-version=` | path kept, cache key forked | Azure's shape. A version in the query string is part of the cache key and of every logged URL. A caller can easily omit it, so callers come to depend on the default version |
| `Accept` header content negotiation | flat resource URL kept | The canonical REST answer. It overloads a header whose job is representation. Media-type versioning also works badly with generated clients: they set `Accept` for content type, not for contract age |

Sources:

- Date-based versions in a header: [Stripe, API versioning](https://docs.stripe.com/api/versioning).

### Serving an older date

| Option | Where it runs | Why not |
| --- | --- | --- |
| **Expand and contract** | code | **Chosen first.** The new field joins the old one, the old one is deprecated, and it is removed when no caller reads it. No date is added. It cannot change the meaning of a field |
| **Step-back changes in one layer** | code | **Chosen for a true break.** Handlers produce only the latest shape. One function per breaking change maps a response back one date, and one middleware applies them. Stripe serves its old versions this way *(documented)* |
| Old release kept deployed, routed by the date | cluster | It doubles Deployments, workers, and migrations for each live date, against the budget of [ADR-0000](0000-foundations.md). A security fix lands twice |
| Gateway rewrites the body | edge | The mapping lives in gateway config, far from the code that it mirrors, and no unit test covers it. It is also a new component on the request path |
| A version check in each handler | code | Business logic and old shapes mix. After a few changes, no handler is readable |
| A flag for each client | code | It fits a few named partners, not many anonymous clients |

Sources:

- [Stripe, APIs as infrastructure](https://stripe.com/blog/api-versioning), for step-back version change modules.
- [Introduce Version Mediator](https://interface-refactoring.github.io/refactorings/introduceversionmediator), for the gateway shape.
- [Google AIP-180](https://google.aip.dev/180), for backward compatible changes.
- [RFC 9745](https://www.rfc-editor.org/rfc/rfc9745), for `Deprecation`, and [RFC 8594](https://www.rfc-editor.org/rfc/rfc8594), for `Sunset`.

### Paging a list

| Option | A row added during a read | Cost on Postgres | Verdict |
| --- | --- | --- | --- |
| **An opaque cursor of the last item** | **no row is skipped or read twice** | an index range scan, at any depth | **Chosen.** The way Stripe and GitHub page a list. No jump to page N and no total count *(reasoned)* |
| `offset` and `limit` | a row moves to the next page, so a reader skips or repeats it | the database reads and drops every row before the offset | Jumps to page N. Deep pages get slow |
| A page number | the same as `offset` | the same as `offset` | A friendlier URL for a UI, with the same faults |

| Option for the body | Verdict |
| --- | --- |
| **An object with `items` and the cursor of the next page** | **Chosen.** One shape for every list, so a generated client shares one pager, and the body can gain a field later |
| A bare array, and the next page in a `Link` header, per RFC 8288 | The body never changes shape, but a client must read a header, and a generated client handles it poorly |

### Go code generation

| Option | 5 Direction | What it generates | 2 Where request validation lives | Verdict |
| --- | --- | --- | --- | --- |
| **ogen** | spec-first | the server itself, with typed handlers | **in the generated decoder**, from the same spec | **Chosen.** Drivers 2 and 5 follow from the design. Nothing enforces them on top of it *(reasoned)* |
| oapi-codegen | spec-first | stubs *into* chi, echo, gin, or `net/http` | an optional middleware that reads the spec at runtime | The incumbent and the closest alternative. With validation as runtime middleware, a second copy of the contract is read at request time. It is not compiled into the types |
| huma | **code-first**: the spec is emitted from Go types | the spec | struct tags | It reverses driver 5: the code becomes the source and the contract the artefact. It is right for an API with one co-shipped consumer. It is wrong when a third party pins the API |
| OpenAPI Generator | spec-first | stubs in many languages | varies by generator | A JVM toolchain, per [ADR-0110](0110-language-and-runtime.md), and its Go output is among its weakest targets. It is kept below for public SDKs, where the range of languages is the whole point |
| Hand-written handlers plus a runtime spec validator | neither | nothing | a runtime check | Nothing forces the spec and the handlers to agree, which fails driver 5 |

Sources:

- [ogen](https://ogen.dev/), [oapi-codegen](https://github.com/oapi-codegen/oapi-codegen), [openapi-typescript](https://openapi-ts.dev/).

### The rest of the spec toolchain

Four tools read the same OpenAPI files. Each is Tier 2, per [ADR-0002](0002-tool-adoption.md): a swap changes a task, and the specs stay as they are.

| Concern | Chosen | Picked over | Why |
| --- | --- | --- | --- |
| TypeScript client | **`openapi-typescript` with `openapi-fetch`** | Kubb, orval, Hey API, a hand-written `fetch` wrapper | It emits types plus a thin typed `fetch`, and nothing else. The alternatives emit framework-specific hooks. These couple the published SDK to the frontend's data-fetching choice, so a new choice means a new client, per [ADR-0400](0400-frontend.md) *(reasoned)* |
| Spec linting | **vacuum** | Spectral, Redocly CLI, no spec lint | Spectral's rule model as a Go binary, not a Node program, per [ADR-0110](0110-language-and-runtime.md). Rules are portable between the two, so the exit is one ruleset file |
| Breaking-change detection | **oasdiff** | openapi-diff, Optic, review alone | The only option that classifies a diff as breaking or not against a rule set. The others render the diff for a human to judge. Optic covers the same ground inside a hosted workflow |
| Reference rendering | **RapiDoc, the one file of the pinned npm package, served from this origin, read-only, for the anonymous public contract** | Redoc, Scalar, Swagger UI, Stoplight Elements, no viewer | The lightest: one 0.74 MB file with no dependencies, under the MIT licence, and try-it and search turn off. In a browser under the strict CSP, it made no request to another origin. Redoc 3 sends telemetry unless told not to, always loads its logo from its own CDN, and ignores its search switch. Scalar is 4.9 MB, with an AI agent and developer tools to turn off. Swagger UI is 1.8 MB plus a stylesheet, and calls its validator by default. Stoplight Elements is 2.1 MB plus a stylesheet. With no viewer, an outside party needs a tool of its own to read the contract *(measured)* |

## Decision

The contract source of truth is **OpenAPI 3.1**, one spec per HTTP service at `services/<service>/openapi.yaml`.

### Scope: mandatory, no per-service exemption

Every service that serves HTTP ships a spec and implements the ogen-generated `Handler`. This includes east-west control-plane services. Only a service with no HTTP surface, a pure worker, ships no spec. `just gen` finds specs by glob.

The `authz` service of [ADR-0304](0304-identity-and-authorization.md) owns no database, and it sits behind Oathkeeper, not the `/api` edge. It is still spec-first: its `/authorize` decision endpoint and `/operators` action are ogen operations. OpenFGA is the source of truth for the authorization *model*. The spec is the source of truth for the *HTTP contract* of authz. The two describe different things.

Uniformity gives one mental model and one toolchain. It also gives tooling that assumes a spec always exists: admin-gen, linters, and the drift check. It costs a few unused artifacts: ogen emits an authz client that no caller imports. The trade favours uniformity.

### Specs are self-contained

Each spec declares the cross-service shapes in its own `components`. These shapes are the error envelope, common ID and time types, and the workflow handle of [ADR-0302](0302-temporal.md). A spec does not import them by cross-file `$ref`. With no external file reference, no resolution step is needed, and every spec stays portable across the codegen and lint tools. The shapes are duplicated across specs, and a check keeps them identical, as described below.

### The shared shapes

Each of these appears in every spec, so this ADR fixes it once. No service decides it again.

**Errors are [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem details**, served as `application/problem+json`.

| Member | Value |
| --- | --- |
| `type` | `about:blank`, except where two errors share a status code and a client handles them differently. That case takes a URN, `urn:problem-type:<service>:<slug>`, never an `https` URL. A dereferenceable type puts an error taxonomy into the public URL namespace, which [ADR-0304](0304-identity-and-authorization.md) keeps flat |
| `title` | a stable, human-readable summary. It does not change with the instance |
| `status` | the HTTP status, repeated in the body |
| `detail` | specific to the instance, and safe to show a user. Never a stack trace, a query, or an internal hostname |
| `instance` | omitted. `trace_id` identifies the occurrence |
| `trace_id`, an extension | the [Trace Context](https://www.w3.org/TR/trace-context/) trace-id of the failing request, per [ADR-0500](0500-observability.md). So an error that a user reports leads to its trace. An edge denial does not carry it |
| `errors`, an extension | field-level validation failures, each a JSON Pointer and a message. The ogen-generated validator fills it |

The edge also produces errors: Oathkeeper denies a request before a handler runs, per [ADR-0304](0304-identity-and-authorization.md). The edge emits the same media type and the members `type`, `title`, and `status`, from static documents. So a generated client has one error branch, not two.

**Timestamps are [RFC 3339](https://www.rfc-editor.org/rfc/rfc3339) with a literal `Z`.** The wire uses `format: date-time`, always in UTC. An offset other than `Z` is rejected, not converted. Columns are Postgres `timestamptz`. A duration is an integer field named for its unit, such as `timeout_seconds`. It is not an ISO 8601 duration string, because no generator maps that string to a useful type.

**Entity identifiers are the type-prefixed UUIDv7 of [ADR-0003](0003-naming-and-identifiers.md).** Each is a `string`, and the schema declares the prefix pattern. A bare UUID on the wire is a lint failure.

**A list pages with a cursor.** It takes the shared `Limit` and `Cursor` parameters: `limit` is at most 100 and 20 when absent. It answers an object of `items`, newest first, and `next_cursor` while more follow. `next_cursor` is the identifier of the last item, and a client sends it back as `cursor` and never reads it. A UUIDv7 orders by time, so the query is a keyset on the id, and `libs/go/paging` holds the helpers. A cursor of another type is a 400. A bounded report, such as a summary over a window, is not a list. It answers an object that names its rows. `list-is-a-page` in `.config/openapi-ruleset.yaml` fails a GET whose body is a bare array, and a body with `items` and no `next_cursor`.

The canonical fragment that keeps these identical is `.config/shared-components.yaml`. It is the source, and the copy in a spec is only a copy. `lint-openapi` fails when the two differ. The duplication is deliberate, and it is not trusted. The check makes the shapes identical as a fact, not as a habit.

### URL shape: flat resource namespace

| Property | Value |
| --- | --- |
| `servers` url, edge-exposed | `/api` |
| `servers` url, east-west only | `/` |
| Paths | globally unique resource nouns: `/products`, `/orders`, `/charges` |
| Exposed URL | `<host>/api/<resource>`, with no service segment, per [ADR-0304](0304-identity-and-authorization.md) |
| Version segment | none |

The service that owns a resource is a hidden edge-routing detail. All specs share one `/api` namespace. So two edge-exposed specs must not claim the same top-level resource prefix, and the `api/prefixes` rule of tabkit fails on a collision.

### Codegen

| Output | Tool | Location |
| --- | --- | --- |
| Go server, client, types | `ogen`: type-safe and instrumented with OpenTelemetry | `libs/go/sdks/<service>/` |
| TS client | `openapi-typescript` with `openapi-fetch` | `libs/ts/sdks/<service>/` |
| Public SDKs | OpenAPI Generator | published per language for a consumer outside this repository |

All generated artifacts are committed and drift-checked in CI, per [ADR-0111](0111-monorepo.md).

OpenAPI YAML is hand-written. TypeSpec and equal authoring layers are not used. A spec that grows too large is a signal to split the service or to move shapes into more `components`. It is not a reason to add a second authoring tool.

### Workflow

1. An API change is a PR to `services/<service>/openapi.yaml`.
2. CI runs **vacuum** with the repo ruleset at `.config/openapi-ruleset.yaml`. It holds style and structural rules. `just lint-prose` checks the resource prefixes.
3. `just gen` regenerates the Go server, Go client, and TS client.
4. CI fails if generated files are stale, through `git diff --exit-code`.
5. Hand-written code imports generated types and declares no parallel ones.

### Validation

Schema validation is **service-side only**. The server that `ogen` generates decodes and validates every request into typed Go values. The validator is generated from the same spec, and it costs nothing to maintain. The service also owns all business-rule validation: ownership, limits, state transitions, and idempotency.

The edge does not validate request bodies. Internal service-to-service calls bypass the edge, so the service is the only place that sees every request. A second validator at the edge is redundant, not defence in depth.

### Streaming

| Mechanism | When | Declaration |
| --- | --- | --- |
| Server-Sent Events | the default for push from server to client | a `text/event-stream` response. Traefik passes it through |
| Server-streaming over HTTP/2 | binary frames or high throughput | a chunked-transfer response, documented per endpoint |
| WebSockets | bidirectional | `services/<service>/README.md`, with a JSON Schema for message envelopes and a one-line justification per endpoint |

Traefik handles WebSocket upgrades. gRPC and Connect are not introduced for streaming.

### Audience and visibility

`x-audience` classifies each surface. The developer portals of [ADR-0400](0400-frontend.md) then render filtered views of the same specs, not separate documents maintained by hand. It is **one ordered ladder**, where each step widens the audience.

| Value | Meaning | Edge-reachable |
| --- | --- | --- |
| `cluster` | east-west, in-cluster only, gated by NetworkPolicy | no |
| `internal` | first-party edge surface, left out of public docs | yes, `/api` |
| `public` | third-party edge surface | yes, `/api` |

The value resolves in this order: the operation's `x-audience`, then the service default on `info`, then `cluster`. This default fails closed, so a spec is never treated as edge-reachable unless it says so. A mostly `public` service can mark one write operation `internal`. An otherwise edge-exposed service can mark an east-west webhook `cluster`.

The field follows Zalando's `x-audience` convention. The three values simplify Zalando's enum. Operation-level visibility uses the same axis, which replaces a separate `x-internal` flag in the Redocly style. So there is one ladder and no second label to keep in step.

**`x-audience` scopes documentation. It is not access control.** The edge route and Oathkeeper decide exposure, per [ADR-0304](0304-identity-and-authorization.md). A service with `ingress.enabled: false` is unreachable, whatever its spec says. A CI check ties the ladder to reality. A service is edge-exposed if it has at least one `internal` or `public` operation, and only then. A service with only `cluster` operations has no `/api` route. That pair defines an east-west endpoint, per [ADR-0304](0304-identity-and-authorization.md). No portal shows such endpoints.

### Versioning: a required date, one live shape

Every edge operation declares the shared `ApiVersion` header parameter of `.config/shared-components.yaml`. Its enum lists the dates that the API serves, and the first is `2026-12-24`. The generated server rejects a missing or unknown date with a 400 of type `urn:problem-type:api:invalid_api_version`. So a client never drifts onto a new shape. A response below 400 echoes the date, and every response sends `Vary: Api-Version`, from `libs/go/httpmw`. East-west `cluster` operations carry no date. A client of another protocol, such as the SDK of an OpenAI-compatible endpoint, never sends the header. Its operation sets `x-api-version: none` and carries no date.

The first-party TypeScript callers send the date of `@libs/api-version`. A machine client sends the date that it was written against, per [ADR-0304](0304-identity-and-authorization.md).

- **One live shape.** The API serves the shape of the current production release, per [ADR-0112](0112-release-and-versioning.md), under the dates of its enum.
- **A breaking change to an `internal` operation is a normal PR.** Its caller ships in the same commit, fixtures included, per [ADR-0701](0701-product-design-and-discovery.md).
- **One commit is not one moment.** The frontend and the services roll out separately, and an open tab keeps its old bundle. The frontend sets the Next.js `deploymentId` to its build version, so a tab from an older build reloads on its next navigation.
- **The contract diff is a review signal.** `oasdiff` labels a change as breaking, so the break is intentional and visible in review.

**A change to a `public` operation tries expand and contract first.** A new field joins the old one, and the old one is marked `deprecated` in the spec. It is removed when the per-date metric shows no caller reads it. This adds no date.

**A breaking change to a `public` operation adds a date.** A machine client cannot be upgraded with the commit. So the change adds the new date to the enum, and a step-back layer serves the previous date. The previous date is sunset on a documented date, with `Deprecation` per RFC 9745, `Sunset` per RFC 8594, and a `Link` to the migration notes. At most two dates are live.

The step-back layer has three parts:

1. **A handler writes only the latest shape.** No handler compares dates.
2. **Each breaking change is one `Change` value.** It holds the date that introduced it, the operations that it touches, a doc line, and two functions. `Down` maps a response back one date, and `Up` maps an old request forward.
3. **One middleware compares dates.** It walks the changes from newest to oldest and stops at the date of the caller. It applies `Up` to the request before the handler and `Down` to the response after it.

```go
type Change struct {
	Date       string
	Operations []string
	Doc        string
	Down       func(body map[string]any)
	Up         func(body map[string]any)
}

var renameTotal = Change{
	Date:       "2027-03-01",
	Operations: []string{"getOrder", "listOrders"},
	Doc:        "`total` is renamed to `amount`.",
	Down:       func(b map[string]any) { b["total"] = b["amount"]; delete(b, "amount") },
}

var changes = []Change{renameTotal} // newest first

func down(op, date string, body map[string]any) {
	for _, c := range changes {
		if c.Date <= date {
			break
		}
		if slices.Contains(c.Operations, op) {
			c.Down(body)
		}
	}
}
```

Each change knows only the date before it. A caller two dates behind gets two steps in order, so no function maps across several dates. Only a request with an older date pays the decode and encode.

- **A change of behavior cannot be mapped.** An example is a delete that now also refunds. The handler then reads the date from the context, and that is the only date check in a handler. Such a change is rare.
- **The new shape keeps what the old shape needs.** `Down` can only rebuild a field whose data still exists.
- **Each `Down` and `Up` has a unit test,** and each live date has one end-to-end test.
- **The `Doc` lines are the migration notes,** so the notes and the code cannot drift apart.
- **A sunset is a deletion.** The old date leaves the enum, and its `Change` leaves the list.
- **The layer adds the date of each request as a metric label,** so the team sees who still sends the old date before the sunset.

| Field | Value |
| --- | --- |
| **Trigger** | the first breaking change to a `public` operation |
| **Seam** | ✓ every caller already sends its date, so the layer only reads it. Handlers produce only the latest shape |
| **Cost if adopted late** | none on the wire: every caller is pinned from its first call |

### Public docs

The anonymous page `/docs/api` renders the public contract with RapiDoc, read-only, with no request console and no search. The contract itself is anonymous at `/docs/api/openapi.json`, because an outside party reads it before it has a credential. The internal projection stays behind the devportal gate, per [ADR-0400](0400-frontend.md).

## Consequences

### Positive

- One artifact powers the server, the internal client, the frontend client, the docs, and the public SDKs. The contract cost per service is fixed, whatever the consumer count.
- Every consumer sees the same API shape, with no protocol-translation layer.
- Schema validation is generated, not written.
- Public API readiness is a CI artifact, not a project.
- Every caller is pinned to a date from its first call, so the first breaking change of a `public` operation breaks no client.

### Negative and Risks

- OpenAPI is awkward for discriminated unions and conditional schemas. Vacuum rules that enforce flat schemas reduce this. Complex polymorphism is a sign of an over-coupled API surface.
- The streaming design is practical, not unified. A justification for each WebSocket reduces this.
- Cross-service shapes are duplicated across self-contained specs. Their small, stable surface and the equality check against the canonical fragment reduce this. If the duplication outgrows them, a bundler step restores a single source.
- **A shared fragment is a coupling point.** A change to the error envelope or a common type regenerates every client at once. That is the price of one error branch, not one per service.
- **A caller without the date gets a 400.** A curl or a script must send `Api-Version` too. Accepted: a client that names no contract cannot be protected later.

## Rules

- The contract source of truth is OpenAPI 3.1, one file per HTTP service at `services/<service>/openapi.yaml`. Every HTTP service generates its server with ogen. East-west control-plane services are included. Only a service with no HTTP surface ships no spec. `(CI: lint-openapi; ref: OpenAPI 3.1)`
- Each spec is self-contained: cross-service shapes are declared inline in `components` and kept identical across services. Cross-file `$ref` is not used. `(CI: lint-openapi)`
- Cross-service shapes come from `.config/shared-components.yaml`, and a spec's copy is checked against it. The fragment changes first. A spec's copy is never edited on its own. `(CI: lint-openapi)`
- Errors are RFC 9457 problem details served as `application/problem+json`, by services and by the edge alike. `type` is `about:blank`, except where two errors share a status code and a client handles them differently. That case takes a `urn:problem-type:` URN. Every service error carries `trace_id`. `detail` contains no stack trace, query, or internal hostname. `(CI: lint-openapi; ref: RFC 9457)`
- Timestamps on the wire are RFC 3339 in UTC with a literal `Z`, and a non-`Z` offset is rejected. A duration is an integer field named for its unit. Entity identifiers are the type-prefixed UUIDv7 of [ADR-0003](0003-naming-and-identifiers.md), and a bare UUID is a lint failure. `(CI: lint-openapi; ref: RFC 3339, RFC 9562)`
- A list pages with an opaque cursor. It takes the shared `Limit` and `Cursor` parameters, and answers `items` newest first with `next_cursor` while more follow. A GET never answers a bare array, and no list takes an offset. `(CI: lint-openapi)`
- An edge-exposed spec's `servers` url is `/api`, and its paths are globally unique resource nouns. The exposed URL carries no service segment and no version segment. A service with only `cluster` operations uses `servers: /`.
- Every spec declares `info.x-audience` on the ladder `cluster`, `internal`, `public`, with `cluster` as the default. An operation can override it. It scopes documentation and is not access control. `(CI: lint-api-audience)`
- A service is edge-exposed if it has an `internal` or `public` operation, and only then. A service with only `cluster` operations has no `/api` route. `(CI: lint-api-audience)`
- All clients and server stubs are generated from the spec and committed. `(CI: ci-gen)`
- Hand-written code imports generated types. Parallel hand-written request and response types are not declared.
- The service validates request schemas through the generated ogen server. The edge performs no schema validation and no business-rule validation.
- Server-Sent Events is the default streaming mechanism. A WebSocket endpoint carries a justification in the service README.
- gRPC, Connect-RPC, GraphQL, and tRPC are not used.
- OpenAPI YAML is hand-written. TypeSpec and equal authoring layers are not used.
- A spec change is a PR. Merge is blocked until vacuum passes and `just gen` produces no diff. `(CI: lint-openapi, ci-gen)`
- Every edge operation declares the shared `ApiVersion` header. A missing or unknown date is a 400 of type `urn:problem-type:api:invalid_api_version`. There is no version in the path. `(CI: lint-prose)`
- A response below 400 echoes `Api-Version`, and every response sends `Vary: Api-Version`.
- First-party TypeScript callers send the date of `@libs/api-version`.
- A breaking change to an `internal` operation ships in one PR with its caller, fixtures included. Expand and contract is allowed only when one PR would be too large to review.
- A change to a `public` operation uses expand and contract when it can. A breaking change adds a date. One `Change` value maps it back one date, and one middleware applies the changes. No handler compares dates, except for a change of behavior. At most two dates are live, and the previous one is sunset with `Deprecation`, `Sunset`, and `Link`. `(ref: RFC 9745, RFC 8594)`
- The public contract and its RapiDoc page are anonymous at `/docs/api`.
- The frontend sets the Next.js `deploymentId` to its build version, so a tab from an older build reloads on its next navigation.
- `oasdiff` labels breaking changes for review. It is not a version gate. `(CI: ci-lint)`
