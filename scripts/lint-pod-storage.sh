#!/usr/bin/env bash
# Bounded emptyDirs, a read-only root, the frontend cache, and only the CA of a TLS Secret in each pod, per ADR-0601.
# Each check pushes down a defect that only a deployed cluster found.
set -euo pipefail
source "$(tabkit-ops lib)/bootstrap.sh"

failed=0
problem() {
  warn "lint-pod-storage: $*"
  failed=1
}

# A vendored chart is a tarball under charts/, so the glob reads only first-party templates.
while IFS=: read -r file line _; do
  next="$(sed -n "$((line + 1))p" "$file")"
  grep -q 'sizeLimit' <<<"$(sed -n "${line}p" "$file")$next" ||
    problem "$file:$line: an emptyDir without a sizeLimit can fill the ephemeral storage of the node"
done < <(grep -rnE '^[[:space:]]*(- \{.*)?emptyDir:' infra/helm/service/templates infra/helm/platform/*/templates || true)

rendered=0
for env in local dev staging prod; do
  shared="infra/gitops/services/$env/shared.yaml"
  for values in infra/gitops/services/"$env"/values/*.yaml; do
    [ -f "$values" ] || continue
    service="$(basename "$values" .yaml)"
    args=(template "$service" infra/helm/service -f "$values")
    [ -f "$shared" ] && args=(template "$service" infra/helm/service -f "$shared" -f "$values")
    manifest="$(helm "${args[@]}")" || {
      problem "$values: the service chart does not render"
      continue
    }
    rendered=$((rendered + 1))
    pods="$(yq -o=json 'select(.kind == "Deployment" or .kind == "StatefulSet") | .spec.template.spec' <<<"$manifest" | jq -s '.')"
    # A volume of the pod, as `name kind sizeLimit secretName keys`.
    volumes="$(jq -r '.[] | .volumes[]? |
      [.name, (if .emptyDir then "emptyDir" elif .secret then "secret" else "other" end),
       (.emptyDir.sizeLimit // "-"), (.secret.secretName // "-"),
       ((.secret.items // [{"key": "*"}]) | map(.key) | join(","))] | @tsv' <<<"$pods")"
    while IFS=$'\t' read -r name kind limit secret keys; do
      [ -n "$name" ] || continue
      if [ "$kind" = emptyDir ] && [ "$limit" = - ]; then
        problem "$values: the volume $name is an emptyDir without a sizeLimit"
      fi
      if [ "$kind" = secret ] && { [ "$secret" = wildcard-tls ] || [[ "$secret" == *-ca-tls ]]; } && [ "$keys" != ca.crt ]; then
        problem "$values: the volume $name mounts $keys of $secret. A pod mounts only ca.crt, never a private key"
      fi
    done <<<"$volumes"
    readonly_root="$(jq -r '[.[] | .containers[] | .securityContext.readOnlyRootFilesystem // false] | all' <<<"$pods")"
    [ "$readonly_root" = true ] || problem "$values: a container has a writable root filesystem"
    if [ "$service" = frontend ]; then
      jq -e '[.[] | .containers[] | .volumeMounts[]? | .mountPath | select(endswith("/.next/cache"))] | length > 0' <<<"$pods" >/dev/null ||
        problem "$values: the frontend has no writable .next/cache, and Next.js writes its cache there"
    fi
    # Each NODE_EXTRA_CA_CERTS names a file under a mount of the same container.
    while IFS=$'\t' read -r ca mounts; do
      [ -n "$ca" ] || continue
      dir="$(dirname "$ca")"
      grep -qx "$dir" <<<"${mounts//,/$'\n'}" ||
        problem "$values: NODE_EXTRA_CA_CERTS is $ca, and no volume of the container is mounted at $dir"
    done < <(jq -r '.[] | .containers[] | [(.env[]? | select(.name == "NODE_EXTRA_CA_CERTS") | .value),
      ([.volumeMounts[]?.mountPath] | join(","))] | select(length == 2) | @tsv' <<<"$pods")
  done
done
[ "$rendered" -gt 0 ] || fail "lint-pod-storage: no service values file rendered"
[ "$failed" = 0 ] || fail "lint-pod-storage: fix the volumes above, per ADR-0601"
ok "$rendered service renders have bounded writable paths, a read-only root, and only the CA of a TLS Secret"
