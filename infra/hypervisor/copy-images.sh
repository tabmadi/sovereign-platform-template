#!/usr/bin/env bash
# Copy each image of the site list that the registry of a closed host lacks, per ADR-0208. Run it where both the
# internet and the host answer, after a chart or base-image bump. A full `just site-bundle` carries every machine and
# cache, and a few new tags need none of that.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
# shellcheck source=infra/hypervisor/site-images.sh
source infra/hypervisor/site-images.sh

host="$(site_fact address)"
gateway="$(site_fact private.gateway)"
work="$(mktemp -d)"
sock="$work/ssh"
trap 'ssh -S "$sock" -O exit "root@$host" 2>/dev/null; rm -rf "$work"' EXIT
port=$((20000 + RANDOM % 20000))
registry="127.0.0.1:$port"

# The registry listens on the private network of the host, so a tunnel reaches it.
ssh -M -S "$sock" -f -N -o ExitOnForwardFailure=yes -L "$port:$gateway:5000" "root@$host"
ssh "root@$host" cat /var/lib/zot-auth/password |
  skopeo login --tls-verify=false --authfile "$work/auth.json" -u import --password-stdin "$registry" >/dev/null

site_images >"$work/images.txt"
tabkit-ops bundle sync "$work/images.txt" --registry "$registry" --plain-http --authfile "$work/auth.json"
