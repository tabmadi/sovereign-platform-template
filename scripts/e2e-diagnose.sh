#!/usr/bin/env bash
# Print the state of the request path after a failed e2e run, because a forge run keeps no cluster, per ADR-0601.
# It drops no line: no filter by status code or log level, and no cut of a long line. A `401` is evidence.
# `kubectl logs` gives stdout and stderr of a container together, so no stream is lost.
set -euo pipefail
source "$(tabkit-ops lib)/bootstrap.sh"
source "$LIB/cluster.sh"
require_cluster

# The lines of each workload. A request path of a failing test is minutes long, so the tail covers it.
LINES="${E2E_DIAGNOSE_LINES:-400}"

logs() {
  local ns=$1 kind=$2 name=$3
  step "logs of $kind/$name in $ns"
  # A workload scaled to zero has no pod, so it must not wait for one.
  k -n "$ns" logs "$kind/$name" --all-containers --prefix --timestamps --tail="$LINES" --pod-running-timeout=5s 2>&1 ||
    warn "$kind/$name has no logs"
  # A container that restarted hides its crash in the logs of the previous instance.
  if k -n "$ns" get pods -l "$(selector "$ns" "$kind" "$name")" \
    -o jsonpath='{range .items[*].status.containerStatuses[*]}{.restartCount}{"\n"}{end}' 2>/dev/null | grep -qv '^0$'; then
    step "logs of the previous instance of $kind/$name"
    k -n "$ns" logs "$kind/$name" --all-containers --prefix --timestamps --previous --tail="$LINES" 2>&1 || true
  fi
}

# The label selector of a workload, for its pods.
selector() {
  # shellcheck disable=SC2016 # a go-template, which kubectl expands
  k -n "$1" get "$2/$3" -o go-template='{{range $k, $v := .spec.selector.matchLabels}}{{$k}}={{$v}},{{end}}' 2>/dev/null |
    sed 's/,$//'
}

step "pods that are not ready"
k get pods -A -o wide 2>&1 | awk 'NR == 1 { print; next } { split($3, r, "/"); if ($4 != "Completed" && (r[1] != r[2] || $4 != "Running")) print }' || true

for ns in "$NS" kube-system kyverno cert-manager; do
  step "recent events in $ns"
  k -n "$ns" get events --sort-by=.lastTimestamp 2>&1 | tail -n 80 || warn "no events in $ns"
done

# The edge, where every request enters.
while read -r name; do
  [ -n "$name" ] && logs kube-system ds "$name"
done < <(k -n kube-system get ds -o name 2>/dev/null | sed 's|.*/||' | grep -E '^traefik' || true)

# Every workload of the platform namespace is on the request path of some test: the frontend server, Kratos,
# Oathkeeper, orgs, authz, and each API service. So each one prints, in the order that `kubectl` lists them.
for kind in deploy statefulset; do
  while read -r name; do
    [ -n "$name" ] && logs "$NS" "$kind" "$name"
  done < <(k -n "$NS" get "$kind" -o name 2>/dev/null | sed 's|.*/||')
done

# The admission controller, because a workload that did not start is often a policy that refused it.
while read -r name; do
  [ -n "$name" ] && logs kyverno deploy "$name"
done < <(k -n kyverno get deploy -o name 2>/dev/null | sed 's|.*/||' | grep -E 'admission' || true)
