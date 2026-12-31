#!/usr/bin/env bash
# An in-cluster caller of the environment host resolves it to `edge-internal`, per ADR-0304. One source holds each
# part: the ClusterIP in `infra/gateway/edge-internal.yaml`, and the host `<env>.<apex>` from `infra/project.yaml`.
set -euo pipefail
source "$(tabkit-ops lib)/bootstrap.sh"

# A missing input is its own error, so it never reads as a mismatch.
for input in infra/gateway/edge-internal.yaml infra/project.yaml infra/helm/platform/kyverno/values.yaml \
  infra/auth/kratos/values.yaml infra/gitops/platform/{dev,staging,prod}/values.yaml; do
  [ -f "$input" ] || fail "lint-edge-alias: $input is not found"
done
# Each value is read in full before a match. `yq | grep -q` under pipefail fails when grep stops yq early.
ip="$(yq '.spec.clusterIP' infra/gateway/edge-internal.yaml)"
apex="$(yq '.apex' infra/project.yaml)"
failed=0
problem() {
  warn "lint-edge-alias: $*"
  failed=1
}

[ "$(yq '.policies.edgeInternalIP' infra/helm/platform/kyverno/values.yaml)" = "$ip" ] ||
  problem "policies.edgeInternalIP in the kyverno chart is not the ClusterIP $ip of edge-internal"
[ "$(yq '.kratos.deployment.podMetadata.labels["edge.platform/alias"]' infra/auth/kratos/values.yaml)" = "true" ] ||
  problem "the Kratos pods lack the label edge.platform/alias, so the edge-alias policy skips them"

for env in dev staging prod; do
  host="$env.$apex"
  platform="infra/gitops/platform/$env/values.yaml"
  [ "$(yq '.envHost' "$platform")" = "$host" ] || problem "$platform: envHost is not $host"
  # Kratos calls the host for its leaked-password check. The edge-alias policy gives its pods the alias.
  strings="$(yq '.. | select(tag == "!!str")' "$platform")"
  grep -q "^$host/common-passwords" <<<"$strings" ||
    problem "$platform: Kratos does not check passwords against $host/common-passwords"
  # A service that calls the host from its server sets the alias in its own values.
  for values in infra/gitops/services/"$env"/values/*.yaml; do
    targets="$(yq '.env // {} | .[]' "$values")"
    grep -q "^https://$host" <<<"$targets" || continue
    aliases="$(yq ".hostAliases // [] | .[] | select(.ip == \"$ip\") | .hostnames[]" "$values")"
    grep -qx "$host" <<<"$aliases" ||
      problem "$values: the server calls https://$host, and its hostAliases do not map $host to $ip"
  done
done
[ "$failed" = 0 ] || fail "lint-edge-alias: map the environment host to edge-internal, per ADR-0304"
ok "every in-cluster caller of the environment host resolves it to edge-internal"
