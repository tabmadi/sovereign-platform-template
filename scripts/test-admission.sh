#!/usr/bin/env bash
# The image policy of ADR-0113 against images that `tabkit-ops ci-sign` signed, with no network. A local registry
# holds the images, the policy is the chart's own template, and the Kyverno CLI is the release that the cluster runs.
# Trivy is a stub here: the scan is not under test, and its database needs the network.
set -euo pipefail
source "$(tabkit-ops lib)/bootstrap.sh"

work="$(mktemp -d)"
registry_pid=""
trap 'reap "$registry_pid"; rm -rf "$work"' EXIT
export HOME="$work/home" DOCKER_CONFIG="$work/docker"
mkdir -p "$HOME" "$DOCKER_CONFIG" "$work/stub" "$work/data"

# A port that nothing listens on, so a leftover registry or a second run on the same host does not answer for this one.
listening() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
port=""
for _ in $(seq 20); do
  candidate=$((20000 + RANDOM % 40000))
  if ! listening "$candidate"; then
    port=$candidate
    break
  fi
done
[ -n "$port" ] || fail "no free port for the local registry"
host=127.0.0.1:$port
cat >"$work/registry.yml" <<EOF
version: 0.1
storage: { filesystem: { rootdirectory: $work/data } }
http: { addr: $host }
EOF
registry serve "$work/registry.yml" >"$work/registry.log" 2>&1 &
registry_pid=$!
# A loaded runner takes far longer than a laptop for the first start, so the wait is a minute.
ready=""
for _ in $(seq 300); do
  if crane catalog "$host" >/dev/null 2>"$work/crane.log"; then
    ready=1
    break
  fi
  kill -0 "$registry_pid" 2>/dev/null || break
  sleep 0.2
done
if [ -z "$ready" ]; then
  if kill -0 "$registry_pid" 2>/dev/null; then state="is still running"; else state="has exited"; fi
  if listening "$port"; then socket="is listening"; else socket="is not listening"; fi
  fail "the local registry at $host did not answer. The process $state, and the port $socket.
registry log: $(cat "$work/registry.log")
last crane error: $(cat "$work/crane.log")"
fi

# The sandbox of a Nix check has no /usr/bin/env, so the stub names its shell by path.
printf '#!%s\n' "$(command -v bash)" >"$work/stub/trivy"
cat >>"$work/stub/trivy" <<'EOF'
out=""
while [ $# -gt 0 ]; do case "$1" in --output) out=$2; shift 2 ;; *) shift ;; esac; done
[ -z "$out" ] && exit 0
printf '%s' '{"spdxVersion":"SPDX-2.3","dataLicense":"CC0-1.0","SPDXID":"SPDXRef-DOCUMENT","name":"test","documentNamespace":"https://example.invalid/test","creationInfo":{"created":"2026-01-01T00:00:00Z","creators":["Tool: test"]},"packages":[]}' >"$out"
EOF
chmod +x "$work/stub/trivy"
export PATH="$work/stub:$PATH"

# A new image for each case, so no case sees the signatures of another.
image() {
  printf '%s\n' "$1" >"$work/$1"
  tar -C "$work" -cf "$work/$1.tar" "$1"
  crane append -f "$work/$1.tar" -t "$host/first/$1:1" >/dev/null 2>&1
  printf '%s/first/%s@%s' "$host" "$1" "$(crane digest "$host/first/$1:1")"
}

step "making the platform key pair and another one"
for name in platform other; do
  mkdir -p "$work/$name"
  (cd "$work/$name" && COSIGN_PASSWORD=pw cosign generate-key-pair >/dev/null 2>&1)
done
export COSIGN_KEY_FILE="$work/platform/cosign.key" COSIGN_PASSWORD=pw

helm template test infra/helm/platform/kyverno --set-string "policies.imagePrefix=$host/first/*" \
  --set-file "policies.publicKey=$work/platform/cosign.pub" --show-only templates/verify-images.yaml >"$work/policy.yaml"
cat >"$work/values.yaml" <<'EOF'
apiVersion: cli.kyverno.io/v1alpha1
kind: Values
namespaces:
  - apiVersion: v1
    kind: Namespace
    metadata: { name: default }
EOF

# The verdict of the policy for a pod that runs the image, as PASS or FAIL. The CLI exits non-zero on a FAIL.
verdict() {
  cat >"$work/pod.yaml" <<EOF
apiVersion: v1
kind: Pod
metadata: { name: app, namespace: default }
spec:
  containers: [{ name: app, image: "$1" }]
EOF
  { kyverno apply "$work/policy.yaml" --resource "$work/pod.yaml" --values-file "$work/values.yaml" --registry \
    --output-format table --explain 2>&1 || true; } | tee "$work/verdict.log" | awk '$1 == "VERDICT" { print $2 }'
}

expect() {
  local want=$1 what=$2 image=$3 got
  got="$(verdict "$image")"
  if [ "$got" != "$want" ]; then
    cat "$work/verdict.log" >&2
    fail "$what: the policy says ${got:-nothing}, and the test expects $want"
  fi
  ok "$what: $want"
}

step "signing an image the way CI does"
signed="$(image signed)"
tabkit-ops ci-sign "$signed" >"$work/sign.log" 2>&1 || fail "ci-sign failed: $(cat "$work/sign.log")"
expect PASS "an image that ci-sign signed and attested" "$signed"

expect FAIL "an unsigned image" "$(image unsigned)"

bare="$(image bare)"
cosign signing-config create --out "$work/signing-config.json" >/dev/null
cosign sign --yes --signing-config "$work/signing-config.json" --key "$COSIGN_KEY_FILE" "$bare" >/dev/null 2>&1
expect FAIL "an image signed with no SBOM and no provenance" "$bare"

stranger="$(image stranger)"
COSIGN_KEY_FILE="$work/other/cosign.key" tabkit-ops ci-sign "$stranger" >"$work/sign.log" 2>&1 ||
  fail "ci-sign with the other key failed: $(cat "$work/sign.log")"
expect FAIL "an image signed and attested with another key" "$stranger"

# The scheduled inventory verifies the SBOM of every pinned image with the same cosign, per ADR-0113.
inventory() {
  local repo="$work/inventory" name image
  rm -rf "$repo"
  mkdir -p "$repo/infra/auth/cosign" "$repo/infra/gitops/services/dev/values"
  cp "$work/platform/cosign.pub" "$repo/infra/auth/cosign/cosign.pub"
  for image in "$@"; do
    name="${image##*/}"
    name="${name%%@*}"
    printf 'name: %s\nimage: { repository: "%s", digest: "%s" }\n' "$name" "${image%@*}" "${image#*@}" \
      >"$repo/infra/gitops/services/dev/values/$name.yaml"
  done
  (cd "$repo" && tabkit-ops supply-chain-inventory) >"$work/inventory.log" 2>&1
}
inventory "$signed" || fail "the inventory did not verify the SBOM that ci-sign attached: $(cat "$work/inventory.log")"
ok "the inventory verifies the SBOM of an image that ci-sign signed"
if inventory "$signed" "$stranger"; then
  fail "the inventory accepted an SBOM signed with another key: $(cat "$work/inventory.log")"
fi
grep -q "referrers: " "$work/inventory.log" ||
  fail "the inventory did not say what the registry holds beside the image: $(cat "$work/inventory.log")"
ok "the inventory rejects an SBOM signed with another key, and lists what the registry holds"

# Kratos calls the environment host, and its chart has no hostAliases value. The edge-alias policy must write the alias
# to edge-internal into the pod template of its Deployment, per ADR-0304. The Deployment is the one that the ory chart
# renders for dev. A second pass over the mutated Deployment must leave it as it is.
step "rendering the Kratos Deployment of dev"
helm template kyverno infra/helm/platform/kyverno -f infra/gitops/platform/dev/values.yaml \
  --show-only templates/edge-alias.yaml >"$work/edge-alias.yaml"
helm template ory infra/helm/platform/ory -f infra/gitops/platform/shared-values.yaml -f infra/auth/kratos/values.yaml \
  -f infra/auth/oathkeeper/values.yaml -f infra/gitops/platform/dev/values.yaml \
  --set-file 'kratos.kratos.identitySchemas.user\.v1\.json=infra/auth/kratos/identity-schemas/user.v1.json' \
  --set-file oathkeeper.oathkeeper.accessRules=infra/auth/oathkeeper/access-rules.json >"$work/ory.yaml"
yq 'select(.kind == "Deployment" and .metadata.name == "ory-kratos") | .metadata.namespace = "platform"' \
  "$work/ory.yaml" >"$work/kratos.yaml"
host="$(yq '.envHost' infra/gitops/platform/dev/values.yaml)"
edge="$(yq '.spec.clusterIP' infra/gateway/edge-internal.yaml)"
admit() { # <in> <out>
  kyverno apply "$work/edge-alias.yaml" --resource "$1" --output-file "$2" >"$work/alias.log" 2>&1 || true
  [ -s "$2" ] || cp "$1" "$2"
}
aliases_of() { yq '.spec.template.spec.hostAliases // [] | .[] | select(.ip == "'"$edge"'") | .hostnames[]' "$1"; }
admit "$work/kratos.yaml" "$work/kratos-admitted.yaml"
aliases="$(aliases_of "$work/kratos-admitted.yaml")"
grep -qx "$host" <<<"$aliases" ||
  fail "the Kratos Deployment of dev does not map $host to $edge: $(cat "$work/alias.log")"
admit "$work/kratos-admitted.yaml" "$work/kratos-again.yaml"
again="$(aliases_of "$work/kratos-again.yaml")"
[ "$(grep -cx "$host" <<<"$again")" = 1 ] ||
  fail "a second pass gives the Kratos Deployment the alias again: $(cat "$work/alias.log")"
ok "the Kratos Deployment of dev resolves $host to edge-internal, once"
