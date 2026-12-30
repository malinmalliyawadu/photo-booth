#!/bin/sh
# Archives the iPad app and uploads it to App Store Connect for TestFlight.
#
#   apps/ipad/testflight.sh              archive and upload
#   apps/ipad/testflight.sh --no-upload  archive and export an .ipa to build/export
#
# The build number is the current time, so every upload is unique. Needs the
# team and bundle ID in Config/Signing.local.xcconfig, an app record for that
# bundle ID in App Store Connect, and Xcode signed in to the team.
set -eu
cd "$(dirname "$0")"

destination=upload
case "${1:-}" in
  "") ;;
  --no-upload) destination=export ;;
  *) echo "Usage: apps/ipad/testflight.sh [--no-upload]" >&2; exit 2 ;;
esac

team=$(sed -n 's/^DEVELOPMENT_TEAM *= *//p' Config/Signing.local.xcconfig 2>/dev/null || true)
if [ -z "$team" ]; then
  echo "Put DEVELOPMENT_TEAM in apps/ipad/Config/Signing.local.xcconfig first; see Signing.xcconfig." >&2
  exit 1
fi

./generate.sh
build=$(date +%Y%m%d%H%M)
rm -rf build
mkdir build

echo "Archiving build $build"
xcodebuild -quiet -project Booth.xcodeproj -scheme Booth -configuration Release \
  -destination 'generic/platform=iOS' -archivePath build/Booth.xcarchive \
  -allowProvisioningUpdates CURRENT_PROJECT_VERSION="$build" archive

options=build/ExportOptions.plist
plutil -create xml1 "$options"
plutil -insert method -string app-store-connect "$options"
plutil -insert destination -string "$destination" "$options"
plutil -insert teamID -string "$team" "$options"
plutil -insert signingStyle -string automatic "$options"
plutil -insert manageAppVersionAndBuildNumber -bool NO "$options"

xcodebuild -exportArchive -archivePath build/Booth.xcarchive -exportOptionsPlist "$options" \
  -exportPath build/export -allowProvisioningUpdates

if [ "$destination" = upload ]; then
  echo "Uploaded build $build. TestFlight has it once App Store Connect has processed it."
else
  echo "Exported build $build to apps/ipad/build/export."
fi
