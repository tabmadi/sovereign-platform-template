#!/usr/bin/env bash
# Fit the workflows to the forge that runs them, per ADR-0117 and ADR-0116. It runs at generation and at every update.
set -euo pipefail
source "$(tabkit-ops lib)/bootstrap.sh"

forge="${1:-}"
case "$forge" in
github | forgejo) ;;
*) fail "usage: forge-mode.sh github|forgejo" ;;
esac

# The design-preview generator reads pull requests from the forge that holds them, per ADR-0701.
# The rename has already run, so the module path and the repoURL name this project.
appset=infra/gitops/dev-bootstrap/appset-design-previews.yaml
if [ -f "$appset" ]; then
  if [ "$forge" = github ]; then
    module="$(awk '/^module /{print $2; exit}' go.mod)"
    if [[ "$module" =~ ^github\.com/([^/]+)/([^/]+)$ ]]; then
      owner="${BASH_REMATCH[1]}" repo="${BASH_REMATCH[2]}"
    else
      warn "the module path ${module} names no GitHub repository. Set the owner and repo in ${appset} by hand"
    fi
  else
    url="$(sed -n -E 's|^[[:space:]]+- repoURL: (.*)$|\1|p' "$appset" | head -n 1)"
    [[ "$url" =~ ^(https://[^/]+/)([^/]+)/([^/]+)\.git$ ]] || fail "${appset} has no forge repoURL: '${url}'"
    api="${BASH_REMATCH[1]}" owner="${BASH_REMATCH[2]}" repo="${BASH_REMATCH[3]}"
    sed -i -E 's|^([[:space:]]+)github:[[:space:]]*$|\1gitea:|' "$appset"
    grep -qE '^[[:space:]]+api:' "$appset" ||
      sed -i -E "s|^([[:space:]]+)(repo: .*)$|\1\2\n\1api: ${api}|" "$appset"
  fi
  if [ -n "${owner:-}" ]; then
    sed -i -E "s|^([[:space:]]+owner:).*|\1 ${owner}|; s|^([[:space:]]+repo:).*|\1 ${repo}|" "$appset"
    detail "the design-preview generator reads ${owner}/${repo}"
  fi
fi

# The design-preview gate signs reviewers in with the same forge, per ADR-0304.
values=infra/gitops/platform/dev/values.yaml
if [ -n "${owner:-}" ] && grep -q '^oauth2Proxy:' "$values"; then
  if [ "$forge" = github ]; then
    yq -i '.oauth2Proxy.provider = "github" | .oauth2Proxy.forgeUrl = ""' "$values"
  else
    yq -i ".oauth2Proxy.provider = \"oidc\" | .oauth2Proxy.forgeUrl = \"${api%/}\"" "$values"
  fi
  yq -i ".oauth2Proxy.org = \"${owner}\"" "$values"
  detail "the design-preview gate passes members of ${owner}"
fi

if [ "$forge" = github ]; then
  ok "workflows kept for github"
  exit 0
fi

# Forgejo reads .forgejo/workflows first. A local reusable workflow is named by its folder, so the references move with it.
# The composite action stays in .github/actions, because a local action is found by any path.
if [ -d .github/workflows ] && [ ! -d .forgejo/workflows ]; then
  mkdir -p .forgejo
  mv .github/workflows .forgejo/workflows
  sed -i 's|\./\.github/workflows/|./.forgejo/workflows/|g' .forgejo/workflows/*.yml
fi

# Forgejo reads this template only from its own folder, never from .github, per ADR-0116.
squash=.forgejo/default_merge_message/SQUASH_TEMPLATE.md
if [ ! -f "$squash" ]; then
  mkdir -p "$(dirname "$squash")"
  cat >"$squash" <<'EOF'
${PullRequestTitle} (${PullRequestReference})
EOF
fi

# Forgejo rejects the artifact protocol of upload-artifact v4 and later, so a forge project uploads with v3.
# A workflow pins the action by commit SHA, so the SHA and its version comment change together.
sed -i -E 's#actions/upload-artifact@[0-9a-f]{40}( \# v[0-9.]+)?#actions/upload-artifact@c6a366c94c3e0affe28c06c8df20a878f24da3cf \# v3.2.2#' \
  .forgejo/workflows/*.yml

# Forgejo ignores `permissions` and warns on every run. Its token scope is fixed, per ADR-0116.
# A block is the key line and every deeper line after it. A blank line that the removal doubles goes too.
for f in .forgejo/workflows/*.yml; do
  awk '
    function indent(s) { match(s, /[^ ]/); return RSTART }
    {
      blank = ($0 ~ /^[[:space:]]*$/)
      if (skip && !blank && indent($0) > depth) next
      skip = 0
      if ($0 ~ /^[[:space:]]*permissions:/) {
        depth = indent($0)
        skip = ($0 ~ /permissions:[[:space:]]*$/)
        dropped = 1
        next
      }
      if (blank && dropped && lastblank) next
      dropped = 0
      lastblank = blank
      print
    }
  ' "$f" >"$f.tmp"
  mv "$f.tmp" "$f"
done
ok "workflows fitted to forgejo: moved to .forgejo/workflows, artifacts on v3, no permissions blocks, squash template written"
