#!/bin/sh
# Writes apps/ipad/Booth.xcodeproj from project.yml, and opens it with --open.
set -eu
cd "$(dirname "$0")"
if ! command -v xcodegen >/dev/null; then
  echo "XcodeGen is not installed: brew install xcodegen" >&2
  exit 1
fi
xcodegen generate --quiet
echo "Wrote apps/ipad/Booth.xcodeproj"
if [ "${1:-}" = "--open" ]; then open Booth.xcodeproj; fi
