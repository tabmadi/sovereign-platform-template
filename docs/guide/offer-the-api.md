# Offer the API to an outside party

This guide opens the product API to a machine client outside the organisation, per [ADR-0306](../adr/0306-trust-tiers-and-urls.md). Its trigger is the first party outside the organisation that gets credentials for the API.

The platform ships the contract, the token checks at the edge, and Ory Hydra behind a flag. Some parts are not shipped yet. Each step below says which kind it is.

This guide covers machine clients, which use the `client_credentials` grant. An app that acts for a signed-in user needs the authorization-code grant. That grant needs a login and consent page for Hydra, which the frontend does not have. Build it first, per [ADR-0304](../adr/0304-identity-and-authorization.md).

## 1. Choose the public operations

An operation is offered only when its spec marks it `public`, per [ADR-0303](../adr/0303-api-contracts-and-lifecycle.md).

1. In each `services/<service>/openapi.yaml`, set `x-audience: public` on each operation that you offer. The rest stays `internal` or `cluster`.
2. Run `just gen`. It writes `apps/frontend/public/devportal/openapi/public.json`, which holds only the public operations.
3. Read `public.json`. It is the whole contract that the outside party sees.

`x-audience` scopes the documentation. It is not access control. The edge and the services decide access.

## 2. Turn on Hydra

Hydra issues the tokens, per [ADR-0304](../adr/0304-identity-and-authorization.md). It is off by default. Do this in each environment that serves the outside party.

1. Fill the `hydra-secrets` entry of the environment's SOPS bundle: `secretsSystem`, `secretsCookie`, and `dsn`. The [secrets runbook](secrets-runbook.md) gives the steps. The `hydra` database already exists.
2. In `infra/gitops/platform/<env>/values.yaml`, set `hydra.enabled: true`.
3. In the same file, set `hydra.hydra.config.urls.self.issuer` to `https://<host>/oauth2/`.
4. Run `just gen`. It adds the Hydra and hydra-maester images to the allowlist that Kyverno enforces.
5. Set the same issuer in the Oathkeeper JWT authenticator, as `trusted_issuers` under `authenticators.jwt.config` in `infra/auth/oathkeeper/values.yaml`. The edge then checks the issuer, the audience `api`, and RS256, per [`jwt-validation.md`](../reference/jwt-validation.md).

## 3. Route the token endpoint

The platform does not ship this step yet. The edge has no route to Hydra, so an outside client cannot reach its token endpoint.

1. Add an IngressRoute in `infra/gateway/ingressroutes.yaml` that sends `/oauth2/` and `/.well-known/` on the product host to the public port of Hydra.
2. Add a NetworkPolicy rule that lets Traefik reach that port.
3. Check it with a token request through the edge, as step 4 describes.

## 4. Register the client

Each client is a line in git, per principle 1 of [ADR-0000](../adr/0000-foundations.md). There is no self-service dashboard yet.

1. Add the client to `apiClients` in `infra/gitops/platform/<env>/values.yaml`, such as `{ name: acme, scope: "catalog.read" }`. Name the party it belongs to in a comment.
2. Merge it. Argo CD applies it, and hydra-maester creates the client in Hydra.
3. Run `just hydra-client acme` against the environment. It prints the client id and the secret.
4. Hand the secret over through a secure channel, never by email or chat.

To offboard the party, delete its line and merge. hydra-maester deletes the client.

The client then asks `/oauth2/token` for a token with its id and secret, and sends the token as `Authorization: Bearer` on `/api`. The edge validates it and injects the identity headers. A service decides what the caller may do, as for any other request.

When outside clients become many, build the partner credential dashboard. It lives on its own subdomain with its own sign-in, per [ADR-0306](../adr/0306-trust-tiers-and-urls.md).

## 5. Publish the docs

The platform does not ship this step yet. `public.json` is served only behind the developer-portal sign-in, and an outside party needs it without an account.

1. Write a short ADR that picks a viewer, per [ADR-0400](../adr/0400-frontend.md). A standalone page, such as Redoc or Scalar as one static HTML file, keeps the viewer out of the app.
2. Serve `public.json` and the viewer on an anonymous path under the product host, such as `/docs/api`, per [ADR-0306](../adr/0306-trust-tiers-and-urls.md).

## 6. Limit each client

Do this step when you bill for access. The edge limits auth-sensitive routes for each source address today. A quota for each client is deferred until access is billed, per [ADR-0305](../adr/0305-edge-auth-and-traffic-policy.md). Until then, every client shares the limits of the routes it calls.
