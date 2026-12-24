# Offer the API to an outside party

This guide registers a machine client for a party outside the organisation, and shows the calls that it makes, per [ADR-0304](../adr/0304-identity-and-authorization.md). A machine client is the server of a partner. It uses the `client_credentials` grant and acts for one org. The `public` api mode ships every part, and the `internal` mode removes them.

## 1. Choose the public operations

An operation is offered only when its spec marks it `public`, per [ADR-0303](../adr/0303-api-contracts-and-lifecycle.md).

1. In each `services/<service>/openapi.yaml`, set `x-audience: public` on each operation that you offer. The rest stays `internal` or `cluster`.
2. Run `just gen`. It writes the public contract, which `/docs/api` serves to anyone.
3. Read the contract at `/docs/api`. It is the whole contract that the outside party sees.

`x-audience` scopes the documentation. It is not access control. The edge and the services decide access.

## 2. Register the client

Each client is a line in git, per principle 1 of [ADR-0000](../adr/0000-foundations.md).

1. Add the client to `apiClients` in `infra/gitops/platform/<env>/values.yaml`, such as `{ name: acme, scope: api, org: org_01... }`. `org` is the org that the client acts for. Name the party in a comment.
2. Merge it. Argo CD applies it, and hydra-maester creates the client in Hydra.
3. Run `just hydra-client acme` against the environment. It prints the client id and the secret.
4. Hand the secret over through a secure channel, never by email or chat.

To offboard the party, delete its line and merge. hydra-maester deletes the client.

## 3. The calls of the client

The client trades its id and secret for a token. Then it calls the API with the token and its contract date:

```sh
curl -s -u "$CLIENT_ID:$CLIENT_SECRET" -d grant_type=client_credentials -d scope=api -d audience=api \
  https://<host>/oauth2/token
curl -s -H "Authorization: Bearer $TOKEN" -H "Api-Version: 2026-12-24" https://<host>/api/products
```

- A call without `Api-Version`, or with an unknown date, is a 400 of type `urn:problem-type:api:invalid_api_version`.
- A successful response echoes `Api-Version` and sends `Vary: Api-Version`.
- An error is RFC 9457 problem details, as `application/problem+json`.

The token carries the org of the client, from the token hook of `authz`. The edge injects it as `X-Org-Id`, and a service decides what the client may do, as for any other caller. The e2e test `test/e2e/platform/external-client.spec.ts` makes these calls on the local full tier.

## 4. Limit each client

Do this step when you bill for access. The edge limits the token endpoint and the auth routes for each source address. A quota for each client is deferred until access is billed, per [ADR-0305](../adr/0305-edge-auth-and-traffic-policy.md). Until then, every client shares the limits of the routes it calls.
