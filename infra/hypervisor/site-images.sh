# shellcheck shell=bash
# The images of a closed site, per ADR-0208. The lab, the bundle, and the Talos config read the same list, so the nodes
# have a mirror for each registry of the list. The caller runs at the root of the repository.

site_fact() { nix eval --raw --file infra/hypervisor/settings.nix "$1"; }

# The images that a node pulls before the cluster runs.
node_images() {
  local url
  url="$(site_fact talos.url)"
  talosctl image k8s-bundle
  printf 'factory.talos.dev/metal-installer/%s:%s\n' "$(cut -d/ -f5 <<<"$url")" "$(cut -d/ -f6 <<<"$url")"
}

# The base images of each Dockerfile, its frontend, and the builder. A name with no default for its ARG is skipped.
# A `COPY --from` that names no stage also pulls an image.
build_images() {
  local file
  printf 'moby/buildkit:buildx-stable-1\n'
  while read -r file; do
    awk '
      /^# syntax=/ { sub(/^# syntax=/, ""); print; next }
      $1 == "ARG" { split($2, a, "="); value[a[1]] = a[2]; next }
      toupper($1) == "FROM" {
        image = $2
        while (match(image, /\$\{[A-Z_]+\}/)) {
          name = substr(image, RSTART + 2, RLENGTH - 3)
          image = substr(image, 1, RSTART - 1) value[name] substr(image, RSTART + RLENGTH)
        }
        if (image != "" && image != "scratch" && !(image in stage)) print image
        if (toupper($3) == "AS") stage[$4] = 1
      }
      toupper($1) == "COPY" {
        for (i = 2; i <= NF; i++) if ($i ~ /^--from=/) {
          image = substr($i, 8)
          if (!(image in stage) && image !~ /^[0-9]+$/) print image
        }
      }
    ' "$file"
  done < <(git ls-files | grep -E '(^|/)Dockerfile$')
}

# Every image by its full name. skopeo refuses a name with both a tag and a digest, and the digest alone is the pin.
site_images() {
  {
    node_images
    grep -v '^#' infra/local/image-refs.txt | awk 'NF { print $NF }'
    # The node image of the local cluster, which the runner starts for e2e and perf.
    awk '$1 == "image:" { print $2 }' infra/local/kind.yaml
    build_images
  } | awk '
    {
      first = $0
      sub(/\/.*/, "", first)
      if ($0 !~ /\//) $0 = "docker.io/library/" $0
      else if (first !~ /[.:]/ && first != "localhost") $0 = "docker.io/" $0
      # containerd asks Docker Hub for an official image under library/, so the registry holds it there.
      if ($0 ~ /^docker\.io\/[^\/]+$/) sub(/^docker\.io\//, "docker.io/library/")
      if ($0 ~ /@/) {
        split($0, part, "@")
        sub(/:[^:\/]*$/, "", part[1])
        $0 = part[1] "@" part[2]
      }
      if (!seen[$0]++) print
    }'
}

# The Talos patch of the mirrors. skipFallback makes a missing image an error, and a node never asks an upstream.
write_mirror_patch() { # <registry> <file>
  local upstream upstreams
  upstreams="$(site_images | cut -d/ -f1 | sort -u)"
  [ -n "$upstreams" ] || return 1
  {
    printf 'machine:\n  registries:\n    mirrors:\n'
    for upstream in $upstreams; do
      printf '      %s:\n        endpoints: ["http://%s/v2/%s"]\n        overridePath: true\n        skipFallback: true\n' \
        "$upstream" "$1" "$upstream"
    done
  } >"$2"
}
