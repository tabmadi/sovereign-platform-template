#!/usr/bin/env bash
# Every metric that a dashboard or an alert reads from a scraped exporter passes the keep-list of its job, per ADR-0500.
# A query reads a job by its `service_name` label, or, for the Prometheus job, by the `prometheus_` prefix of a name.
set -euo pipefail
source "$(tabkit-ops lib)/bootstrap.sh"

config="$(helm template lint infra/helm/platform/observability --show-only templates/otel-cluster.yaml |
  yq 'select(.kind == "ConfigMap") | .data["config.yaml"]')"
jobs="$(yq '.receivers["prometheus/exporters"].config.scrape_configs[] |
  select(.metric_relabel_configs) | [.job_name, (.metric_relabel_configs[] | select(.action == "keep") | .regex)] | @tsv' <<<"$config")"
[ -n "$jobs" ] || fail "lint-scrape-keep: no scrape job of otel-cluster has a keep-list"

queries="$(
  jq -r '.. | .expr? // empty' infra/observability/dashboards/*.json
  for f in infra/observability/alerts/*.yaml; do yq '.. | select(has("expr")) | .expr' "$f"; done
)"

failed=0
while IFS=$'\t' read -r job regex; do
  names="$(
    {
      grep -oE "[a-zA-Z_:][a-zA-Z0-9_:]*\{[^}]*service_name=\"$job\"" <<<"$queries" | sed 's/{.*//' || true
      grep -oE "\b${job}_[a-zA-Z0-9_:]*" <<<"$queries" || true
    } | sort -u
  )"
  [ -n "$names" ] || fail "lint-scrape-keep: no dashboard or alert reads the job $job, so its keep-list keeps nothing in use"
  while read -r name; do
    # The OTLP push adds `_total` to a counter, so the scraped name can lack it. Relabel regexes match the whole name.
    if ! grep -qxE "$regex" <<<"$name" && ! grep -qxE "$regex" <<<"${name%_total}"; then
      warn "lint-scrape-keep: the job $job drops $name, which a dashboard or an alert reads"
      failed=1
    fi
  done <<<"$names"
done <<<"$jobs"
[ "$failed" = 0 ] || fail "lint-scrape-keep: add each name to the keep-list in infra/helm/platform/observability/templates/otel-cluster.yaml"
ok "every metric that a dashboard or an alert reads passes the keep-list of its job"
