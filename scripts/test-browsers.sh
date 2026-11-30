#!/usr/bin/env bash
# Works the demo's browser tests in Firefox and in WebKit (Safari's engine), one after the
# other. Nothing else runs this: `pnpm test:browser` works in the Chrome installed on the
# machine and downloads nothing. This one needs the two browsers as the test tool brings them,
# once on a machine:
#
#   pnpm --filter svelte-sheet-example-spreadsheet exec playwright install firefox webkit
#
# (two downloads of a little over 100 MB each; on Linux, WebKit may also ask for a system
# library, and says which).
#
#   scripts/test-browsers.sh [firefox] [webkit] [chrome]     # Firefox and WebKit when none is named
#
# `chrome` is the same tests in the installed Chrome: a run to hold another browser's against
# when a test fails there. The site's own browser tests are not part of this.
set -uo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
browsers=("$@")
if [ ${#browsers[@]} -eq 0 ]; then browsers=(firefox webkit); fi

# The tests work the built example, which uses the built package (packages/sheet/dist).
(cd "$root" && pnpm --filter @klementine/svelte-sheet build) || exit 1
(cd "$root/examples/spreadsheet" && pnpm exec vite build) || exit 1

failed=0
for browser in "${browsers[@]}"; do
	echo
	echo "── $browser ──"
	# One test at a time, and none for longer than five minutes: a browser that never answers
	# fails its test and the run goes on.
	(cd "$root/examples/spreadsheet" &&
		TEST_BROWSER="$browser" node --test --test-concurrency=1 --test-timeout=300000 'tests/*.test.ts') || failed=1
done
exit $failed
