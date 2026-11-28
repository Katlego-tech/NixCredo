#!/usr/bin/env bash
# Run a command and keep its full output in logs/, so a failed run can be read afterwards.
#
#   scripts/log-run.sh <name> -- <command> [args...]
#   scripts/log-run.sh test -- forge test -vvv --root contracts
#
# Writes logs/<date>-<time>-<name>.log and points logs/latest-<name>.log at it.
# logs/ is not committed. Never pass a private key on the command line: it would be logged.
set -uo pipefail

if [ "$#" -lt 3 ] || [ "$2" != "--" ]; then
  echo "usage: scripts/log-run.sh <name> -- <command> [args...]" >&2
  exit 2
fi

name="$1"; shift 2
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p "$root/logs"
stamp="$(date +%Y%m%d-%H%M%S)"
log="$root/logs/$stamp-$name.log"

{
  echo "# name:    $name"
  echo "# command: $*"
  echo "# dir:     $PWD"
  echo "# commit:  $(git -C "$root" rev-parse --short HEAD 2>/dev/null || echo none)$(git -C "$root" diff --quiet 2>/dev/null || echo ' (uncommitted changes)')"
  echo "# started: $(date '+%Y-%m-%d %H:%M:%S %Z')"
  echo
} > "$log"

"$@" 2>&1 | tee -a "$log"
code="${PIPESTATUS[0]}"

{
  echo
  echo "# finished: $(date '+%Y-%m-%d %H:%M:%S %Z')"
  echo "# exit:     $code"
} >> "$log"

ln -sfn "$(basename "$log")" "$root/logs/latest-$name.log"
echo "log: $log (exit $code)" >&2
exit "$code"
