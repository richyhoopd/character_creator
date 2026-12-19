#!/usr/bin/env bash
# Downloads the two pinned content sources into vendor/ (git-ignored).
# The rules text in them is third-party: never commit it.
# Fails unless each checkout is exactly the pinned commit.
set -euo pipefail

cd "$(dirname "$0")/.."

fetch() {
  local name=$1 commit=$2
  local dir="vendor/$name" head

  if [ ! -e "$dir/.git" ]; then
    git init --quiet "$dir"
    git -C "$dir" remote add origin "https://github.com/Muttley/$name.git"
  fi
  if ! git -C "$dir" cat-file -e "$commit^{commit}" 2>/dev/null; then
    git -C "$dir" fetch --quiet --depth 1 origin "$commit"
  fi
  git -C "$dir" -c advice.detachedHead=false checkout --quiet "$commit"

  head=$(git -C "$dir" rev-parse HEAD)
  if [ "$head" != "$commit" ]; then
    echo "$name: expected commit $commit, found $head" >&2
    return 1
  fi
  echo "$name at $head"
}

mkdir -p vendor
fetch foundryvtt-shadowdark 758608a7caf2aab0f8f4811ac029d4e8ad2d886e &
core=$!
fetch foundryvtt-unnatural-selection f31b703fc2bcd9a612439fdfdc30b077b28d8507 &
extra=$!

status=0
wait "$core" || status=1
wait "$extra" || status=1
exit "$status"
