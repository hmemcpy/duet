#!/usr/bin/env bash
set -euo pipefail

# Use the same numeric version in Chrome and npm (Chrome also accepts x.y).
if ! [[ ${VERSION:?Supply a version} =~ ^(0|[1-9][0-9]{0,4})\.(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4}))?$ ]]; then
  echo 'Expected a version like 1.2 or 1.2.3' >&2
  exit 1
fi
jq -e --arg v "$VERSION" '
  def parts: split(".") | map(tonumber) | . + [0] | .[:3];
  ($v | parts) as $next | ($next | max) <= 65535 and $next > (.version | parts)
' extension/manifest.json >/dev/null || { echo 'Version must increase and each part must be at most 65535' >&2; exit 1; }
npm_version=$VERSION
[[ $VERSION == *.*.* ]] || npm_version+=.0
npm version "$npm_version" --no-git-tag-version --ignore-scripts
sed -i -E "s/\"version\": \"[0-9.]+\"/\"version\": \"$VERSION\"/" extension/manifest.json
