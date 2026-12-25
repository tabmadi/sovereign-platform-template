# ADR-0304: Identity and Authorization

- **Status:** Accepted
- **Date:** 2026-08-06
- **Deciders:** Platform team
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0002](0002-tool-adoption.md), [ADR-0003](0003-naming-and-identifiers.md), [ADR-0110](0110-language-and-runtime.md), [ADR-0111](0111-monorepo.md), [ADR-0113](0113-supply-chain-security.md), [ADR-0115](0115-work-tracking.md), [ADR-0116](0116-forge-and-pipelines.md), [ADR-0200](0200-cluster-topology.md), [ADR-0202](0202-secrets.md), [ADR-0205](0205-environment-parity.md), [ADR-0206](0206-cluster-networking.md), [ADR-0300](0300-data.md#data-lifecycle-and-privacy), [ADR-0302](0302-temporal.md), [ADR-0303](0303-api-contracts-and-lifecycle.md), [ADR-0307](0307-outbound-email.md), [ADR-0400](0400-frontend.md), [ADR-0401](0401-internal-admin.md), [ADR-0500](0500-observability.md), [ADR-0500](0500-observability.md#operator-uis-and-dashboards), [ADR-0701](0701-product-design-and-discovery.md)
- **Decides:** Ory Kratos authenticates, an Oathkeeper edge injects trusted identity headers, OpenFGA authorizes through `Checker`, and operator tools live under `*.ops.<host>`.

## Context

This ADR follows one request from the browser to the service. It decides who the caller is, how the edge passes that on, what the caller may do, and on which origin each surface lives.

### Principals

The platform serves four kinds of principal:

| Principal | Needs |
| --- | --- |
| B2C users | public sign-up, email and password, social login, MFA, recovery |
| B2B organisations | multi-tenant orgs, SSO, per-org roles, SCIM provisioning |
| Services calling services | identity forwarded as headers and trusted by network policy, per [ADR-0206](0206-cluster-networking.md). No per-call token |
| Third-party API consumers | tokens to call public APIs |

Other ADRs set these constraints:

- The platform is self-hosted only.
- The footprint of each service matters, per [ADR-0110](0110-language-and-runtime.md).
- The edge validates tokens, and services decide permissions.

**Hard requirement on the UI.** The login UI is a custom Next.js surface on the platform's own design system, per [ADR-0400](0400-frontend.md). It is not the provider's hosted pages, themed templates, or a forked vendor UI. The provider must expose a headless, API-first identity flow that Next.js drives end to end.

**Authorization shape.** The day-one features already need more than flat RBAC: resource ownership across orgs, shared resources, and a role per org per resource. Temporal is available, per [ADR-0302](0302-temporal.md). So the dual write between the application database and the authz store is a routine workflow.

### The edge

Traefik is the cluster ingress, per [ADR-0200](0200-cluster-topology.md). It handles TLS, routing, load balancing, and static assets. The edge part of this ADR covers what happens **after Traefik and before a service**:

- who validates the identity of the caller
- how that identity travels onward
- what traffic policy applies at the edge

Service-to-service calls bypass the edge entirely. Cilium NetworkPolicy gates them, not a token.

| The edge owns | The edge does not own |
| --- | --- |
| Identity validation of the Kratos session or Hydra JWT, once | Cluster ingress and TLS, owned by Traefik |
| Identity propagation as trusted headers, in one shape for every request | Permission decisions, owned by services through `Checker`, as decided below |
| Rate limiting on auth-sensitive endpoints | Request-schema validation, owned by services through ogen, per [ADR-0303](0303-api-contracts-and-lifecycle.md) |
| Static browser-security headers and the CSRF Origin check | The per-request CSP nonce, owned by the frontend, per [ADR-0400](0400-frontend.md) |

### Surfaces

Every environment exposes several kinds of HTTP surface behind one Traefik edge:

| Surface | Contents | Code ownership |
| --- | --- | --- |
| **Product** | the Next.js app, the service APIs, browser telemetry ingest | first-party |
| **Operations console** | the admin console of [ADR-0401](0401-internal-admin.md) | first-party, on its own ops origin |
| **Team tool** | desk, per [ADR-0115](0115-work-tracking.md#desk) | first-party, on its own origin, with the forge sign-in |
| **Operations tooling** | the operator dashboards of the hostname table below | **third-party: deployed, not authored** |

The surface part of this ADR fixes three things:

- where each surface lives
- how one operator login covers the ops tier
- what the API path looks like

## Decision drivers

1. **Configuration lives in the repository**, per principle 1 of [ADR-0000](0000-foundations.md). Identity schemas, OAuth2 clients, and authz models are files, not database state.
2. **Headless identity provider.** The UI constraint requires it.
3. **Integration contracts that any language can meet.** Auth is a *protocol* contract: token format, header names, and validation rules. Any language can express it.
4. **No new runtime and no new datastore** on the always-on floor for this concern, per [ADR-0110](0110-language-and-runtime.md) and [ADR-0300](0300-data.md).
5. **One identity shape for every request.** A handler reads identity in the same way, whether the call came from a browser or from another service. There is no split between JWTs in one place and headers in another.
6. **Services are auth-free in their handlers.** Identity arrives already validated.
7. **The edge reads the credential that the identity provider issues**, with no translation layer between them.
8. **The edge adds no state.** Everything at the edge is on the path of every request. So a datastore behind the edge is a datastore in front of everything.
9. **Authorization lives in one place.** A policy language at the edge is a second place to write a permission decision.
10. **Browser-enforced origin isolation between tiers.** A flaw in one origin must not read or script another. The boundary is the same-origin policy, not path discipline.
11. **Operators pay for logins during an incident.** An investigation crosses several dashboards. So the number of authentications it costs is a property of the layout, not a preference.
12. **Least authority, not least cookie.** A logged-in session grants no ops tool by itself.
13. **Predictable, wildcard-friendly names**, per [ADR-0003](0003-naming-and-identifiers.md).
14. **Parity**, per [ADR-0205](0205-environment-parity.md). The same scheme, host-parameterised, everywhere.

## Considered options

### Identity provider

| Option | 2 Headless flow | 1 Config source of truth | Verdict |
| --- | --- | --- | --- |
| **Ory Kratos** | fully headless self-service flows | **JSON Schema identity files and YAML in git** | **Chosen.** Go, Apache-2.0, and the reference implementation of the headless pattern *(documented)* |
| Zitadel | a real headless Session API that covers password, MFA, passkeys, and external IdPs | **its own event-sourced database**, despite its OpenTofu provider | Rejected on driver 1. The same driver rejected Coroot, per [ADR-0500](0500-observability.md#operator-uis-and-dashboards). A second reason: its own guide makes hosted login the default. The guide says it was `designed with security in mind, which limits the customization capabilities`. Its main customization story is to fork a beta Next.js app, and the UI constraint excludes that by name |
| Keycloak | themes, or the Admin and Account REST APIs. It has no first-class headless self-service flow | realm import and export, with drift back to the database | The most mature OSS provider. Its JVM footprint does not fit [ADR-0110](0110-language-and-runtime.md), and extension work is in Java |
| Authentik | flow-based | database | Python, Django, Celery, and Redis add a third runtime and three components. Its B2C self-service flows are less mature |
| SuperTokens | fully headless. The recipe model is API-first, and the caller owns all of the UI | **its own core service and database**. Configuration is partly in code and partly in that store | The closest competitor to Kratos on driver 2. It splits configuration between the SDK's initialisation code and the core's state. So no single committed file describes the identity setup |
| Logto | headless Management and Experience APIs | its own database, with a Terraform provider over the management API | Fails driver 1 in the same way as Zitadel: the API is the source of truth, and git holds a script that talks to it |
| Casdoor | a headless API, but the UI is the primary surface | database, with configuration objects | Broad protocol coverage across a wide feature surface. It has the same database-as-truth problem |

Sources:

- [Ory Kratos, self-service flows](https://www.ory.sh/docs/kratos/self-service), [Keycloak](https://www.keycloak.org/documentation), [Zitadel](https://zitadel.com/docs), [Authentik](https://docs.goauthentik.io/), [Logto](https://docs.logto.io/).

### OAuth2 and OIDC server

The platform needs this server only when a third-party client gets its own credentials. First-party browsers use Kratos sessions.

| Option | 4 Added runtime and datastore | Consent flow integrates with the chosen IdP | 1 Config source of truth | Verdict |
| --- | --- | --- | --- | --- |
| **Ory Hydra** | none: Go on the existing Postgres | **yes, first-party with Kratos** | YAML plus committed client definitions | **Chosen.** The only option that adds an OAuth2 server and does not also add a second identity system *(reasoned)* |
| Keycloak | a JVM, and its own store | it *is* the IdP, so the question goes away, and so does Kratos | realm import, with drift to the database | To adopt it here decides the row above again, and [ADR-0110](0110-language-and-runtime.md) bars the runtime |
| Zitadel | its own event-sourced store | as above, it replaces Kratos | its own database | Same: it is an IdP that also does OAuth2. It is not an OAuth2 server for an IdP it does not own |
| Authentik | Python, Django, Celery, Redis | as above | database | Same shape, heavier |
| Dex | none: Go, and it can run with no storage | **no**. Dex federates *upstream* identity providers. It issues tokens for users it does not own | committed YAML, the best of the field on driver 1 | The thinnest. It is a federating proxy, not an authorization server with its own consent and client management |
| Authelia | Go, plus a session store | no: it has its own identity model | committed YAML | An access-control portal that gained an OIDC provider. Its user model is not the Kratos model |
| Build our own | none | does not apply | ours | Excluded by [ADR-0000](0000-foundations.md): the platform does not hand-roll security-critical infrastructure |
| Ship no OAuth2 server, the baseline | none | does not apply | does not apply | Correct for a project that serves no outside client. That project picks the `internal` api mode of [ADR-0117](0117-updates-and-setup-modes.md), and `just init` removes Hydra |

Sources:

- [Ory Hydra](https://www.ory.sh/docs/hydra/), [Ory Hydra, login and consent](https://www.ory.sh/docs/hydra/guides/custom-ui-oauth2).

### Authorization engine

The day-one requirements are ReBAC, not flat RBAC. They include cross-org sharing, a role per org per resource, and reverse-index questions such as `which resources can this user see`. That limits the field to Zanzibar-style engines.

| Engine | 3 Model and capability | Governance | 4 Fit | Verdict |
| --- | --- | --- | --- | --- |
| **OpenFGA** | Zanzibar ReBAC. ABAC through CEL conditions and contextual tuples. Reverse index through `ListObjects` and `ListUsers` | **CNCF**: vendor-neutral, with contributors from many vendors | a single Go binary on Postgres. `.fga` DSL, `fga model test` in CI, and the official Go SDK behind a seam | **Chosen.** It matches SpiceDB on capability and operational shape, and wins on governance. Contextual tuples also let a check read data at request time. This eases the sync that the dual write carries *(reasoned)* |
| SpiceDB | Zanzibar ReBAC. ABAC through CEL caveats. The strongest reverse-index and `Watch` APIs. `ZedToken` consistency | single-vendor | a single Go binary on Postgres | The credible fallback, equal on capability. It loses only on governance. Its consistency advantage matters only at large scale |
| Ory Keto | Zanzibar ReBAC. ABAC only through OPL. No conditions, no `Watch`, and no batch | single-vendor, with some features source-available | fits the existing Ory stack | The thinnest feature set of the mature engines. It has licence-gated extras and no advantage that offsets them |
| Permify | ReBAC plus first-class ABAC. Native multi-tenancy | single-vendor, under corporate ownership. A smaller community | Go on Postgres | Capable. Its adoption is narrower than a vendor-neutral option of equal capability, so it is the weaker long-term bet |
| Topaz | a ReBAC directory **plus full OPA with Rego**, the most expressive. Weak reverse-index and large-scale query APIs | community-maintained, with no sponsoring vendor. Pre-1.0 | edge or sidecar with an embedded directory, so authz data must be replicated to every instance | The richest policy language, and the worst data-sync story of the field |
| Casbin | a PERM-model **library** with role inheritance and implicit-permission queries. **No relationship-graph traversal and no reverse index over resources** | Apache, vendor-neutral | in-process. Ports in other languages must agree on matcher semantics | Not a Zanzibar engine. It answers `what may this user do` well. It answers `which resources can this user see` only by enumeration, and that is the day-one requirement |
| Oso | policy-as-code in Polar, with relationship rules evaluated over the application's own data | single-vendor. [The open-source library is deprecated](https://www.osohq.com/docs/oss/any/getting-started/deprecation.html) in favour of the hosted Oso Cloud | in-process as a library, or a call to that service | The maintained path is a third party's service, and principle 3 excludes that. The self-hosted part that is left is a library that its author no longer develops |
| In-process RBAC per service | hand-rolled | ours | differs per service | The complex cases exist from day one. A later move to a Zanzibar engine is a data migration per feature |

Sources:

- [OpenFGA](https://openfga.dev/docs), a CNCF project, [SpiceDB](https://authzed.com/docs), [Casbin](https://casbin.org/), [Oso](https://www.osohq.com/docs), [Permify](https://docs.permify.co/).

Any two Zanzibar engines are interchangeable at the architecture level. The `Checker` seam in `libs/go/authz/` is engine-agnostic. So a change of engine touches one library, the model file, and the chart. It does not touch the services.

### Why ReBAC from day one, not RBAC with a later migration

Many products run on this platform, and only some need ReBAC. So the obvious alternative is to ship flat RBAC and migrate later. This ADR rejects it. The switching cost is three separate costs, and they differ greatly.

| Cost | Difficulty | Why |
| --- | --- | --- |
| **Check sites** | almost free | `Checker.Allowed(ctx, action, resource)` is already the only authz seam, and inline role checks are already forbidden. The platform pays this cost with any engine |
| **Data model** | hard, and it grows as data accumulates | RBAC stores `subject → role`. ReBAC stores `subject → relation → object`. A switch needs a backfill of one tuple per existing relationship. This is trivial while the store holds only `alice is org-admin`. It is costly once per-resource ACL tables exist |
| **Dual-write discipline** | hard and invasive | RBAC in one database is one transaction. ReBAC keeps two stores in sync. To add that late to every authz-relevant mutation path is the difficult part |

The deciding difference is the **shape of the question**. RBAC answers a *subject-shaped* question: what role does this user have. ReBAC also answers an *object-shaped* question: may this user act on *this specific* resource. That question covers sharing, per-resource roles, and cross-org ownership. So:

- A role-shaped product **never needs to switch**. RBAC serves it forever.
- RBAC **cannot serve a per-resource product at all**. That product needed ReBAC from the start, not later.
- So `start with RBAC, migrate later` serves only products that never migrate, or that should never have started on RBAC. The rare true middle case pays the **maximum** accumulated cost of both hard rows. The approach optimises for the worst path.

**The cost:** even at L1 below, this adds the dual-write habit. It also adds one extra Postgres-backed binary that RBAC in the database does not need. The platform accepts this for one tool, one mental model, and no worst-path migration.

### The ingress controller

Traefik is Tier 1, per [ADR-0002](0002-tool-adoption.md). Every inbound request crosses it. Its middleware model expresses the forward-auth chain. The routes are CRDs that the GitOps tree owns. The table compares the two properties that decide this position: how routing is authored, and whether the forward-auth seam is first-class.

| Option | Routing authored as | 6 Forward-auth | Data plane | Verdict |
| --- | --- | --- | --- | --- |
| **Traefik** | `IngressRoute` CRDs, with middleware as separate composable resources | **first-class middleware**, and the chained shape that the next table needs | its own, in Go | **Chosen.** Middleware is a resource, not an annotation. So a reviewer reads the auth chain of a route as a list of objects, not as a string *(reasoned)* |
| Envoy Gateway | Gateway API resources, with policy attachment | through `ext_authz`, the native and more expressive mechanism of Envoy | Envoy | **The runner-up**, and the better data plane. It loses on weight: Envoy plus a control plane is two components, and Traefik is one. `ext_authz` buys expressiveness that this platform spends at the application layer instead |
| ingress-nginx | `Ingress` with annotations, plus snippets | `auth-url` annotations | nginx | The most widely deployed. The annotation model puts routing logic in strings that nothing validates until reload. Configuration-snippet injection is a recurring class of issue |
| HAProxy Ingress | `Ingress` with annotations, or a ConfigMap | `auth-url` | HAProxy | The strongest data plane on raw throughput. Its configuration surface is authored outside the resource model |
| Contour | `HTTPProxy` CRDs, or Gateway API | `ext_authz`, delegated to Envoy | Envoy | The shape of Envoy Gateway, with a longer history and a narrower feature set. Envoy Gateway supersedes it |
| Gateway API on any implementation, no controller chosen | portable resources | implementation-defined | varies | The portability is real, but the forward-auth chain is not portable. So the property it buys does not cover the property that decides the row |

Sources:

- [Traefik, ForwardAuth](https://doc.traefik.io/traefik/middlewares/http/forwardauth/), [Envoy Gateway](https://gateway.envoyproxy.io/), the retirement of ingress-nginx: [Kubernetes blog, ingress-nginx retirement](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/), [HAProxy Ingress](https://haproxy-ingress.github.io/).

**Throughput is not the deciding axis here, and this ADR records that.** At the shape of this platform, every option in this table saturates the network before it saturates itself. So the deciding property is how a reviewer reads an auth chain in a diff.

### Certificate lifecycle

TLS terminates at the ingress above. So this section decides what issues and renews the certificate.

| Option | Renewal | Configuration | 8 Added components | Verdict |
| --- | --- | --- | --- | --- |
| **[cert-manager](https://cert-manager.io/docs/)** | a controller reconciles `Certificate` resources and renews them before expiry | CRDs in the repository | one controller | **Chosen.** The certificate is a Kubernetes object. So a renewal failure is a resource condition that an alert already reads, not a log line in a cron job *(reasoned)* |
| certbot in a `CronJob` | the schedule, and what it writes | a shell script and a mounted secret | one Job and a script to own | A renewal failure is silent until TLS breaks. That is the slowest-arriving failure on the floor. Nothing about this option is cheaper |
| A private CA | we issue it, on our own schedule | ours | a CA to run, plus trust-anchor distribution to every client | The exit if the public ACME dependency becomes unacceptable, per [ADR-0000](0000-foundations.md). It costs a trust anchor on every browser and every client |
| Manual issuance | a person, once a year | none | none | It fails on the wildcard-per-environment shape: a certificate whose renewal is a calendar entry of one person expires in the end |

Sources:

- [cert-manager](https://cert-manager.io/docs/), [Traefik ACME](https://doc.traefik.io/traefik/https/acme/).

Each environment has two wildcard certificates, issued over ACME DNS-01, per *Certificates, DNS, and routing* below. [ADR-0206](0206-cluster-networking.md) holds the record shape and the provider requirement that it implies.

### The forward-auth mechanism

| Option | 8 Added components | 7 Reads a Kratos browser session | 5 Identity passed onward as | Verdict |
| --- | --- | --- | --- | --- |
| **Ory Oathkeeper as ForwardAuth** | **none beyond one Go binary**, no datastore | **yes**, and Hydra JWTs through the same rule set | mutated trusted headers, one shape for every route | **Chosen.** Declarative YAML access rules in git. It is the only option that reads both credential formats of this platform with no hop between them *(reasoned)* |
| Plain Traefik `ForwardAuth` to Kratos `/sessions/whoami` | **none at all** | yes | nothing: `whoami` authenticates but does not mutate the request | The zero-component baseline, and the row that prices the chosen option. Without mutation, every service must strip client-supplied identity headers itself. There is also no rule language to mark a route public |
| oauth2-proxy | one | **no: it speaks OIDC**, and Kratos issues browser sessions, not OIDC tokens | OIDC claims as headers | The usual first answer to this problem. It needs Hydra in front of Kratos before it has anything to validate. That adds an OAuth2 round trip to first-party browser traffic to satisfy a proxy, not a requirement |
| Authelia | one, plus a session store | no: it carries its own identity model | headers | An identity provider with a forward-auth front-end. To adopt it decides the identity provider again instead of serving it |
| Pomerium | one, plus its own state | no: OIDC | headers, with per-route policy | The strongest alternative on expressiveness. It has the same OIDC mismatch. Its policy language is a second home for authorization, against driver 9 |
| Envoy `ext_authz` | Envoy at the edge, beside Traefik or instead of it | through a service we write | whatever that service sets | A mechanism, not a product. It turns the question into *what runs behind it*. A change of ingress is a bigger change than this decision |
| Tyk or Kong | a control plane, a datastore, a plugin runtime | through a plugin | plugin-defined | Rich API management. Its one unique value here is edge OpenAPI validation, and in-service validation already does that, per [ADR-0303](0303-api-contracts-and-lifecycle.md) |
| Traefik's commercial OIDC middleware | none | no: OIDC | headers | It closes the JWT gap in the open distribution of Traefik. It is a paid tier, against principle 3 of [ADR-0000](0000-foundations.md) |
| A DIY ForwardAuth service | one first-party service | yes, once written | ours | Viable. It puts auth-critical validation under our ownership. Oathkeeper has the same shape, is declarative, and someone else maintains it |

Sources:

- [Ory Oathkeeper](https://www.ory.sh/docs/oathkeeper/), [oauth2-proxy](https://oauth2-proxy.github.io/oauth2-proxy/), [Pomerium](https://www.pomerium.com/docs), [Envoy ext_authz](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/ext_authz_filter).

**The OIDC mismatch removes most of the field.** Kratos issues browser sessions, not OIDC tokens. Hydra issues OAuth2 tokens for third-party clients. So every proxy above that expects an OIDC provider needs Hydra in the first-party browser path. That adds an OAuth2 flow that serves the proxy and no consumer.

### Where ops tooling lives

| Option | 10 Browser isolation | Per-tool hosting cost | Verdict |
| --- | --- | --- | --- |
| **A subdomain per tool under a shared `ops.` label** | **each origin is distinct**: cookies, storage, CSP, and rate-limit scope are isolated by construction | none: every tool is served at a root | **Chosen** *(reasoned)* |
| Paths on the product origin | **none**. Path segments share cookies, `localStorage`, and the DOM. So a flaw in code we do not control runs in the same origin as the product session | a fight per tool. The router of Hubble UI is hardwired to basename `/` and returns 404 under any prefix. Grafana needs sub-path serving. Argo CD and the Temporal UI have their own quirks | Both problems disqualify it |
| A flat subdomain per tool, no `ops.` label | isolation per tool, and see below | none | The only domain that covers all of them is the product origin itself. So a shared ops cookie reaches product and merges the tiers again |
| Paths on the product origin with `__Host-` cookies per tool | **none between tools**. The prefix binds a cookie to the host, not to a path, so every tool still shares one origin | the same fight per tool | The cheap middle option, and it does not exist. `__Host-` hardens a cookie against subdomain injection and gives no path isolation, because the same-origin policy has no path dimension |
| A separate registrable domain for ops | strongest: no shared parent | none, plus a second certificate authority chain and DNS zone | Justified only where the parent-scoped cookie is itself the threat. Recorded as the hardening path |

Sources:

- The same-origin policy and cookie scope: [MDN, same-origin policy](https://developer.mozilla.org/en-US/docs/Web/Security/Same-origin_policy), [MDN, cookie Domain attribute](https://developer.mozilla.org/en-US/docs/Web/HTTP/Cookies#define_where_cookies_are_sent).

### How ops origins are named

| Option | Survives a change of tool | 13 Naming decision per tool | Verdict |
| --- | --- | --- | --- |
| **After the tool, lowercased**: `grafana`, `hubble`, `temporal` | no: the URL moves with the tool | none. The name is already chosen | **Chosen.** One sentence, no judgement calls, and a rename happens only on an event that is already a migration *(reasoned)* |
| After the concept: `o11y`, `map`, `workflows`, `s3` | **claimed, but no** | one debate per tool | The theory is that a concept name outlives the tool. It does not hold. A change from a network-flow UI to an APM suite changes the concept too, and the concept of a tool drifts as it grows features. So concept naming produces renames on tool changes *and* naming debates between them. A hostname can also claim territory. A host that claims `observability` makes a complementary second tool look like a rival for the name, not a tool that answers a different question |

This choice has two accepted costs:

- To a newcomer, `pgweb.ops` is less clear than `db.ops`. The table below answers this, because it names the concern next to every host.
- The URL moves when the tool moves. This happens under concept naming too.

Tool names leak the stack. The objection is real but weak here, for three reasons:

- The wildcard certificate keeps individual subdomains out of Certificate Transparency logs.
- Every origin is gated on an operator session with a second factor.
- The `ops.` label already announces that operator tooling exists.

### Where the service API lives

| Option | CORS | 10 Isolation gained | Verdict |
| --- | --- | --- | --- |
| **A path on the product origin, `<host>/api/<resource>`** | **none needed** | does not apply | **Chosen.** A JSON API has no DOM, JS, or browser storage to isolate. So a separate origin protects nothing that it has *(reasoned)* |
| `api.<host>` | created for our own frontend | **none against the cookie**. A `Domain=<host>` cookie reaches `api.<host>` too | The reasons that make it sound right do not hold. WAF and rate limits already attach per path router. The edge already routes `/api/*` to services and `/` to the frontend |
| A separate registrable domain | required | **hard credential isolation**: the app session cookie cannot reach the API | Justified only for that guarantee, or for separate edge and CDN infrastructure at scale. Not the default |
| Per-service paths, `/api/<svc>/...` | none needed | does not apply | Leaks topology into every URL. So a resource cannot move between services without breaking callers |

Sources:

- [MDN, CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS).

## Decision

### Identity provider: Ory Kratos

Kratos handles registration, login, MFA, recovery, settings, and social login. Identity schemas are JSON Schema files at `infra/auth/kratos/identity-schemas/`. All other configuration is YAML at `infra/auth/kratos/`.

The Next.js login UI lives at `apps/frontend/src/app/[locale]/(landing)/auth/` and drives Kratos self-service flows directly.

The session cookie is `SameSite=Lax`, `Secure`, and `HttpOnly`, with the meaning that [RFC 6265bis](https://datatracker.ietf.org/doc/html/draft-ietf-httpbis-rfc6265bis) gives those attributes. This is the first line of CSRF defence. The built-in anti-CSRF token of Kratos covers the self-service flows. The edge Origin check backs up other cookie-authenticated mutations, per *Security headers and Origin policy* below. Browser-side CSP and Server-Actions handling belong to [ADR-0400](0400-frontend.md).

### Session limits

A session lasts at most 30 days, by `session.lifespan` of Kratos. The limit is easy for a start, because many products are simple tools whose users do not want to sign in each day. A product that holds sensitive data shortens it, per OWASP ASVS 5.0 V7.1.1.

Kratos has no timeout for an idle session, so the absolute limit is the only one. The ops tier asks for AAL2 on each request, and a change of a password, a TOTP, or a WebAuthn key ends every other session.

### Password policy

Three controls are on in every environment, with no dependency outside the cluster:

- **`min_password_length: 12`**
- **`identifier_similarity_check_enabled: true`**, which rejects a password that resembles the email or username
- **The common-password check.** A password among the 10,000 most common of 12 or more characters is rejected

The shape follows [NIST SP 800-63B](https://pages.nist.gov/800-63-3/sp800-63b.html):

- Length carries the strength.
- Composition rules and forced rotation are absent, because they push users toward predictable patterns.
- The common-password check is the screening against commonly used values of 800-63B and of OWASP ASVS 5.0 V6.2.4.

That document also defines the **AAL** levels that this ADR uses.

**The check uses the breach-check protocol of Kratos against a list that ships in the frontend image.** Kratos sends the first five hex digits of the SHA-1 of a new password to `https://<haveibeenpwned_host>/range/<prefix>`, and reads `SUFFIX:COUNT` lines. `haveibeenpwned_host` names the apex and the path `common-passwords`. The frontend answers from `apps/frontend/src/lib/auth/common-passwords.json`, which holds the SHA-1 of each password, from the Pwdb top million of SecLists, MIT. So the repo holds no password in clear text.

| Option | Verdict |
| --- | --- |
| **The list in the frontend, through the edge** | **Chosen.** No egress and no new component. The edge already has a certificate that Kratos trusts, and `ignore_network_errors: false` makes the check fail closed *(reasoned)* |
| The public HaveIBeenPwned API | It needs world egress on every password operation, and a closed network has none. With the default `ignore_network_errors`, it fails open silently: on a default-deny cluster each registration waited 20 seconds and then accepted the breached password *(measured)* |
| A separate k-anonymity service | A component to run for one lookup, and a certificate that the Kratos container trusts |

**An update needs no network at run time.** `just common-passwords <file>` rebuilds the list from a local copy of a list in frequency order, and the next image ships it. A project that has the egress can still point `haveibeenpwned_host` at the public API for the full breach corpus.

Locally, the edge certificate comes from the mkcert CA. The local values mount its `ca.crt` and set `SSL_CERT_DIR`, so Kratos trusts it like the browser does.

### OAuth2 server: Ory Hydra, for machine clients

Hydra runs in every environment of the `public` api mode, the default of [ADR-0117](0117-updates-and-setup-modes.md). It issues client-credentials tokens to machine clients: the server of a partner that calls the API. The edge validates those tokens and converts them to the standard identity headers. So **the internal request shape is the same for a browser and for a machine**.

**A machine client acts for one org.** Its registration names the org. Before Hydra issues a token, it calls the token hook of `authz`, which reads the registration and puts `org_id` into the token. The edge then injects `X-User-Id` as the client id and `X-Org-Id` as that org. A service decides through `Checker` as for a person, and a client owns the resources that it creates. A client whose registration names no org gets no token.

**Only machine clients exist.** No app acts for a signed-in person, so the authorization-code grant has no login or consent page. A project that needs one builds that page first.

Its token endpoint is on the product host at `/oauth2/token`, behind the rate limit of the auth routes. Hydra is not used for internal service-to-service calls, which carry no token. It is the only issuer of external tokens. No service mints its own. Its values live in the Ory chart, in `infra/helm/platform/ory/values.yaml`. Each third-party client is an entry in the environment values, which hydra-maester applies to Hydra, per [`offer-the-api.md`](../guide/offer-the-api.md).

**The specifications decide token shape and validation, not this platform.** A third-party integrator brings a library, not a reading of our documentation. Every local variation here is a bug that someone else has to discover.

| Concern | Decision |
| --- | --- |
| Access-token format | a JWT with the claims of [RFC 9068](https://www.rfc-editor.org/rfc/rfc9068): `iss`, `aud`, `exp`, `sub`, `client_id`, `iat`, and `jti`. Hydra sets `typ: JWT`, not the `at+jwt` of the profile, so the edge does not check `typ`. The platform does not use opaque tokens with introspection. With them, the edge calls Hydra on every request |
| Validation | [RFC 8725](https://www.rfc-editor.org/rfc/rfc8725) JWT best practice. The edge rule pins the signing algorithm, so `alg: none` and algorithm-confusion attacks fail by construction. The edge checks `iss`, `aud`, and `exp`. A token minted for one audience is not accepted for another |
| Grants | client credentials for machine clients, the only registered grant. [PKCE](https://www.rfc-editor.org/rfc/rfc7636) is enforced for every client, so an authorization-code client added later already follows the OAuth 2.1 posture. Implicit and resource-owner-password grants are disabled |
| Discovery | the [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html) provider metadata document. A third party configures its client from that endpoint, not from prose that we maintain |

### B2B organisations: an `orgs` service on top of Kratos

Kratos stores identities, not organisations. A first-party `services/orgs/` gives multi-tenancy. It owns:

- organisations and memberships
- the active organisation for a session
- org-level invitations and SSO connection records

The service exists whether or not a B2B feature exists. Without it, a later change adds an organisation boundary through every table and tuple. The service avoids that migration.

**The organisation is the unit of authorization.** Every protected resource in the model belongs to an `org`. A user only ever acts through a role in some org. A user with zero orgs is an account that can own nothing.

So membership is a day-one invariant: **when Kratos creates an identity, the identity gets a personal organisation in which it is `admin`.** The post-registration webhook starts the `RegisterUser` workflow. Its two activities are the same dual write as any authz mutation: the `orgs` rows and the OpenFGA tuple.

Membership is many-to-many, so a user can create more orgs and be invited into others. The personal org is a first tenant, not a limit.

| Model | Tenant created | Gain over eager | Cost |
| --- | --- | --- | --- |
| **Personal org, eager** | automatically, at registration | **Chosen.** No org-less branching. It is a superset of the others, so a sales-led flow adds on top with no change | one-person-org clutter *(reasoned)* |
| Lazy tenant | on the first action that needs one | less clutter | every caller must handle the org-less user. So `identities with no org` becomes normal, not an edge case |
| Owner-creates-first | manually, as a deliberate step | cleanest for pure B2B | a newly signed-up user is stuck with no tenant |
| Invite-only or SCIM | by an admin or an external IdP | fits regulated environments | no self-serve growth, and the provisioning path must exist from the start |
| No org, pure B2C | never: the user is the boundary | simplest if teams never arrive | to add tenancy later is a data migration, and it reworks the ownership relations of the model |
| A single shared default org | at bootstrap | the fewest orgs | **Rejected.** It puts unrelated users in one tenant and breaks isolation |

The default name of the personal org is a **generic constant**, not the user's email. An org can later hold a whole team, and every member invited into it sees its name. So an email there leaks PII into a shared display field, per [ADR-0300](0300-data.md#data-lifecycle-and-privacy). It also goes stale when the mutable email changes. The stable identity is the org id.

A change of model edits the registration webhook path. For the B2C case, it also edits the ownership relations of the model. The `Checker` seam and the authz calls of every service do not change.

### Directory provisioning is deferred

[SCIM](https://www.rfc-editor.org/rfc/rfc7644) lets the IdP of an enterprise customer drive joiners and leavers directly. It is plumbing per customer, so it waits.

| Field | Value |
| --- | --- |
| **Trigger** | the first contract that makes directory-driven provisioning a condition of purchase |
| **Seam** | ✓ mostly. `orgs` already owns memberships, invitations, and SSO connection records. `RegisterUser` already does the membership dual write. SCIM is an authenticated endpoint that drives that path. The gap is deprovisioning. A Kratos identity state change must also revoke sessions and tuples, and no flow does this |
| **Cost if adopted late** | joiners and leavers stay manual. A leaver who keeps access is the audit finding that shows the gap. Adoption then reconciles existing memberships against the directory once per customer |

### Authorization engine: OpenFGA

Services access OpenFGA only through the `authz.Checker` interface in `libs/go/authz/`. A depguard rule confines the SDK to that library.

One engine serves every project at the complexity it needs. **The schema grows, never the tool.**

| Level | Model | Typical instance |
| --- | --- | --- |
| **L1, role per org** | members and admins of an organisation. This *is* flat RBAC | about 15 lines of DSL. Most instances stay here |
| **L2, resource ownership** | `owner`, `editor`, `viewer` on single resources | adds relations to the same file |
| **L3, sharing and hierarchy** | groups, folders, inheritance, cross-org sharing | adds relations to the same file |

The `Checker` interface is identical at every level. So **L1 is the first-class default, not a fallback**:

```fga
type user

type org
  relations
    define member: [user]
    define admin: [user]
    define read: member or admin
    define write: admin
    define manage: admin
```

That is flat RBAC on the engine that also does L2 and L3, so nobody ever migrates tools. Role-shaped usage keeps the tuple set small. Only membership changes write tuples, and they are already an `orgs` operation. So the dual-write surface scales down with it.

| Concern | Decision |
| --- | --- |
| Model authoring | the OpenFGA **DSL** at `infra/auth/openfga/model.fga` is the single source of truth. `just gen-authz-model` transforms it to JSON for the API |
| Scope | **one global model**, not one per service, because authz relationships often cross service boundaries |
| Tests | check assertions at `infra/auth/openfga/fga.yaml`. CI runs `fga model test` and asserts that the JSON matches the DSL |
| Deployment | Helm, on the shared platform Postgres, as a plain Deployment and Service with an `openfga migrate` initContainer. Our own services use the same pattern. OpenFGA ships no first-party operator |
| Bootstrap | OpenFGA needs a **store** and an immutable, versioned **authorization model**, both created in-cluster. A seed Job makes sure that a store named `platform` exists. The Job writes the model and applies the static ops grants. Services resolve the store by name at first use, so no store-ID plumbing is needed. The ids are opaque deploy-time values, not secrets |

### Accepted limitation: no consistency token

SpiceDB's `ZedToken` gives read-after-write consistency per request. OpenFGA has no equivalent, per [openfga/roadmap#67]. It offers only a coarse `HIGHER_CONSISTENCY` flag.

This is not a day-one concern. It matters only at large, heavily replicated scale, and nothing here depends on it. The `Checker` runs at default consistency, and the dual write passes no token.

| Field | Value |
| --- | --- |
| **Trigger** | a read-after-write staleness bug appears in production: a user completes a mutation and is then denied the resource it granted |
| **Seam** | ✓ every read goes through `Checker`. So higher consistency is an argument per call site inside one library, not a change in any service |
| **Cost if adopted late** | the failure has already reached users as an intermittent permission error. That is the hardest class of authz bug to attribute |

[openfga/roadmap#67]: https://github.com/openfga/roadmap/issues/67

### Dual-write discipline

Every authz-relevant mutation runs in a Temporal workflow, per [ADR-0302](0302-temporal.md). These mutations are create, share, transfer, and delete on a protected resource. The workflow holds the database write and the OpenFGA write as activities, so the pair cannot half-apply.

A direct database write to an authz-relevant table outside a workflow blocks review. `just lint-authz-dual-write` enforces this.

### Authorization is split by who owns the code

The rule `the edge validates, services decide` assumes that a first-party service exists to decide. Operator dashboards are third-party and cannot call `Checker`. So their authorization happens at the edge in two layers.

| Layer | Mechanism |
| --- | --- |
| **Coarse gate, mandatory** | Every ops route sends the session to `services/authz` through the `remote_json` authorizer. The coarse check needs the `metadata_public.operator` flag and an **AAL2** session, and makes **no OpenFGA call**. This is deliberate: the debugging surface does not share fate with the product authorization plane. An OpenFGA outage must not lock every operator out of the dashboards they need to diagnose it. See [`docs/guide/break-glass.md`](../guide/break-glass.md) |
| **Fine gate, optional** | `OPS_FINE_GRAINED=true` in `services/authz` adds a check of `view` on `dashboard:<tool>` through `Checker`. It is off until an operator should reach some tools and not others. Until then, the coarse gate expresses the same policy. The cost of the wait: every operator has access to every tool |

This is the only sanctioned permission decision at the edge. Product surfaces decide inside the service through `Checker`.

| Surface | Enforcement point |
| --- | --- |
| Product: our code | the app or service decides, through `Checker`. The edge only authenticates. Page-level access is a `Checker` call in the render layer, not a bare session check |
| Ops dashboards: third-party | the edge decides, because the tool cannot run a permission check itself |

The edge validates identity and injects headers, and it does not call the authz engine for a product route. Service-to-service calls bypass the edge and authorise the forwarded identity in the same way. A loss of the authz plane degrades the ops tier to `any operator reaches any tool`, never to `nobody reaches anything`.

### The first operator

The admin console promotes operators, and only an operator can reach the console. So every environment needs one operator that no console created.

**Each environment seeds one first operator from a committed, encrypted credential.** The credential is the `first-operator` entry of the environment's SOPS bundle, per [ADR-0202](0202-secrets.md). It holds an email address and a random password. A Job in the identity chart imports that identity into Kratos with the operator claim. The Job also creates the identity's org and writes the `group:operator` grant. These are the same three facts that the console writes.

| Option | What a new environment needs | Verdict |
| --- | --- | --- |
| **A seeded identity from the SOPS bundle** | an age key, to read the password | **Chosen.** The first login needs no cluster credential and no manual step *(reasoned)* |
| Register, then promote with `just ops-grant` | a kubeconfig and a step on a workstation | Kept as the break-glass path. As the only path, it starts every new environment with a manual procedure |
| A default password in the chart | nothing | Every environment that forgets to change it has the same known password |

Three properties bound the credential:

- **The Job seeds only while the environment has no operator.** A project can promote a named person and delete the seeded account. The account then does not come back.
- **The password alone opens nothing on the ops tier.** The ops gate requires AAL2, and Kratos cannot import a second factor. So the first login enrols one. The person who enrols it holds the account from then on.
- **The local tier uses the same mechanism**, per [ADR-0205](0205-environment-parity.md). Its password is committed, because the local SOPS key is the committed throwaway key.

The account is permanent only if the project keeps it. To retire it, promote a named person, delete the identity in the console, and remove the entry from the bundle.

### Security verification: ASVS Level 2

**The application security bar is [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/) Level 2**, pinned to version 5.0. ASVS describes L2 as right for an application that handles significant transactions and personal data. That is the default posture of this platform.

The neighbouring levels do not fit:

- L1 is a floor that a team can reach without design support, and it asserts little.
- L3 targets systems where a breach is a safety event. Its demands reshape decisions made deliberately elsewhere in this set. They include per-transaction reauthentication, full segregation of duties, and an exhaustive access audit.

The version is pinned, so an upstream revision is a reviewed bump and not a goal that moves silently. [ADR-0200](0200-cluster-topology.md) applies the same discipline to the Pod Security Standards version.

**Many ADRs meet the claim together, not this ADR alone.** ASVS is much broader than identity. So this ADR states the bar, and [the security standing](../reference/security-standing.md) names the ADR behind each ASVS chapter in its Evidence column.

**The bar covers first-party surfaces**, and the admin console of [ADR-0401](0401-internal-admin.md) is one. Vendored operator tooling is outside it: Grafana and pgweb, per [ADR-0500](0500-observability.md#operator-uis-and-dashboards). [ADR-0400](0400-frontend.md) draws the same boundary for accessibility, for the same reason. A claim over software we do not write is a claim we cannot keep.

**A named holder verifies the claim on a cadence.** L2 is a design claim, not a test result. A claim that nobody examines becomes false over time. So the examination is scheduled, not only intended:

| Field | Value |
| --- | --- |
| Owner | the platform team, as a whole. For each row of the security standing, the owner of the ADR that its Evidence names verifies it |
| Cadence | once per ASVS release, and on any change to the ADR that a row names. The quarterly review issue of [`upstream-status.md`](../reference/upstream-status.md) is the reminder |
| Artefact | the Status and the Checked date of each row in the security standing |
| Failure | a row that stays unexamined for a full cadence goes back to `not checked`. The bar stays the target and stops being a claim |

**The first check is a full pass.** It is different work from the cadence that follows, and a project chooses how to do it:

| Way | Cost | Result |
| --- | --- | --- |
| Read the ASVS requirements against the implementation in-house | the reader's time | verdicts that a maintainer can act on directly |
| Commission a third-party assessment | money | verdicts with an auditor's name on them. It pays only where an outside party must believe the result |

### The edge: validate once, headers everywhere after

The edge is **Traefik fronting Ory Oathkeeper**. No full API-management gateway is deployed by default.

```text
Internet
  → Traefik       TLS, routing, load balancing, rate limiting
  → Oathkeeper    validate Kratos session or Hydra JWT → strip → inject X-User-Id / X-Org-Id / X-Roles
  → service       reads identity headers only; Checker authorises

service → service forwards the same headers; NetworkPolicy gates reachability; no token on the path
```

Oathkeeper **strips any client-supplied identity headers** before it sets the authoritative ones. Services read identity only from those headers and never parse a JWT. `authmw` is a trusted-header reader.

This is the single request shape: every service, edge-origin or internal, reads identity in the same way.

| Stage | Behaviour |
| --- | --- |
| Edge validation | Oathkeeper validates the Kratos session cookie, or the Hydra-issued JWT by the rules of [`jwt-validation.md`](../reference/jwt-validation.md) |
| Header injection | Oathkeeper **strips any identity headers that the client supplies** and injects authoritative `X-User-Id`, `X-Org-Id`, and `X-Roles` |
| Service read | `libs/go/authmw/` reads the headers into a typed principal. Services never fetch JWKS or parse a JWT |
| Service to service | no token. The same headers are forwarded, gated by Cilium NetworkPolicy. This is network identity, not a machine token per call |

**A denial at the edge looks like a denial from a service.** Oathkeeper rejects a request before any handler runs, so it is the other error producer of the platform. Its `401` and `403` responses carry `application/problem+json` in the shape that [ADR-0303](0303-api-contracts-and-lifecycle.md) fixes, with `type`, `title`, and `status`. So a generated client has one error branch, not one per producer. Oathkeeper cannot template its error body. So the `errors` middleware of Traefik replaces it with a static document from the `edge-errors` chart, and keeps the status. A static document carries no `trace_id`.

### Where this sits against zero trust

A reader who knows [NIST SP 800-207](https://csrc.nist.gov/pubs/sp/800/207/final) stops at the diagram above. A service that trusts a header is the thing that zero trust exists to remove. The position is deliberate: **this platform takes the authorization model of 800-207 and declines its transport model.**

| Tenet | Here |
| --- | --- |
| Access is granted per request and per resource, and evaluated dynamically | **held.** Every protected call goes through `Checker` against OpenFGA. Nothing is authorised only because it reached the service |
| All communication is secured, whatever the network location | **held.** WireGuard encrypts all east-west pod traffic, per [ADR-0206](0206-cluster-networking.md) |
| No implicit trust comes from network position | **declined.** A service trusts `X-User-Id` for two reasons. Cilium default-deny guarantees that only sanctioned callers reach its port. Oathkeeper strips client-supplied headers at the edge. That is positional trust, and it is the assumption that 800-207 removes |

The concession buys these properties:

- handlers with no auth code
- one identity shape for every caller
- no token minting or verification per hop
- no sidecar on the hot path

It costs this: code that runs inside a sanctioned caller can forge identity to a downstream service. The blast radius is the egress allowances of that caller. The `restricted` profile bounds it further, because it limits what a compromised pod can do at all, per [ADR-0200](0200-cluster-topology.md).

**The seam is built, and this platform owns its trigger, not an auditor.** [ADR-0206](0206-cluster-networking.md) makes per-workload certificate identity a Cilium mutual-auth and SPIFFE upgrade. It fires on any of three conditions:

| Trigger | Why it is the right threshold |
| --- | --- |
| A service performs a **monetary mutation** | The cost of the concession is a forged identity that a downstream service accepts. Where that buys money and not data, egress allowances no longer bound the blast radius |
| A **second team** owns a service in this cluster | Positional trust assumes that every sanctioned caller is code that this team reviewed. With a second owner, `sanctioned` becomes a claim about the review of another team |
| Compliance requires an **auditable CA chain** | The external reason, and the weakest of the three. It fires on the calendar of another party, not on the risk of this platform |

The upgrade converts positional trust into cryptographic trust, and it changes only the transport. The authorization half already follows 800-207, so nothing above it moves.

This platform can observe the first two conditions in its own repository. So its largest accepted risk does not depend on an external party to notice it. The example `payment` service does not fire the first condition: it moves no money and holds no processor credential, per [ADR-0302](0302-temporal.md). A service that moves money makes a different claim, and that claim fires the trigger.

**A route allowlist bounds what a forged identity can reach.** A sanctioned caller has a valid identity and still sets any `X-User-Id`, so mutual auth would not remove the cost. The response is to limit each sanctioned caller to the routes it uses. The spec of a service marks its east-west operations `x-audience: cluster`. The values of the service list, for each caller, the methods and paths of the operations that it calls, in `networkPolicy.allowFromRoutes`. Cilium's Envoy reads each request and answers `403` to any other method and path. This needs no change in service code. A service that performs a monetary mutation limits its east-west callers this way. A compromised caller can still forge identity on its own routes. Only a signed identity from the edge removes that.

### Rate limiting

Traefik's middleware throttles auth-sensitive routes per source: login, signup, and password reset. This is a security control, independent of any public API.

**The source is the peer address of the connection to Traefik.** Traefik deletes `X-Forwarded-For` from a peer that it does not trust. An `ipStrategy` with a `depth` then resolves to an empty string, and every client shares one bucket. So the middleware keeps the default source criterion.

**Every hop in front of Traefik keeps the client address.** The NodePort Service uses `externalTrafficPolicy: Local`, and Traefik runs as a DaemonSet. A packet then reaches a Traefik pod on the node where it entered. Cilium does not replace its source with a node address. A layer 4 hop in front of the cluster forwards with DNAT or with proxy protocol, never with SNAT alone.

**A layer 7 proxy in front of Traefik is a trust decision.** Examples are a CDN and a cloud HTTP load balancer. Its address ranges go in `forwardedHeaders.trustedIPs` on the entry point. The rate limit lists the same ranges in `ipStrategy.excludedIPs`, so Traefik takes the right-most address that is not a trusted proxy. The origin admits connections only from that proxy, so a direct request cannot choose its own address.

**Services do not parse `X-Forwarded-For`.** The left part of that header is whatever the client sent. A control that keys on the client address runs at the edge, where the trust decision above is made once.

**Per-API-key tiered quotas are deferred.** They are a feature of full API management, and the platform wants nothing else from such a gateway.

| Field | Value |
| --- | --- |
| **Trigger** | a project bills for API access, so the quota of a caller differs by contract, not by route |
| **Seam** | ✓ the public API is already a distinct audience with its own routes, per [ADR-0303](0303-api-contracts-and-lifecycle.md). So a gateway goes in front of those routes only, behind a per-project flag. First-party browser traffic keeps the path above |
| **Cost if adopted late** | the API is already billed against counters kept somewhere else, usually in a service. Those counters become the migration, not the gateway |

### Security headers and Origin policy

Every route passes through the edge, so blanket headers live here.

| Control | Where |
| --- | --- |
| `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, HSTS | a Traefik `Middleware` on all responses. These directives never vary per request |
| The nonce-bearing `script-src` directive | the frontend, per [ADR-0400](0400-frontend.md) |
| **CSRF Origin check** | an Oathkeeper rule that rejects cookie-authenticated state-changing requests whose `Origin` is not the project's own domain. The browser does not attach bearer tokens, so bearer-token traffic is exempt |

The Origin check backs up the `SameSite=Lax` session cookie and the Next.js Server-Actions check of [ADR-0400](0400-frontend.md).

### Configuration and routing

| Concern | Location |
| --- | --- |
| Oathkeeper access rules | `infra/auth/oathkeeper/` as declarative YAML, deployed beside Kratos and Hydra |
| Traefik routing, rate limits, middleware | `infra/gateway/` as committed Traefik CRDs, per [ADR-0111](0111-monorepo.md) |

**Flat resource routing.** The API is a flat namespace, per *The API path* below. So the edge routes each resource prefix to its backing service through a `PathPrefix` rule per resource. Service topology stays hidden, and a resource can move between services with no URL change.

**The route table is the single registry of resource ownership.** A CI lint fails if two edge-exposed specs claim the same prefix, per [ADR-0303](0303-api-contracts-and-lifecycle.md). The Oathkeeper rule lists the resources under `/api/` and names no service.

There is no gateway-specific API-definition codegen. The spec drives service codegen, and the edge does not consume it.

### Developer portals

The developer portal and the public API reference serve the specs as **filtered projections on the `x-audience` ladder**, never as separately maintained documents. They render the edge `/api` surface. East-west operations appear in no portal, and service READMEs document them.

[ADR-0400](0400-frontend.md) owns the route group. [ADR-0303](0303-api-contracts-and-lifecycle.md) owns the projections.

### Three tiers under one registrable host

`<host>` is the environment host.

| Tier | Origin | Contents |
| --- | --- | --- |
| **Product** | `<host>`, the apex | the Next.js app with landing, auth, `panel`, and `devportal`. `/api/<resource>/*`. The browser telemetry ingest path |
| **Ops** | `*.ops.<host>` | one origin per operator tool |
| **Team** | `{tool}.<host>`, a sibling of the apex | a first-party team tool that signs people in through the forge, outside the ops gate: desk, per [ADR-0115](0115-work-tracking.md#desk) |

The service APIs stay **same-origin** under the flat path. The browser app is their only first-party client. So same-origin avoids CORS and keeps the session cookie scoped naturally.

### Ops-tier hostnames

The grammar is `{tool}.{tier}.{env-host}`. The product tier carries no tier label.

| Tool | Hostname | Note |
| --- | --- | --- |
| Hubble UI | `hubble.ops.<host>` | served at root. Its SPA cannot run under a path |
| Grafana | `grafana.ops.<host>` | sub-path serving off |
| Argo CD | `argocd.ops.<host>` | anonymous behind the ops gate |
| Temporal UI | `temporal.ops.<host>` | served at root |
| Admin console | `admin.ops.<host>` | the only admin surface, per [ADR-0401](0401-internal-admin.md) |
| Headlamp | `headlamp.ops.<host>` | read-only by default, per [ADR-0500](0500-observability.md#operator-uis-and-dashboards) |
| pgweb | `pgweb.ops.<host>` | read-only break-glass |
| Mailpit | `mailpit.ops.<host>` | **non-prod only**. The viewer of the mail sink, per [ADR-0307](0307-outbound-email.md) |
| SeaweedFS admin | `seaweedfs.ops.<host>` | **non-prod only**, and the only exposed surface of that component |
| zot console | `zot.ops.<host>` | the catalogue of the registry. It carries its own credential after the edge gate, per [ADR-0113](0113-supply-chain-security.md#image-registry) |
| Design preview | `design-pr-<n>.ops.<host>` | **dev only**. One pull request's design, per [ADR-0701](0701-product-design-and-discovery.md). Behind the forge sign-in gate, not the operator gate |

The design preview is the one ops origin that serves the product frontend and is not named after an upstream project. A design under review is an operator tool, not a product surface. No customer reaches it, and it shows fixtures, not data. So it sits under the existing `*.ops` wildcard certificate, but behind its own gate.

**A design preview has a forge sign-in gate, not the operator gate.** Its reviewers are designers, product people, and engineers. They all have a forge account, and most have no Kratos operator account with a second factor. So oauth2-proxy, with the forge as its OIDC provider, decides access, and only members of the forge organization pass.

| Concern | Decision |
| --- | --- |
| Why not the operator gate | it requires a Kratos operator session at AAL2, which most reviewers do not have |
| Why not a forge login in Kratos | one Kratos serves the customers and the operators. A Forgejo login method would show in the customer login and registration flows, and it would create staff identities in the customer store |
| Why oauth2-proxy here | the forward-auth options above reject it for the ops gate, because Kratos does not speak OIDC. The forge does, so that reason does not hold for this gate |
| Sign-in origin | `oauth2-proxy.ops.<host>`, named after the upstream project like every ops host. The forge returns the reviewer there, because an OAuth2 client needs a fixed redirect address |
| Cookie | `_design_preview`, `HttpOnly`, `Secure`, and `SameSite=Lax`, for `.ops.<host>`, so one sign-in covers every preview host. The other ops origins receive it and ignore it. The preview route removes it before the pod |
| Who passes | a member of the forge organization, read from the `groups` claim |

Its code comes from a pull request, which can come from a fork. A maintainer reads that code before the label, and CI builds and signs it, so the origin is first-party. The edge still treats it as less trusted than the other ops tools. It strips the session cookie before the request reaches the pod. It also replaces the page's Content Security Policy with one that allows only the preview's own origin. So code on that origin cannot read the operator session or call another origin under `<host>`.

### The one origin outside both tiers

| Origin | Gate |
| --- | --- |
| `registry.<host>` | the registry's own credentials, per [ADR-0113](0113-supply-chain-security.md#image-registry), never the operator session |

A registry client is not a browser. `docker login`, containerd, and BuildKit speak the authentication challenge of the OCI distribution spec. They follow no redirect to a login page. So forward-auth in front of this origin fails every push and every pull with a document that the client cannot read. The origin sits outside the `ops.` label for the reason that the label exists. It never sees the operator cookie, so it must not be inside the scope of that cookie.

### The local environment's host name

A local tier fills the `envHost` slot like any other environment, per [ADR-0205](0205-environment-parity.md). So the grammar above holds unchanged, and only the domain differs. That domain is **`dev.localtest.me`**. Its `dev` label is the environment slot, not a local marker. This keeps the local values file in the same shape as a deployed one. The label also scopes the operator session cookie. A cookie on a bare shared domain goes to every other project that uses that domain.

The field splits into two families, and each buys the same property at a different price.

| Option | Standing | What it costs |
| --- | --- | --- |
| **`localtest.me`**, and also `lvh.me` and `vcap.me` | none: an ordinary registration | **Chosen.** A real public DNS wildcard to `127.0.0.1`. So it resolves identically on every machine and every client, with no setup. The price is a dependency on a domain that someone else owns *(reasoned)* |
| `.test` | RFC 6761 §6.2, reserved for testing | It never collides, and the RFC specifies that it answers **NXDOMAIN**. So it resolves only where a wildcard resolver is installed. That setup is per machine and differs by operating system |
| `.localhost` | RFC 6761 §6.3, the strongest specification of the three: resolvers **SHOULD** return the loopback address | Rejected. The specification is a SHOULD, and implementations disagree. On a developer machine, Go's resolver returned `no such host` for a name under `.localhost`. `getent` answered `::1`, with no IPv4. So a perf suite written in Go cannot reach the edge |
| `nip.io`, `sslip.io` | none | Encodes an IP in the name. That answers a question that a loopback edge does not ask. It is the right answer if the tier moves to a routable address |
| `.internal` | reserved by ICANN and never delegated. No IETF standard | The same resolver requirement as `.test`, with less precedent |

**The property being bought is zero setup.** A name that resolves everywhere makes the domain invisible to a newcomer. The standing risk is that the domain is a registration, not a reservation. That risk is real. `xip.io` was the most widely adopted member of this family. It was withdrawn after its whole domain was classified as social-engineering content. That is a hazard of the redirect pattern, not of one operator.

**The trigger to move is that class of loss, and the destination is `.test`**, which keeps the grammar. `.localhost` is not a destination. It has the same migration cost and keeps a resolution problem.

**The registry is the exception, and it is not on this surface at all.** `registry.localhost:5000` is a docker container name that the embedded DNS of the container runtime resolves. It is not a host name that a browser resolves. The client makes the difference. Inside a node, `127.0.0.1` is the node. So any name that resolves to loopback sends an image pull to the wrong place. The registry also cannot sit behind the edge, because the edge's own image has to be pulled before the edge exists, per [ADR-0113](0113-supply-chain-security.md#image-registry). A `.localhost` name is right here for the same reason that it is wrong above. Nothing browses it, and only the resolver of the container runtime has to agree.

**The console is the same backend on the other side of that line.** `zot.ops.<host>` serves the catalogue to a browser and takes the full ops chain. `registry.<host>` serves the distribution API to a client that cannot pass that chain. It is one process with two origins. The kind of client that arrives chooses the gate, not the port that answers.

The cluster's own pulls do not use `registry.<host>` at all. A kubelet reaches the Service directly. The origin exists for the pipeline that pushes, and for a person who inspects what was pushed.

**A tool behind the ops gate does not ask for a second password.** Every origin under `ops.<host>` is reached only through Oathkeeper. Oathkeeper has already proved an AAL2 operator who holds the grant for that tool. The port of each tool admits traffic from the gateway only. So the built-in login of a tool guards a door that is already locked. It also adds a credential to generate, rotate, store, and find. So Grafana serves with its anonymous role, and Argo CD serves anonymously with `policy.default: role:admin`.

The SeaweedFS admin UI is served in the same way. `weed` starts without `-admin.password`, so it registers no login route at all. The dashboard answers whoever the edge let through.

This places one real requirement on such a tool: it must be unreachable except through the edge. The network policy does this. A tool whose port admits traffic from anywhere else still needs its own login.

**Where the login of a tool cannot be switched off, a proxy presents its credential for the browser.** The zot console is the case. The login is not that surface's to waive, because the console and the distribution API are one process under one access policy. The only switch that silences the prompt is an anonymous read policy, and it opens every pull on `registry.<host>`, per [ADR-0113](0113-supply-chain-security.md#image-registry).

So a small reverse proxy runs in the zot pod. It adds the `Authorization` header of the pull identity and serves the `zot.ops.<host>` origin. The operator meets the ops gate and nothing more. The credential stays in the Secret that the proxy reads, not in the memory of a person. The proxy admits traffic from the gateway on its own port. So the requirement `unreachable except through the edge` holds for it as for any other origin.

**A component that exposes several UIs gets one origin, not several.** SeaweedFS ships a master UI, a filer UI, and an admin UI. Only the admin UI is routed. The others are diagnostic surfaces, reached in the same way as any unrouted surface. An origin per internal view multiplies CSP, rate-limit, and session surface, and it adds no operator capability that the admin UI lacks. The production instance runs outside the cluster, per [ADR-0200](0200-cluster-topology.md). So it has no `ops.<host>` origin at all, and its administration is not an edge concern.

### Why the `ops.` label exists

The browser sends cookies to a domain and its **descendants** only. It never sends them to siblings, or to the other children of a parent.

- Flat ops hostnames have `<host>`, **the product origin**, as their only common parent. So any cookie shared across ops tools also reaches product.
- A nest under `ops.<host>` lets an ops cookie be scoped to that label. It covers every tool and **not** the apex.

The `ops.` segment is the mechanism that makes `one operator login, isolated from product` possible on a single registrable host.

### Cookie and session model

**Default: one parent-scoped session cookie**, shared across the apex and every ops origin. This is accepted because every origin under `<host>` is first-party and edge-gated. **Per-tool authorization and a required second factor on the ops tier enforce tier isolation, not the cookie scope.** A compromised non-operator product session that reaches an ops origin is still denied by the dashboard gate.

**The property traded away deliberately is token-level isolation.** The browser sends the session token across the whole subtree. So an XSS on the high-surface product origin can ride the session of an *operator* into the ops tools. The product-origin CSP of [ADR-0400](0400-frontend.md) is the compensating control.

**This is the highest-severity accepted risk of the platform.** Its properties:

- The impact is every ops tool that an operator can reach, which is the control surface of the cluster.
- The likelihood is the XSS posture of the product origin.
- The compensating control is a header, not a boundary.

[`docs/reference/risk-register.md`](../reference/risk-register.md) carries its severity.

**Isolation of the token too is a deferred hardening.** The product cookie stays host-only on the apex. The ops tier mints its own scoped session through OIDC, behind one ops-tier auth proxy. The proxy is per tier, not per tool. One Kratos instance cannot issue two cookies with different scopes, and the apex cannot set a cookie on the sibling subtree. So OIDC is the mechanism.

| Field | Value |
| --- | --- |
| **Trigger** | any non-first-party origin is hosted under `<host>`, or the product surface renders content that one user supplies to another. The first makes the shared cookie unsound by construction. The second raises the XSS likelihood that the CSP holds alone |
| **Seam** | ✓ every ops route already passes one forward-auth middleware. So the change is what that middleware validates. No tool is reconfigured, and no URL moves |
| **Cost if adopted late** | the newly added origin could read the shared parent-scoped cookie for as long as it was hosted. No later scoping takes back a token that the browser already sent |

### Certificates, DNS, and routing

- Each environment has two wildcard certificates. One covers the siblings of the apex, and this includes `ops.<host>` itself. The other covers the ops tools, which sit two labels deep. cert-manager issues both.
- Both wildcards resolve to the edge.
- Product routes match on host. Ops routes are one host-matched IngressRoute per tool behind the ops forward-auth middleware. They are host-parameterised, so every environment shares the manifests.

### Content placement: the SEO axis against the trust axis

Two independent axes decide where a surface lives. This rule prevents the mistake of treating them as one.

- **Discoverability favours an apex subdirectory.** Google states that it treats subdomains and subdirectories the same for ranking, so this is not a ranking claim. A subdirectory keeps one host, one certificate, and one analytics property. It is also same-origin with `/api`, and this lets a `try it` console work without CORS.
- **Trust isolation favours a separate origin.** That is a browser guarantee, not a preference.

They conflict only for anonymous content, and one rule resolves the conflict: **the first axis applies only to surfaces that are both anonymous and indexable. Anything behind a login is `noindex`, and trust alone decides its placement.**

| Surface | Placement | Deciding axis |
| --- | --- | --- |
| Product docs, blog, guides, changelog | apex subdirectory | anonymous and indexable |
| Public API reference, `public` operations only | apex subdirectory | anonymous and indexable. First-party and read-only |
| Dev portal, audience `>= internal` | apex subdirectory | behind the session and `Checker`. Same-origin with `/api` |
| Partner credential dashboard | its own subdomain, separate auth realm | behind login, so `noindex`. A non-Kratos realm must not share the apex session cookie |

**The public API reference ships, and the partner credential dashboard is deferred.** The reference is the anonymous page `/docs/api`, per [ADR-0303](0303-api-contracts-and-lifecycle.md). A machine client is registered in git, per [`offer-the-api.md`](../guide/offer-the-api.md), so no partner signs in anywhere yet.

| Field | Value |
| --- | --- |
| **Trigger** | a partner must manage its own credentials, because registration in git no longer keeps up |
| **Seam** | ✓ the tier is a third host under the same wildcard and the same edge. Its auth realm is a second Oathkeeper rule set, not a change to the first. Nothing in the product or ops tiers moves |
| **Cost if adopted late** | partner credentials were already issued through the surface that existed, usually the product origin. So the separation starts with a migration of live credentials and the sessions that hold them |

### The API path

The service API is a **flat resource namespace**. The URL names the resource, not the service that owns it. This is the Stripe and GitHub facade. A caller sees one coherent surface. Which service serves a route is an internal detail, and it can change without breaking a URL.

**Collision governance.** In one flat namespace, two services cannot both own a resource prefix. That is a feature, because a name collision is a real domain-modelling conflict. CI enforces it, so it is not left to chance. The edge route table is the ownership registry, per *Configuration and routing* above.

**East-west endpoints are not on this surface.** They bypass the edge, NetworkPolicy gates them, and they appear in neither docs portal.

**One reserved path sits outside both tiers.** `/.well-known/` on the apex is neither product nor ops surface. The conventions of the web live there, so nothing else claims that prefix. The apex publishes [`security.txt`](https://www.rfc-editor.org/rfc/rfc9116) there, with the contact address of `SECURITY_CONTACT`. A researcher looks there first. Without the file, the report goes to whatever public inbox the researcher can find. RFC 9116 requires an `Expires` time, so the frontend computes it on each request, and the file never goes stale.

**The path holds for a public or partner API too.** Its `x-audience: public` contract and its JWT auth set it apart, not its origin. Versioning never enters the URL. The default is a single live version, and online versioning uses a header, per [ADR-0303](0303-api-contracts-and-lifecycle.md). So the flat resource URL stays stable across versions.

### Single sign-on for the operator consoles

**Offboarding is one action for every console behind the ops gate.** Each one is reached only through the gate, so it signs people in with their Kratos identity, per *A tool behind the ops gate* above. When one Kratos identity is deactivated, access to all of them ends at once.

**The forge is the exception.** It runs outside the cluster and outside the ops gate, per [ADR-0116](0116-forge-and-pipelines.md). So it keeps one local account for each person, and offboarding is two actions: the Kratos identity and the forge account.

**The deferred fix is OIDC from the identity stack in the tree, not a new component.** Kratos is the identity source, and Ory Hydra is the OIDC provider that the forge consumes. Hydra runs in the `public` api mode.

| Option | Verdict |
| --- | --- |
| **Hydra and Kratos, already in the tree** | **Chosen.** No new component, no second identity source, and one offboarding action *(reasoned)* |
| Authentik | The best admin experience in the field, and the wrong shape here. It is a second identity system beside Kratos. So every person exists twice, and offboarding becomes two actions: the problem stated again, not solved. It also brings its own PostgreSQL and Redis |
| Zitadel | A live candidate for this slot. The objections to it are about custom login UIs and config-as-code for *application* identity, and neither applies to hosted-login OIDC. It still loses on the same count as Authentik: a second source of people |
| Keycloak | The same duplication, on a JVM, with realms and mappers to learn |
| Authelia | A tiny footprint, and a forward-auth model that this platform already has in Oathkeeper. It replaces a component and does not add single sign-on |

| Field | Value |
| --- | --- |
| **Trigger** | an offboarding leaves a forge account active |
| **Seam** | ✓ Hydra runs in the `public` api mode. Its consent URL `/auth/consent` needs a page in the frontend first. Forgejo adds an OIDC auth source with no data change, and an existing account links to its Kratos identity at its next login |
| **Cost if adopted late** | each person keeps a separate forge password, and offboarding is two actions: the Kratos identity and the forge account |

**OIDC moves the forge's web login into the cluster's failure domain.** Hydra and Kratos run in the cluster, and the forge runs outside it. After a cluster loss, only the forge's break-glass admin signs in to its web UI. Git over SSH does not change.

**A local admin account is a break-glass credential.** Grafana, Argo CD, and the forge each keep an internal admin that a Kratos deactivation does not reach. So the local admin of each is a **break-glass credential in the secret store**, per [ADR-0202](0202-secrets.md), not a per-person account. It is one credential to rotate, and nobody's personal login.

## Consequences

### Positive

- Login UI freedom: the sign-in surface is the product's own, and there is no fight against vendor templates.
- One way to get a token for human or machine identity.
- Authz is a single coherent model from day one. There is no deferred migration and no per-service RBAC table.
- Schema in files, tests in files, a CLI for debugging, and GitOps for everything.
- Safe for services in other languages: auth integration is a protocol contract, so escape-hatch services take part on equal terms.
- Authz-relevant mutations go through Temporal, so the structure contains the dual-write risk.
- One identity shape across the platform, and service handlers are auth-free.
- The edge validator is one Go binary from a family that the team already operates. There is no Redis, no plugin runtime, and no gateway codegen.
- JWT validation lives at one hardened chokepoint. It is not duplicated into every service.
- Each tier is a separate origin. So an ops dashboard cannot read or script the product app, and a product-side XSS cannot script an ops tool. The browser enforces this, not a convention.
- Each ops tool is also isolated from the others: CSP, headers, rate limits, and storage are per origin.
- Tools that resist path hosting are each served at a clean root, with no base-path fights.
- A logged-in session does not imply tool access.
- Argo CD, Temporal, and the SeaweedFS admin UI each have an auth-gated URL.

### Negative and Risks

- **Kratos, Oathkeeper, and OpenFGA run on day one** for internal-only projects, plus the `orgs` service. Accepted. The constraints are headless login and ReBAC, both from day one, and they make consolidation impossible without compromise. NetworkPolicy replaces the service-to-service token, and this removes a validation path from every service.
- **To build B2B organisations on Kratos is real work.** Accepted. The alternative costs the UI requirement.
- **Dual-write discipline must be enforced.** A direct write that skips the workflow is a silent authz bug. Lint, a review checklist, and integration tests mitigate it. The tests assert the OpenFGA state after every workflow.
- **ASVS L2 is a design claim, not a test result.** No job proves it, so it holds only as far as the security standing records an examination. Its value: a reviewer has a named checklist instead of a private sense of what secure means.
- **L2 is not the bar that every deployment needs.** A regulated project raises it and records the delta in its own ADR. It does not edit this one.
- **The first operator is a shared credential until someone retires it.** Every holder of an age key for the environment can read its password. Before the first login, that reader can also enrol the second factor. So the first login happens directly after bootstrap, and the account is retired when named operators exist.
- **The coarse ops gate is a claim, not a policy check.** An operator whose access should end keeps it until their session expires or someone removes the flag. This is accepted deliberately, so the dashboards survive an authz outage.
- **Internal header trust rests on NetworkPolicy.** A misconfigured policy lets a pod spoof `X-User-Id`. Default-deny in the service template mitigates this, and Hubble flows are the audit surface, per [ADR-0200](0200-cluster-topology.md). This is the recorded deviation from NIST SP 800-207 above, not an unexamined gap. The SPIFFE seam exists to convert this one property.
- **A route allowlist puts Cilium's Envoy on the path of a limited caller.** A restart of `cilium-envoy` on a node fails the calls that cross it for a short time.
- **No edge schema validation.** Generated in-service validation from the same spec mitigates this. Internal calls bypass the edge anyway, so the service is the only point that sees every request.
- **Per-API-key quotas are not available by default.** Accepted. A project adds them when a monetised public API is real.
- **Oathkeeper is one more component to operate.** Accepted. It shares the Ory operational model.
- **A second wildcard certificate and deeper DNS.** cert-manager handles it, and it adds moving parts.
- **No token-level tier isolation in the default model.** Accepted while every origin is first-party. Per-tool authorization, operator MFA, and the product CSP are the compensating controls. The OIDC upgrade closes the gap.
- **Subdomain-takeover hygiene matters more.** Dangling ops DNS must not be left open to a claim.
- **The ops tier depends on one edge auth path.** Its failure locks operators out of every dashboard at once. This is why break-glass is a written procedure, not improvisation. See [`docs/guide/break-glass.md`](../guide/break-glass.md).

## Rules

- The application security bar is OWASP ASVS 5.0 Level 2 for first-party surfaces. Vendored operator tooling is out of scope, and the exclusion is stated, not assumed. `(ref: OWASP ASVS 5.0 L2)`
- Ory Kratos owns human identity. There is no alternate user store.
- Ory Hydra issues external tokens in the `public` api mode. No service issues its own tokens. Access tokens are JWTs. Machine clients use the client-credentials grant, and PKCE is enforced for every client. Implicit and resource-owner-password grants are disabled. `(ref: RFC 9068, RFC 7636, OIDC Core)`
- A machine client acts for the one org that its registration names. The token hook of `authz` puts that org into the token, and a client with no org gets no token.
- The login UI is the Next.js app that drives Kratos self-service flows. Hosted pages are not used.
- The password policy is `min_password_length: 12`, `identifier_similarity_check_enabled: true`, and the common-password check in every environment. The check reads the list of the frontend through the edge and fails closed. `(ref: NIST SP 800-63B, OWASP ASVS 5.0 V6.2.4)`
- The session cookie is `SameSite=Lax`, `Secure`, `HttpOnly`. `(ref: RFC 6265bis)`
- A cookie that no other host reads takes the `__Host-` prefix. The Kratos session cookie takes `__Secure-`, because the ops tier shares it. `(ref: OWASP ASVS 5.0 V3.3.1, V3.3.3)`
- A service logs each 401 and 403 as a security event through `libs/go/apierr`, and Oathkeeper logs each denial at the edge. Kratos writes no audit event for a sign-in, so its request log is the record of each sign-in attempt. `(ref: OWASP ASVS 5.0 V16.3)`
- TRACE is refused at the edge. `(ref: OWASP ASVS 5.0 V13.4.4)`
- A session lasts at most 30 days. A change of a password, a TOTP, or a WebAuthn key ends every other session of the identity. `(ref: OWASP ASVS 5.0 V7.3.2, V7.4.3)`
- `services/orgs/` owns B2B organisations. Other services consult its HTTP API. `(CI: ci-lint)`
- Every protected resource belongs to an `org`, and a user acts only through a role in an org. Every identity gets a personal org at registration through the `RegisterUser` dual write. A single shared default org is not used.
- A change to the tenancy model edits the registration webhook path, and in the B2C case also the ownership relations of the model. It is a deliberate decision per project.
- Directory provisioning ships only after the documented contract trigger fires. Until then, membership changes go through invitations.
- Authorization is OpenFGA, accessed only through the `Checker` interface. Direct SDK use elsewhere is not permitted. `(CI: ci-lint)`
- The OpenFGA schema is one global file. Per-service schemas are not used. `(CI: lint-authz)`
- Authz-relevant mutations run inside a Temporal workflow, with the database write and the OpenFGA write as separate activities. `(CI: lint-authz-dual-write)`
- Inline role checks in handlers are not used. Every permission decision goes through `Checker`. `(CI: lint-authz)`
- The edge gates operator dashboards through `services/authz`, by the coarse claim plus AAL2, with no OpenFGA call. `OPS_FINE_GRAINED=true` adds a check per tool through `Checker`.
- The coarse operator claim is `metadata_public.operator`, written only through the Kratos admin API. It is never an identity trait. Self-service registration and settings write traits, so any visitor can grant a trait claim to themselves.
- An operator is a registered user promoted in the admin console. The console toggle runs one workflow that writes the claim and the `group:operator` grant together. The platform has no operator-creation endpoint. Two paths exist outside the console: the first-operator Job and `just ops-grant`. `ops-grant` needs cluster credentials, and it exists for a console outage.
- Each environment seeds one first operator from the `first-operator` entry of its SOPS bundle. The Job seeds only while the environment has no operator. No chart carries a default password.
- A simple instance uses an L1 schema, which is the first-class default. L2 and L3 grow the same schema on the same engine.
- The edge validates tokens once, with the algorithm pinned and `iss`, `aud`, and `exp` checked. Services do not validate tokens. `(CI: lint-auth-inline; ref: RFC 8725)`
- Identity is carried as `X-User-Id`, `X-Org-Id`, and `X-Roles`. The edge injects these headers, and internal calls forward them unchanged. Services read identity only from these headers. `(CI: lint-authz)`
- Service-to-service calls carry no token. Shared secrets, HMAC schemes, and per-call machine tokens are not used.
- Auth configuration is canonical only at `infra/auth/*`. File injection delivers it to charts. It is never hand-copied inline into the values of a chart. `(CI: ci-gen)`
- Ingress is Traefik with TLS from cert-manager over ACME DNS-01. Oathkeeper sits behind it as the edge identity filter. There is no API-management gateway. `(ref: RFC 8555)`
- Oathkeeper validates the Kratos session or Hydra JWT, strips client-supplied identity headers, and injects the authoritative ones. It does not call the authz engine. `(CI: lint-authz)`
- Every request carries identity in the same header shape. Services read identity from headers and never parse a token. `(CI: lint-auth-inline)`
- Service-to-service calls bypass the edge and forward the identity headers. NetworkPolicy gates them. No token is on the internal path.
- Request-schema validation is service-side. There is no edge schema validation.
- Edge denials return `application/problem+json` in the shape that [ADR-0303](0303-api-contracts-and-lifecycle.md) fixes, from the static documents of the `edge-errors` chart. The default error body of Oathkeeper is not shipped. `(ref: RFC 9457)`
- Rate limiting on auth-sensitive routes is Traefik middleware in `infra/gateway/`.
- The rate limit keys on the peer address that Traefik sees, or on `ipStrategy.excludedIPs` behind a trusted layer 7 proxy. It never sets an `ipStrategy.depth`.
- Traefik runs as a DaemonSet behind a Service with `externalTrafficPolicy: Local`. No hop in front of it replaces the client address with SNAT alone.
- A layer 7 proxy in front of Traefik is listed in `forwardedHeaders.trustedIPs`, and the origin admits connections only from that proxy.
- Services do not parse `X-Forwarded-For`. A control that keys on the client address runs at the edge.
- Static browser-security headers are a Traefik middleware on all responses. The per-request CSP nonce belongs to the frontend.
- An Oathkeeper rule checks the Origin of every cookie-authenticated state-changing request. Bearer-token traffic is exempt.
- The edge routes each resource prefix to its backing service, and the route table is the single registry of resource ownership. `(CI: lint-prose)`
- Hydra runs in the `public` api mode, and its token endpoint `/oauth2/token` is on the product host behind the rate limit of the auth routes.
- A project that needs tiered per-API-key quotas adds a full gateway for its own routes by its own decision. It is not the platform default.
- A caller that a service limits to some of its routes is listed in `networkPolicy.allowFromRoutes`, and only with operations that the spec marks `x-audience: cluster`. The caller is not also in `allowFrom`. `(CI: lint-l7-routes)`
- A service that performs a monetary mutation limits its east-west callers to routes.
- A product rule in `infra/auth/oathkeeper/access-rules.json` names a host of at most three labels, so an ops host matches only its own rule. A host pattern of `<**>` makes Oathkeeper answer `500` for any ops path that starts with an API prefix.
- Each surface belongs to exactly one tier: product on the apex, ops tooling on `*.ops.<host>`, and first-party team tools on `{tool}.<host>`. A team tool signs people in through the forge and never reads the product session cookie. No operator dashboard is served from a product path, and no product surface from an `ops.` subdomain. A design preview is an ops tool, per [ADR-0701](0701-product-design-and-discovery.md).
- The public API reference is an apex subdirectory, `/docs/api`. A partner credential dashboard, when it exists, is on its own subdomain.
- Anonymous, indexable, first-party content is served from an apex subdirectory. A subdomain is used only for a distinct trust boundary, never only because a surface is public.
- The public API docs portal is anonymous. Only credential management is authenticated.
- The service API is a flat resource namespace at `<host>/api/<resource>`, never per-service, and each resource belongs to one service. `(CI: lint-prose)`
- `/.well-known/` on the apex is reserved for web conventions, and no product route claims it. The apex serves `security.txt` with the contact of `SECURITY_CONTACT` and an `Expires` time computed on each request. `(ref: RFC 9116, RFC 8615)`
- The path holds for the public API too. A distinct origin is used only for hard credential isolation, or for separate edge infrastructure at scale. Hard credential isolation needs a separate registrable domain, because a parent-scoped cookie reaches a subdomain.
- Ops-tier hostnames are `{tool}.ops.<host>`, named after the **upstream project**, lowercase, and in the naming charset of [ADR-0003](0003-naming-and-identifiers.md). The name is not the concept the tool serves, not its binary, and not an abbreviation of either. The one exception is the design preview, `design-pr-<n>.ops.<host>`.
- The route to a design preview strips the `Cookie` header and sets a Content Security Policy that allows only the preview's own origin.
- A design preview is behind the forge sign-in gate: oauth2-proxy with the forge as its OIDC provider, which passes only members of the forge organization. No forge login method is added to Kratos.
- The default is one session cookie scoped to the parent host. Per-tool authorization and an AAL2 requirement on the ops tier enforce tier isolation. This is permitted only while every origin under `<host>` is first-party and edge-gated.
- A split of the cookie is the optional token-isolation upgrade. It is mandatory if any non-first-party origin is hosted under `<host>`.
- Each environment provisions both wildcard certificates.
- A bare authenticated session never grants ops-tool access.
- A tool behind the ops gate runs with its own login off, and its port admits only the edge. Where its login cannot be switched off, a proxy in its pod presents the credential.
- `registry.<host>` is outside the `ops.` label, and no forward-auth sits in front of it.
