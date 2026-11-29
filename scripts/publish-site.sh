#!/usr/bin/env bash
# Builds the documentation site and the demo and publishes both to GitHub Pages: the gh-pages
# branch of a remote, with the site at its root and the demo under /demo/.
#
#   scripts/publish-site.sh [remote]        # remote: origin by default
#
# Both are served from <host>/svelte-sheet/ (BASE_PATH changes that). They are built here by
# scripts/build-site.sh and pushed as files.
set -euo pipefail

remote="${1:-origin}"
root="$(cd "$(dirname "$0")/.." && pwd)"

# Nothing goes out before the library does: while the package is private, there is no release.
if grep -q '"private": true' "$root/packages/sheet/package.json"; then
	echo "The package is still private: svelte-sheet is not released, so its site is not published." >&2
	exit 1
fi

url="$(git -C "$root" remote get-url "$remote")"
commit="$(git -C "$root" rev-parse --short HEAD)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

"$root/scripts/build-site.sh" "$out"

# No Jekyll: the files are served as they are (Jekyll would leave out the _app folder).
touch "$out/.nojekyll"

# The published pages count visits, without cookies (Cloudflare Web Analytics). The script is
# added here and nowhere else: not in the library, not in the example's source, not in a local
# build. The token is that of the host the pages are served from, docs.klementine.net, so it is
# used for the project's own repository only; a copy published elsewhere counts nothing unless
# ANALYTICS_TOKEN is set (empty: no counting).
if [ -z "${ANALYTICS_TOKEN+x}" ] && [[ "$url" == *klementine-net/svelte-sheet* ]]; then
	ANALYTICS_TOKEN=597da3a96c234d3ca16094a7722884af
fi
if [ -n "${ANALYTICS_TOKEN:-}" ]; then
	# $1: the options after the token. Writes the script before </head> of the files on stdin.
	count() {
		BEACON="<script defer src=\"https://static.cloudflareinsights.com/beacon.min.js\" data-cf-beacon='{\"token\": \"$ANALYTICS_TOKEN\"$1}'></script>" \
			xargs -0 perl -pi -e 's#</head>#$ENV{BEACON}</head>#'
	}
	# The demo is one page: it counts the page load alone ("spa": false). The site's pages are
	# real pages, counted as they are opened.
	find "$out/demo" -name '*.html' -print0 | count ', "spa": false'
	find "$out" -path "$out/demo" -prune -o -name '*.html' -print0 | count ''
fi

cd "$out"
git init -q -b gh-pages
git add -A
git commit -q -m "🚀 deploy(site): from $commit"
git push -q -f "$url" gh-pages
echo "Published $commit to the gh-pages branch of $remote."
