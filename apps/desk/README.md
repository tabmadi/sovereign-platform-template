# desk: planning and time over the forge

Desk is an opt-in app for planning and time, per [ADR-0402](../../docs/adr/0402-desk.md). It shows the issues of one Forgejo organization as my work, triage, a table, a board, sprints, a roadmap, and time. Every task, label, milestone, and time entry stays in the forge. Desk has no database. [requirements.md](requirements.md) holds what desk must do.

| Path | Holds |
| --- | --- |
| `src/lib/forge.ts` | the forge client, which checks each call against `src/lib/allowlist.ts` |
| `src/lib/` | the fields, views, board, sprints, roadmap, and time, as functions with tests |
| `src/proxy.ts` | the sign-in check and the renewal of the token before each page |
| `src/app/` | the pages, the sign-in routes, and the Server Actions in `actions.ts` |
| `src/lib/fixtures.ts` | the design data that `just desk-run` serves |
| `values.example.yaml` | the values file that turns desk on in one environment |

## Settings

| Variable | Value |
| --- | --- |
| `FORGE_URL` | the forge origin, such as `https://forge.example.com` |
| `FORGE_ORG` | the organization to show. The default is `platform` |
| `DESK_ORIGIN` | the origin of desk itself, such as `https://desk.dev.example.com` |
| `DESK_OAUTH_CLIENT_ID` | the client ID of the OAuth2 app of desk in Forgejo |
| `DESK_OAUTH_CLIENT_SECRET` | the client secret of that app |
| `DESK_SESSION_KEY` | 32 random bytes in base64. It seals the session cookie. `openssl rand -base64 32` makes one |
| `DESK_WORK_REPO` | the repository of new tasks. The default is `work`, per ADR-0115 |
| `DESK_STATUS_ORDER` | the order of the board columns, by the part after `status/`. The default is `triage,todo,doing,review,blocked`. Other status labels follow by name |

## Turn desk on in an environment

1. In Forgejo, open `Site administration`, then `Integrations`, then `Applications`. Create an app named `desk` as a confidential client.
2. Set its redirect URI to `<DESK_ORIGIN>/auth/callback`.
3. Put `DESK_OAUTH_CLIENT_ID`, `DESK_OAUTH_CLIENT_SECRET`, and `DESK_SESSION_KEY` in `infra/gitops/platform/<env>/secrets/desk.enc.yaml`, as a Secret named `desk`, per ADR-0202.
4. Copy `values.example.yaml` to `infra/gitops/services/<env>/values/desk.yaml`. Set the host, the forge, and the image of that environment.
5. Set `desk.enabled` to `true` in `infra/gitops/platform/<env>/values.yaml`. Then the network policy lets desk reach the forge. If the local overlay runs no desk, list `desk` in `infra/gitops/parity-allowlist.txt`, per ADR-0205.
6. Create the scoped labels of ADR-0115 on the organization: `status/`, `team/`, `kind/`, `priority/`, and `client/`. Turn on time tracking in each repository that logs time.

Removing the values file and the flag turns desk off. No data moves.

Desk renews a token in the last minute of its life. Two requests in that minute can renew with the same refresh token. So the forge keeps `INVALIDATE_REFRESH_TOKENS` at `false`, the Forgejo default.

## Standard tasks

```sh
just desk-run     # next dev on :3002 with the design data, with no forge and no sign-in
just desk-lint    # the type check
just desk-build   # the production build
just test-ts      # the unit tests, one for each requirement
```

`just desk-run` sets `DESK_FIXTURES=1`. A production server ignores it.
