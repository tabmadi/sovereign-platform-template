#!/usr/bin/env bash
# The Go tests, with a statement coverage floor for the hand-written code, per ADR-0601.
set -euo pipefail
source "$(tabkit-ops lib)/bootstrap.sh"

# A floor only rises. Generated code is not measured: the ogen SDKs and the sqlc stores.
floor=39

profile="$(mktemp)"
trap 'rm -f "$profile"' EXIT
go test -coverprofile="$profile" ./...

percent="$(grep -vE '_gen\.go:|/libs/go/sdks/|/internal/store/(db|models|querier|[a-z_]+\.sql)\.go:' "$profile" |
  awk 'NR > 1 { total += $(NF - 1); if ($NF > 0) hit += $(NF - 1) } END { printf "%d", 100 * hit / total }')"
[ "$percent" -ge "$floor" ] || fail "go coverage: ${percent}% of the hand-written statements, below the floor of ${floor}%"
ok "go coverage: ${percent}% of the hand-written statements, the floor is ${floor}%"
