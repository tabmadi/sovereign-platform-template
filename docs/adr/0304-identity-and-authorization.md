# ADR-0304: Identity and Authorization

- **Status:** Accepted
- **Related:** [ADR-0000](0000-foundations.md), [ADR-0002](0002-tool-adoption.md), [ADR-0003](0003-naming-and-identifiers.md), [ADR-0110](0110-language-and-runtime.md), [ADR-0111](0111-monorepo.md), [ADR-0113](0113-supply-chain-security.md), [ADR-0115](0115-work-tracking.md), [ADR-0116](0116-forge-and-pipelines.md), [ADR-0117](0117-updates-and-setup-modes.md), [ADR-0200](0200-cluster-topology.md), [ADR-0201](0201-gitops.md), [ADR-0202](0202-secrets.md), [ADR-0205](0205-environment-parity.md), [ADR-0206](0206-cluster-networking.md), [ADR-0300](0300-data.md), [ADR-0302](0302-temporal.md), [ADR-0303](0303-api-contracts-and-lifecycle.md), [ADR-0307](0307-outbound-email.md), [ADR-0400](0400-frontend.md), [ADR-0401](0401-internal-admin.md), [ADR-0500](0500-observability.md), [ADR-0701](0701-product-design-and-discovery.md)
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
| Zitadel | a real headless Session API | **its own event-sourced database** | Rejected on driver 1. Its own guide makes hosted login the default, and its customization story is a fork of its Next.js app, which the UI constraint excludes |
| Keycloak | themes, or the Admin and Account REST APIs. It has no first-class headless self-service flow | realm import and export, with drift back to the database | The most mature OSS provider. Its JVM footprint does not fit [ADR-0110](0110-language-and-runtime.md), and extension work is in Java |
| Authentik | flow-based | database | Python, Django, Celery, and Redis add a third runtime and three components. Its B2C self-service flows are less mature |
| SuperTokens | fully headless | **its own core service and database** | The closest competitor on driver 2. Its configuration is split between SDK code and the core's state |
| Logto, Casdoor | headless APIs | their own database | Fail driver 1: the API is the source of truth |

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
| **OpenFGA** | Zanzibar ReBAC. ABAC through CEL conditions and contextual tuples. Reverse index through `ListObjects` and `ListUsers` | **CNCF**: vendor-neutral, with contributors from many vendors | a single Go binary on Postgres. `.fga` DSL, `fga model test` in CI, and the official Go SDK behind an extension point | **Chosen.** It matches SpiceDB on capability and operational shape, and wins on governance. Contextual tuples also let a check read data at request time. This eases the sync that the dual write carries *(reasoned)* |
| SpiceDB | Zanzibar ReBAC. ABAC through CEL caveats. The strongest reverse-index and `Watch` APIs. `ZedToken` consistency | single-vendor | a single Go binary on Postgres | The credible fallback, equal on capability. It loses only on governance. Its consistency advantage matters only at large scale |
| Ory Keto | Zanzibar ReBAC. ABAC only through OPL. No conditions, no `Watch`, and no batch | single-vendor, with some features source-available | fits the existing Ory stack | The thinnest feature set of the mature engines. It has licence-gated extras and no advantage that offsets them |
| Permify | ReBAC plus first-class ABAC | single-vendor, a smaller community | Go on Postgres | Capable, and the weaker long-term bet against a vendor-neutral option |
| Topaz | ReBAC plus full OPA with Rego | community-maintained, pre-1.0 | a directory replicated to every instance | The richest policy language, and the worst data-sync story |
| Casbin | a PERM-model library, no reverse index over resources | Apache | in-process | Not a Zanzibar engine. It answers `which resources can this user see` only by enumeration |
| Oso | Polar policies over the app's data | single-vendor, [the open-source library is deprecated](https://www.osohq.com/docs/oss/any/getting-started/deprecation.html) | a hosted service | The maintained path is a third party's service, which principle 3 excludes |
| In-process RBAC per service | hand-rolled | ours | differs per service | The complex cases exist from day one. A later move to a Zanzibar engine is a data migration per feature |

Sources:

- [OpenFGA](https://openfga.dev/docs), a CNCF project, [SpiceDB](https://authzed.com/docs), [Casbin](https://casbin.org/), [Oso](https://www.osohq.com/docs), [Permify](https://docs.permify.co/).

Any two Zanzibar engines are interchangeable at the architecture level. The `Checker` seam in `libs/go/authz/` is engine-agnostic. So a change of engine touches one library, the model file, and the chart. It does not touch the services.

### Why ReBAC from day one, not RBAC with a later migration

The obvious alternative is flat RBAC now and a migration later. This ADR rejects it.

| Cost of a later switch | Difficulty | Why |
| --- | --- | --- |
| **Check sites** | almost free | `Checker.Allowed` is already the only authz seam |
| **Data model** | hard, and it grows with the data | one tuple to backfill per existing relationship, costly once per-resource tables exist |
| **Dual-write discipline** | hard and invasive | ReBAC keeps two stores in sync, and adding that late touches every authz-relevant mutation |

RBAC answers *what role does this user have*. ReBAC also answers *may this user act on this resource*, which sharing, per-resource roles, and cross-org ownership need. A role-shaped product never needs to switch, and a per-resource product needed ReBAC from the start. So `start with RBAC, migrate later` serves only the rare middle case, at the highest cost. The price of ReBAC now is the dual-write habit and one Postgres-backed binary.

### The ingress controller

Traefik is Tier 1, per [ADR-0002](0002-tool-adoption.md). Every inbound request crosses it. Its middleware model expresses the forward-auth chain. The routes are CRDs that the GitOps tree owns. The table compares the two properties that decide this position: how routing is authored, and whether the forward-auth extension point is first-class.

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

Throughput does not decide here: every option saturates the network first.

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
| Plain Traefik `ForwardAuth` to Kratos `/sessions/whoami` | **none at all** | yes | nothing: `whoami` does not mutate the request | The baseline. Every service would strip client-supplied headers itself, and no rule language marks a route public |
| oauth2-proxy | one | **no: it speaks OIDC**, and Kratos issues browser sessions | OIDC claims as headers | It needs Hydra in the first-party browser path, an OAuth2 round trip that serves only the proxy |
| Authelia | one, plus a session store | no: it carries its own identity model | headers | An identity provider with a forward-auth front-end. To adopt it decides the identity provider again instead of serving it |
| Pomerium | one, plus its own state | no: OIDC | headers, with per-route policy | The strongest alternative on expressiveness. It has the same OIDC mismatch. Its policy language is a second home for authorization, against driver 9 |
| Envoy `ext_authz` | Envoy at the edge, beside Traefik or instead of it | through a service we write | whatever that service sets | A mechanism, not a product. It turns the question into *what runs behind it*. A change of ingress is a bigger change than this decision |
| Tyk or Kong | a control plane, a datastore, a plugin runtime | through a plugin | plugin-defined | Rich API management. Its one unique value here is edge OpenAPI validation, and in-service validation already does that, per [ADR-0303](0303-api-contracts-and-lifecycle.md) |
| Traefik's commercial OIDC middleware | none | no: OIDC | headers | It closes the JWT gap in the open distribution of Traefik. It is a paid tier, against principle 3 of [ADR-0000](0000-foundations.md) |
| A DIY ForwardAuth service | one first-party service | yes, once written | ours | Viable. It puts auth-critical validation under our ownership. Oathkeeper has the same shape, is declarative, and someone else maintains it |

Sources:

- [Ory Oathkeeper](https://www.ory.sh/docs/oathkeeper/), [oauth2-proxy](https://oauth2-proxy.github.io/oauth2-proxy/), [Pomerium](https://www.pomerium.com/docs), [Envoy ext_authz](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/ext_authz_filter).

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
| After the concept: `o11y`, `map`, `workflows`, `s3` | **claimed, but no** | one debate per tool | A change of tool changes the concept too, so concept naming brings renames *and* naming debates |

The URL moves when the tool moves, and `pgweb.ops` says less than `db.ops`. The hostname table names the concern beside each host. Tool names leak the stack, but the wildcard certificate keeps them out of Certificate Transparency, and every origin needs an AAL2 operator.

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

**An in-cluster caller of the environment host reaches the edge through `edge-internal`.** DNS resolves the apex to its public address, and the egress policy of a caller allows only the edge. So the pod template of a caller maps the host to the ClusterIP of `edge-internal` with a `hostAliases` entry. A chart with a `hostAliases` value sets it at render time, as the frontend does. The Kratos chart has none, so its pod template carries the label `edge.platform/alias`. The `edge-alias` policy of the kyverno chart then writes the same entry into the pod template of that Deployment or StatefulSet. It does so at admission, and through `mutateExisting` for a workload that existed before the policy. A changed template rolls the pods, so no ordering of Applications is needed. Argo CD keeps the entry, because it applies server-side and diffs against the dry-run of the API server, per [ADR-0201](0201-gitops.md). The ClusterIP comes from `infra/gateway/edge-internal.yaml`, and the host is `<env>.<apex>`. The local cluster rewrites the host in CoreDNS, so only a check of the rendered workloads catches a missing alias. `just verify` checks that each opted-in pod carries it.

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
| **Extension point** | ✓ mostly. `orgs` already owns memberships, invitations, and SSO connection records. `RegisterUser` already does the membership dual write. SCIM is an authenticated endpoint that drives that path. The gap is deprovisioning. A Kratos identity state change must also revoke sessions and tuples, and no flow does this |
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
| **Extension point** | ✓ every read goes through `Checker`. So higher consistency is an argument per call site inside one library, not a change in any service |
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

The admin console promotes operators, and only an operator reaches the console. So **each environment seeds one first operator** from the `first-operator` entry of its SOPS bundle, per [ADR-0202](0202-secrets.md): an email address and a random password. A Job in the identity chart imports it into Kratos with the operator claim. It creates its org and writes the `group:operator` grant, the same facts that the console writes.

| Option | What a new environment needs | Verdict |
| --- | --- | --- |
| **A seeded identity from the SOPS bundle** | an age key, to read the password | **Chosen.** The first login needs no cluster credential and no manual step *(reasoned)* |
| Register, then promote with `just ops-grant` | a kubeconfig and a step on a workstation | Kept as the break-glass path |
| A default password in the chart | nothing | Every environment that forgets to change it shares one known password |

The Job seeds only while the environment has no operator. The password alone opens nothing on the ops tier, because the gate requires AAL2, so the first login enrols a second factor. The local tier uses the same mechanism with its committed throwaway key, per [ADR-0205](0205-environment-parity.md). A project retires the account once it has named operators.

### Security verification: ASVS Level 2

**The design target is [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/) Level 2**, pinned to version 5.0, for first-party surfaces, the admin console of [ADR-0401](0401-internal-admin.md) included. L1 asserts little, and L3 demands per-transaction reauthentication and full segregation of duties. Vendored operator tooling, such as Grafana and pgweb, is outside the target, as [ADR-0400](0400-frontend.md) draws the same line for accessibility.

Many ADRs meet the target together. [The security standing](../reference/security-standing.md) names the ADR behind each ASVS chapter. This repo records the design. A project fills the Status and the Checked date of each row once it examines the deployed system.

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
| Admin console | the console calls a service as the fixed subject `admin-console`, and sends the operator's `X-User-Id` from the edge as `X-Acting-User`. A service reads `X-Acting-User` only from `admin-console`, and logs it, per [ADR-0401](0401-internal-admin.md) |

**A denial at the edge looks like a denial from a service.** Oathkeeper rejects a request before any handler runs, so it is the other error producer of the platform. Its `401` and `403` responses carry `application/problem+json` in the shape that [ADR-0303](0303-api-contracts-and-lifecycle.md) fixes, with `type`, `title`, and `status`. So a generated client has one error branch, not one per producer. Oathkeeper cannot template its error body. So the `errors` middleware of Traefik replaces it with a static document from the `edge-errors` chart, and keeps the status. A static document carries no `trace_id`.

### Where this sits against zero trust

A service that trusts a header is what [NIST SP 800-207](https://csrc.nist.gov/pubs/sp/800/207/final) removes. **This platform takes the authorization model of 800-207 and declines its transport model.**

| Tenet | Here |
| --- | --- |
| Access per request and per resource, evaluated dynamically | **held.** Every protected call goes through `Checker` |
| All communication secured, whatever the network location | **held.** WireGuard encrypts east-west pod traffic, per [ADR-0206](0206-cluster-networking.md) |
| No implicit trust from network position | **declined.** Cilium default-deny lets only sanctioned callers reach a port, and Oathkeeper strips client-supplied headers. That is positional trust |

The concession buys handlers with no auth code, one identity shape, and no token or sidecar on each hop. It costs this: code inside a sanctioned caller can forge identity to a downstream service, within that caller's egress allowances and the `restricted` profile of [ADR-0200](0200-cluster-topology.md).

**The extension point is built, and the platform owns its trigger.** [ADR-0206](0206-cluster-networking.md) makes per-workload identity a Cilium mutual-auth and SPIFFE upgrade. It fires on a **monetary mutation**, a **second team** that owns a service in the cluster, or compliance that requires an **auditable CA chain**. The first two are visible in this repo. The example `payment` service moves no money, per [ADR-0302](0302-temporal.md).

**A route allowlist bounds what a forged identity reaches.** A spec marks its east-west operations `x-audience: cluster`, and the values of the service list each caller's methods and paths in `networkPolicy.allowFromRoutes`. Cilium's Envoy answers `403` to any other route. A service that performs a monetary mutation limits its east-west callers this way.

### Rate limiting

Traefik's middleware throttles login, signup, and password reset per source. **The source is the peer address of the connection to Traefik**, with no `ipStrategy.depth`. Traefik deletes `X-Forwarded-For` from an untrusted peer, so a depth puts every client in one bucket.

Every hop in front of Traefik keeps the client address: the NodePort Service uses `externalTrafficPolicy: Local`, Traefik runs as a DaemonSet, and a layer 4 hop forwards with DNAT or proxy protocol, never SNAT alone. A layer 7 proxy in front, such as a CDN, is a trust decision: its ranges go in `forwardedHeaders.trustedIPs` and in the rate limit's `ipStrategy.excludedIPs`, and the origin admits only that proxy. Services never parse `X-Forwarded-For`.

**Per-API-key tiered quotas are deferred.** They are the one feature of full API management that the platform would want.

| Field | Value |
| --- | --- |
| **Trigger** | a project bills for API access, so the quota of a caller differs by contract, not by route |
| **Extension point** | ✓ the public API is a distinct audience with its own routes, per [ADR-0303](0303-api-contracts-and-lifecycle.md), so a gateway goes in front of those routes only |
| **Cost if adopted late** | counters kept elsewhere, usually in a service, become the migration |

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

A design preview is an operator tool, not a product surface: no customer reaches it, and it shows fixtures. **It has a forge sign-in gate, not the operator gate**, because its reviewers have forge accounts and most have no Kratos operator account. oauth2-proxy, with the forge as its OIDC provider, passes only members of the forge organization.

| Concern | Decision |
| --- | --- |
| Why not the operator gate | it requires a Kratos operator session at AAL2, which most reviewers do not have |
| Why not a forge login in Kratos | one Kratos serves the customers and the operators. A Forgejo login method would show in the customer login and registration flows, and it would create staff identities in the customer store |
| Why oauth2-proxy here | the forward-auth options above reject it for the ops gate, because Kratos does not speak OIDC. The forge does, so that reason does not hold for this gate |
| Sign-in origin | `oauth2-proxy.ops.<host>`, named after the upstream project like every ops host. The forge returns the reviewer there, because an OAuth2 client needs a fixed redirect address |
| Cookie | `_design_preview`, `HttpOnly`, `Secure`, and `SameSite=Lax`, for `.ops.<host>`, so one sign-in covers every preview host. The other ops origins receive it and ignore it. The preview route removes it before the pod |
| Who passes | a member of the forge organization, read from the `groups` claim |

Its code comes from a pull request, so the edge treats it as less trusted than the other ops tools. It strips the session cookie before the pod, and it sets a CSP that allows only the preview's own origin.

### The one origin outside both tiers

| Origin | Gate |
| --- | --- |
| `registry.<host>` | the registry's own credentials, per [ADR-0113](0113-supply-chain-security.md#image-registry), never the operator session |

A registry client follows no redirect to a login page, so forward-auth would fail every push and pull. The origin stays outside the `ops.` label, out of the scope of the operator cookie. `zot.ops.<host>` serves the same process to a browser behind the full ops chain.

### The local environment's host name

A local tier fills the `envHost` slot like any other environment, per [ADR-0205](0205-environment-parity.md), so the grammar above holds. The local domain is **`dev.localtest.me`**. Its `dev` label is the environment slot, and it scopes the session cookie away from every other project on the shared domain.

| Option | Standing | What it costs |
| --- | --- | --- |
| **`localtest.me`**, and also `lvh.me` and `vcap.me` | an ordinary registration | **Chosen.** A public DNS wildcard to `127.0.0.1`, so it resolves on every machine with no setup. The price is a domain that someone else owns *(reasoned)* |
| `.test` | RFC 6761 §6.2 | It answers NXDOMAIN, so it needs a wildcard resolver on each machine |
| `.localhost` | RFC 6761 §6.3, a SHOULD | Rejected. Go's resolver answered `no such host`, so a Go perf suite cannot reach the edge *(measured)* |
| `nip.io`, `sslip.io` | none | Encodes an IP. The right answer only if the tier moves to a routable address |
| `.internal` | reserved by ICANN | The same resolver requirement as `.test` |

The standing risk is the loss of the domain, as happened to `xip.io`. That loss is the trigger to move, and the destination is `.test`, which keeps the grammar. The registry is `registry.localhost:5000`, a container name that only the container runtime resolves. Nothing browses it, and the edge's own image comes from it before the edge exists, per [ADR-0113](0113-supply-chain-security.md#image-registry).

### A tool behind the ops gate has no login of its own

Every origin under `ops.<host>` is reached only through Oathkeeper, which has proved an AAL2 operator with the grant for that tool. So Grafana serves with its anonymous role, Argo CD serves anonymously with `policy.default: role:admin`, and SeaweedFS starts with no admin password. A second login guards a locked door and adds a credential to rotate. The requirement that this places on a tool is that its port admits only the edge, and the network policy holds it.

Where a tool's login cannot be switched off, a proxy in its pod presents the credential. The zot console is the case: its console and its distribution API share one access policy, and an anonymous read policy would open every pull on `registry.<host>`. So the proxy adds the pull identity's `Authorization` header, from a Secret, and admits only the edge.

A component with several UIs gets one origin. SeaweedFS routes only its admin UI, and its production instance runs outside the cluster, per [ADR-0200](0200-cluster-topology.md), with no `ops.<host>` origin.

### Why the `ops.` label exists

The browser sends cookies to a domain and its **descendants** only. It never sends them to siblings, or to the other children of a parent.

- Flat ops hostnames have `<host>`, **the product origin**, as their only common parent. So any cookie shared across ops tools also reaches product.
- A nest under `ops.<host>` lets an ops cookie be scoped to that label. It covers every tool and **not** the apex.

The `ops.` segment is the mechanism that makes `one operator login, isolated from product` possible on a single registrable host.

### Cookie and session model

**Default: one parent-scoped session cookie**, shared across the apex and every ops origin. This is accepted because every origin under `<host>` is first-party and edge-gated. **Per-tool authorization and a required second factor on the ops tier enforce tier isolation, not the cookie scope.** A compromised non-operator product session that reaches an ops origin is still denied by the dashboard gate.

**The property traded away is token-level isolation.** An XSS on the product origin can ride an *operator's* session into the ops tools. The product CSP of [ADR-0400](0400-frontend.md) is the compensating control, a header and not a boundary. This is the highest-severity accepted risk of the platform, and [`docs/reference/risk-register.md`](../reference/risk-register.md) carries it.

**Isolation of the token too is a deferred hardening.** The product cookie stays host-only on the apex. The ops tier mints its own scoped session through OIDC, behind one ops-tier auth proxy. The proxy is per tier, not per tool. One Kratos instance cannot issue two cookies with different scopes, and the apex cannot set a cookie on the sibling subtree. So OIDC is the mechanism.

| Field | Value |
| --- | --- |
| **Trigger** | any non-first-party origin is hosted under `<host>`, or the product surface renders content that one user supplies to another. The first makes the shared cookie unsound by construction. The second raises the XSS likelihood that the CSP holds alone |
| **Extension point** | ✓ every ops route already passes one forward-auth middleware. So the change is what that middleware validates. No tool is reconfigured, and no URL moves |
| **Cost if adopted late** | the newly added origin could read the shared parent-scoped cookie for as long as it was hosted. No later scoping takes back a token that the browser already sent |

### Certificates, DNS, and routing

- Each environment has two wildcard certificates. One covers the siblings of the apex, and this includes `ops.<host>` itself. The other covers the ops tools, which sit two labels deep. cert-manager issues both.
- Both wildcards resolve to the edge.
- Product routes match on host. Ops routes are one host-matched IngressRoute per tool behind the ops forward-auth middleware. They are host-parameterised, so every environment shares the manifests.

### Content placement: the SEO axis against the trust axis

Discoverability favours an apex subdirectory: one host, one certificate, and same-origin with `/api`. Trust isolation favours a separate origin. **Discoverability decides only for surfaces that are anonymous and indexable. Anything behind a login is `noindex`, and trust alone decides its placement.**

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
| **Extension point** | ✓ the tier is a third host under the same wildcard and the same edge. Its auth realm is a second Oathkeeper rule set, not a change to the first. Nothing in the product or ops tiers moves |
| **Cost if adopted late** | partner credentials were already issued through the surface that existed, usually the product origin. So the separation starts with a migration of live credentials and the sessions that hold them |

### The API path

The service API is a **flat resource namespace**. The URL names the resource, not the service that owns it. This is the Stripe and GitHub facade. A caller sees one coherent surface. Which service serves a route is an internal detail, and it can change without breaking a URL.

**Collision governance.** In one flat namespace, two services cannot both own a resource prefix. That is a feature, because a name collision is a real domain-modelling conflict. CI enforces it, so it is not left to chance. The edge route table is the ownership registry, per *Configuration and routing* above.

**East-west endpoints are not on this surface.** They bypass the edge, NetworkPolicy gates them, and they appear in neither docs portal.

**One reserved path sits outside both tiers.** `/.well-known/` on the apex is neither product nor ops surface. The conventions of the web live there, so nothing else claims that prefix. The apex publishes [`security.txt`](https://www.rfc-editor.org/rfc/rfc9116) there, with the contact address of `SECURITY_CONTACT`. A researcher looks there first. Without the file, the report goes to whatever public inbox the researcher can find. RFC 9116 requires an `Expires` time, so the frontend computes it on each request, and the file never goes stale.

**The path holds for a public or partner API too.** Its `x-audience: public` contract and its JWT auth set it apart, not its origin. Versioning never enters the URL. The default is a single live version, and online versioning uses a header, per [ADR-0303](0303-api-contracts-and-lifecycle.md). So the flat resource URL stays stable across versions.

### Single sign-on for the operator consoles

**Offboarding is one action for every console behind the ops gate**, because each signs people in with their Kratos identity. **The forge is the exception.** It runs outside the cluster and the ops gate, per [ADR-0116](0116-forge-and-pipelines.md), so it keeps one local account for each person.

**The deferred fix is OIDC from Hydra and Kratos, already in the tree.**

| Option | Verdict |
| --- | --- |
| **Hydra and Kratos, already in the tree** | **Chosen.** No new component and no second identity source *(reasoned)* |
| Authentik, Zitadel, Keycloak | Each is a second source of people beside Kratos, so offboarding stays two actions |
| Authelia | A forward-auth model that Oathkeeper already provides. It adds no single sign-on |

| Field | Value |
| --- | --- |
| **Trigger** | an offboarding leaves a forge account active |
| **Extension point** | ✓ Hydra runs in the `public` api mode. Its consent URL `/auth/consent` needs a page in the frontend first. Forgejo adds an OIDC auth source with no data change |
| **Cost if adopted late** | each person keeps a separate forge password, and offboarding is two actions |

OIDC moves the forge's web login into the cluster's failure domain. After a cluster loss, only the forge's break-glass admin signs in to its web UI. Grafana, Argo CD, and the forge each keep an internal admin that a Kratos deactivation does not reach. Each is a break-glass credential in the secret store, per [ADR-0202](0202-secrets.md), not a personal account.

## Consequences

### Positive

- The sign-in surface is the product's own, with no fight against vendor templates.
- One identity shape for browsers, machines, and services, so handlers are auth-free and JWT validation lives at one chokepoint.
- Authz is one model from day one, with no per-service RBAC table and no deferred migration.
- Identity schemas, authz models, tests, and clients are files, applied through GitOps.
- Auth is a protocol contract, so a service in another language takes part on equal terms.
- Each tier, and each ops tool, is a separate origin. The browser enforces the isolation, and a logged-in session implies no tool access.

### Negative and Risks

- **Kratos, Oathkeeper, OpenFGA, and `orgs` run on day one**, even for an internal-only project. Headless login and ReBAC from day one require them.
- **B2B organisations on Kratos are real work.** The alternative costs the UI requirement.
- **Dual-write discipline must be enforced.** A direct write that skips the workflow is a silent authz bug. Lint, review, and integration tests that assert the OpenFGA state mitigate it.
- **ASVS L2 is a design target, not a test result.** A regulated project raises it in its own ADR.
- **The first operator is a shared credential until someone retires it.** Every holder of the environment's age key can read its password, so the first login happens right after bootstrap.
- **The coarse ops gate is a claim, not a policy check.** An operator keeps access until the session ends or the flag goes, so the dashboards survive an authz outage.
- **Internal header trust rests on NetworkPolicy.** A misconfigured policy lets a pod spoof `X-User-Id`. Default-deny and Hubble flows mitigate it, and the SPIFFE extension point converts it.
- **A route allowlist puts Cilium's Envoy on the path of a limited caller.** A restart of `cilium-envoy` fails calls across that node for a short time.
- **No edge schema validation, and no per-API-key quotas by default.** In-service validation covers the first, and a project adds the second when it bills for the API.
- **Two wildcard certificates and deeper DNS.** Dangling ops DNS must not be left open to a claim.
- **No token-level tier isolation by default.** Per-tool authorization, operator MFA, and the product CSP compensate, and the OIDC upgrade closes the gap.
- **The ops tier depends on one edge auth path.** Its failure locks operators out of every dashboard, so break-glass is a written procedure, per [`docs/guide/break-glass.md`](../guide/break-glass.md).

## Rules

- The application security bar is OWASP ASVS 5.0 Level 2 for first-party surfaces. Vendored operator tooling is out of scope, and the exclusion is stated, not assumed. `(ref: OWASP ASVS 5.0 L2)`
- Ory Kratos owns human identity. There is no alternate user store.
- Ory Hydra issues external tokens in the `public` api mode. No service issues its own tokens. Access tokens are JWTs. Machine clients use the client-credentials grant, and PKCE is enforced for every client. Implicit and resource-owner-password grants are disabled. `(ref: RFC 9068, RFC 7636, OIDC Core)`
- A machine client acts for the one org that its registration names. The token hook of `authz` puts that org into the token, and a client with no org gets no token.
- The login UI is the Next.js app that drives Kratos self-service flows. Hosted pages are not used.
- The password policy is `min_password_length: 12`, `identifier_similarity_check_enabled: true`, and the common-password check in every environment. The check reads the list of the frontend through the edge and fails closed. `(ref: NIST SP 800-63B, OWASP ASVS 5.0 V6.2.4)`
- An in-cluster caller of the environment host resolves it to `edge-internal` through a `hostAliases` entry in its pod template. It never dials the public address of the edge. `(CI: lint-edge-alias)`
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
- The admin console names the operator behind each call in `X-Acting-User`. A service reads it only when `X-User-Id` is `admin-console`, and its log line of the request names that operator.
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
- Each surface belongs to only one tier: product on the apex, ops tooling on `*.ops.<host>`, and first-party team tools on `{tool}.<host>`. A team tool signs people in through the forge and never reads the product session cookie. No operator dashboard is served from a product path, and no product surface from an `ops.` subdomain. A design preview is an ops tool, per [ADR-0701](0701-product-design-and-discovery.md).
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
