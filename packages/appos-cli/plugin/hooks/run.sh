#!/bin/sh
# Runs `alto hook …` (or `appos hook …`, the command's name before AUI-1052) when the Alto CLI is installed; without it
# the hook does nothing (a hook never fails its harness).
if command -v alto >/dev/null 2>&1; then exec alto hook "$@"; fi
command -v appos >/dev/null 2>&1 || exit 0
exec appos hook "$@"
