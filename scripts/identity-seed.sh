#!/usr/bin/env bash
# Seed the committed deterministic test identities into Kratos, per ADR-0601 and ADR-0600.
set -euo pipefail
source "$(tabkit-ops lib)/bootstrap.sh"

CLUSTER="${CLUSTER:-platform}"
source "$LIB/cluster.sh"
NS="platform"
k() { kubectl --context "$(cluster_ctx)" -n "$NS" "$@"; }

admin="http://localhost:4434"
identities="$(bun --silent -e \
  'console.log(JSON.stringify((await import("./test/e2e/fixtures/identities.ts")).IDENTITIES))')"

last_index() { echo "$(($(jq length <<<"$identities") - 1))"; }
identity_at() { jq -c ".[$1]" <<<"$identities"; }

identity_id_for() {
  curl -fsS "${admin}/admin/identities?credentials_identifier=$(jq -rn --arg e "$1" '$e|@uri')" |
    jq -r --arg e "$1" 'map(select(.traits.email == $e)) | .[0].id // empty'
}

# Kratos hashes the password on import and skips the sign-up policy, so committed credentials are acceptable, per ADR-0304.
create_identity() {
  local body
  body="$(jq -n --argjson i "$1" '{
    schema_id: "user_v1",
    traits: { email: $i.email },
    metadata_public: { operator: $i.operator },
    credentials: { password: { config: { password: $i.password } } },
    verifiable_addresses: [{ value: $i.email, via: "email", verified: true, status: "completed" }]
  }')"
  curl -fsS -H 'Content-Type: application/json' -X POST "${admin}/admin/identities" -d "$body" | jq -r .id
}

seed_identities() {
  local i id email existing created
  for i in $(seq 0 "$(last_index)"); do
    id="$(identity_at "$i")"
    email="$(jq -r .email <<<"$id")"
    existing="$(identity_id_for "$email")"
    if [ -n "$existing" ]; then
      detail "${email} already exists as ${existing}"
      continue
    fi
    created="$(create_identity "$id")"
    detail "created ${email} as ${created}"
  done
}

# The import path runs no self-service flow, so the `after` web_hook never fires. The identity would have no org or X-Org-Id, per ADR-0304.
# The workflow id comes from the identity, so a second run is a no-op.
run_post_registration() {
  local i id email identity_id
  step "running the post-registration process for each identity"
  k port-forward svc/orgs-server 18093:80 >/dev/null 2>&1 &
  orgs_pf=$!
  trap 'reap "$pf" "${orgs_pf:-}"' EXIT
  sleep 3

  for i in $(seq 0 "$(last_index)"); do
    id="$(identity_at "$i")"
    email="$(jq -r .email <<<"$id")"
    identity_id="$(identity_id_for "$email")"
    [ -n "$identity_id" ] || continue
    # orgs waits 25s for the provisioning workflow. A slow tier can pass that, and the workflow ID makes a retry join
    # the same run.
    curl -fsS --retry 3 --retry-all-errors --retry-delay 5 -H 'Content-Type: application/json' \
      -X POST "http://localhost:18093/identity-created" \
      -d "$(jq -n --arg id "$identity_id" --arg e "$email" '{identity_id: $id, email: $e}')" >/dev/null
    detail "post-registration process enqueued for ${email}"
  done
}

# OpenFGA rejects a duplicate tuple with a 400. `-sS` without `-f` keeps the body, which separates it from a real failure.
# A slow tier can pass the OpenFGA request deadline. A retried write that landed answers `already exist`.
grant_operator() {
  local sid=$1 identity_id=$2 email=$3 resp code body attempt
  for attempt in 1 2 3; do
    resp="$(curl -sS -w '\n%{http_code}' -H "Authorization: Bearer ${sk}" \
      -H 'Content-Type: application/json' \
      -X POST "http://localhost:18080/stores/${sid}/write" \
      -d "$(jq -n --arg u "user:${identity_id}" \
        '{writes:{tuple_keys:[{user:$u,relation:"member",object:"group:operator"}]}}')")"
    code="${resp##*$'\n'}"
    body="${resp%$'\n'*}"
    [ "$code" -ge 500 ] && [ "$attempt" -lt 3 ] || break
    sleep 5
  done
  if [ "$code" = "200" ]; then
    detail "group:operator granted to ${email}"
  elif grep -q "already exist" <<<"$body"; then
    detail "group:operator already granted to ${email}"
  else
    echo "$body" >&2
    fail "OpenFGA write failed for ${email}, HTTP ${code}"
  fi
}

# group:operator membership feeds the optional fine gate and the admin console, per ADR-0304 and ADR-0401.
# The coarse gate is the metadata_public.operator flag set above.
grant_operator_membership() {
  local sid i id email identity_id
  step "granting group:operator membership in OpenFGA"
  k port-forward svc/openfga 18080:8080 >/dev/null 2>&1 &
  fga_pf=$!
  trap 'reap "$pf" "${orgs_pf:-}" "$fga_pf"' EXIT
  sk="$(k get secret openfga-creds -o jsonpath='{.data.preshared_key}' | base64 -d)"
  sleep 3
  sid="$(curl -fsS -H "Authorization: Bearer ${sk}" "http://localhost:18080/stores" |
    jq -r '.stores[] | select(.name=="platform") | .id' | head -n1)"
  if [ -z "$sid" ]; then
    detail "no OpenFGA store 'platform'. Skipping the operator grant"
    return 0
  fi
  for i in $(seq 0 "$(last_index)"); do
    id="$(identity_at "$i")"
    [ "$(jq -r '.operator // false' <<<"$id")" = "true" ] || continue
    email="$(jq -r .email <<<"$id")"
    identity_id="$(identity_id_for "$email")"
    [ -n "$identity_id" ] || continue
    grant_operator "$sid" "$identity_id" "$email"
  done
}

step "seeding the committed test identities into Kratos"
k port-forward svc/ory-kratos-admin 4434:80 >/dev/null 2>&1 &
pf=$!
trap 'reap "$pf"' EXIT
sleep 3

seed_identities

# Only where orgs runs. A seed that required it would fail the whole tier on a service it never claimed to run.
if k get svc orgs-server >/dev/null 2>&1; then
  run_post_registration
else
  detail "orgs is not running in this tier. Seeded identities have no org yet"
fi

# Only with the real platform OpenFGA: the inner-loop stand-in has no store to grant against.
if k get secret openfga-creds >/dev/null 2>&1; then
  grant_operator_membership
else
  detail "no openfga-creds secret. Skipping the operator grant"
fi
