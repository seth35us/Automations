#!/bin/zsh

set -u

PROJECT_DIR="${0:A:h}"
PORTABLE_RUNNER="$PROJECT_DIR/run-reservation-portable.sh"

if [[ ! -x "$PORTABLE_RUNNER" ]]; then
  chmod +x "$PORTABLE_RUNNER"
fi

# Keep macOS awake through booking and retries, including maintenance wakes.
# The assertion ends with the runner; the display can remain asleep/locked.
exec /usr/bin/caffeinate -i "$PORTABLE_RUNNER" "$@"
