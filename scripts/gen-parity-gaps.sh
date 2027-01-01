#!/usr/bin/env bash
# The permitted-gap table of ADR-0205, from infra/gitops/parity-gaps.yaml. With `--check`, it writes nothing.
# It then fails on a row that names no existing check, and on a table that differs from the rows.
set -euo pipefail
source "$(tabkit-ops lib)/bootstrap.sh"

data=infra/gitops/parity-gaps.yaml
adr=docs/adr/0205-environment-parity.md
begin='<!-- parity-gaps:begin -->'
end='<!-- parity-gaps:end -->'
for input in "$data" "$adr"; do
  [ -f "$input" ] || fail "gen-parity-gaps: $input is not found"
done
grep -qx "$begin" "$adr" && grep -qx "$end" "$adr" || fail "gen-parity-gaps: $adr has no $begin and $end markers"

table="$(
  echo '| Concern | Permitted gap | No gap | Covered by |'
  echo '| --- | --- | --- | --- |'
  yq -r '.gaps[] | "| " + .concern + " | " + .gap + " | " + ."no-gap" + " | " + ."covered-by" + " |"' "$data"
)"
written="$(
  awk -v begin="$begin" -v end="$end" -v table="$table" '
    $0 == begin { print; print ""; print table; print ""; skip = 1; next }
    $0 == end { skip = 0 }
    !skip { print }
  ' "$adr"
)"

if [ "${1:-}" != --check ]; then
  printf '%s\n' "$written" >"$adr"
  ok "wrote the permitted-gap table of $adr"
  exit 0
fi

failed=0
problem() {
  warn "gen-parity-gaps: $*"
  failed=1
}
recipes="$(just --summary | tr ' ' '\n')"
while IFS=$'\t' read -r concern check; do
  [ -n "$check" ] || {
    problem "the gap $concern names no check. A gap with no check is a defect"
    continue
  }
  case "$check" in
  just:*) grep -qx "${check#just:}" <<<"$recipes" || problem "$concern: no recipe is named ${check#just:}" ;;
  check:*) grep -qE "^ *${check#check:} =" flake.nix || problem "$concern: flake.nix has no check ${check#check:}" ;;
  doc:*) [ -f "${check#doc:}" ] || problem "$concern: ${check#doc:} is not found" ;;
  *) problem "$concern: $check is not just:, check:, or doc:" ;;
  esac
done < <(yq -r '.gaps[] | .concern as $c | ((.checks // [""]) | if length == 0 then [""] else . end)[] | $c + "\t" + .' "$data")
[ "$written" = "$(cat "$adr")" ] || problem "the table in $adr differs from $data. Run just gen-parity-gaps"
[ "$failed" = 0 ] || fail "gen-parity-gaps: fix $data, per ADR-0205"
ok "every permitted gap names a check that exists, and the table matches its rows"
