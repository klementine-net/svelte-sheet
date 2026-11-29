#!/usr/bin/env bash
# Builds the documentation site and the demo into one folder of static files: the site at its
# root and the demo under demo/. Nothing is published: the folder goes on any static host.
#
#   scripts/build-site.sh [out]     # out: site/build by default
#
# Both are made to be served from <host>/svelte-sheet/ (BASE_PATH changes that; BASE_PATH= for
# the root of a host).
set -euo pipefail

base="${BASE_PATH-/svelte-sheet}"
root="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:-$root/site/build}"

# The apps use the built package (packages/sheet/dist).
(cd "$root" && pnpm --filter @klementine/svelte-sheet build)
(cd "$root/site" && BASE_PATH="$base" pnpm exec vite build)
if [ "$out" != "$root/site/build" ]; then
	mkdir -p "$out"
	cp -R "$root/site/build/." "$out/"
fi
(cd "$root/examples/spreadsheet" && pnpm exec vite build --base "$base/demo/" --outDir "$out/demo" --emptyOutDir)

echo "Built the site and the demo into $out, to be served under ${base:-/}."
