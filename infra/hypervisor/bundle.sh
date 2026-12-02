#!/usr/bin/env bash
# Write the bundle of a closed site, per ADR-0208: each machine, the installer, the dev shells, the locked package
# caches, the repository, and every image. Run it on a machine with access.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
# shellcheck source=infra/hypervisor/site-images.sh
source infra/hypervisor/site-images.sh

[ "$#" -eq 2 ] || {
  echo "usage: just site-bundle <file.tar.zst> <nix-signing-key>" >&2
  exit 2
}
[ -z "$(git status --porcelain)" ] || {
  echo "FAIL: the working tree has changes, and the bundle holds only commits" >&2
  exit 1
}
# The bundle is larger than the memory of most machines, and /tmp is often in memory.
: "${TMPDIR:?Set TMPDIR to a directory on disk}"
[ "$(stat -f -c %T "$TMPDIR")" != tmpfs ] || {
  echo "FAIL: TMPDIR is in memory. Set it to a directory on disk" >&2
  exit 1
}

list="$(mktemp)"
trap 'rm -f "$list"' EXIT
site_images >"$list"

targets=(
  .#nixosConfigurations.hypervisor.config.system.build.diskoScript
  .#packages.x86_64-linux.hypervisor-installer
)
while read -r target; do targets+=("$target"); done < <(
  nix eval --json .#nixosConfigurations --apply builtins.attrNames |
    jq -r '.[] | ".#nixosConfigurations.\(.).config.system.build.toplevel"'
  nix eval --json .#devShells.x86_64-linux --apply builtins.attrNames | jq -r '.[] | ".#devShells.x86_64-linux.\(.)"'
  nix eval --json .#packages.x86_64-linux --apply builtins.attrNames |
    jq -r '.[] | select(. == "go-modules" or . == "bun-cache" or . == "helm-charts") | ".#packages.x86_64-linux.\(.)"'
)

tabkit-ops bundle export "$1" --key "$2" --images "$list" "${targets[@]}"
