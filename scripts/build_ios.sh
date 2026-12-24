#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm install
[ -d ios ] || npx cap add ios
npx cap sync ios
PLIST="ios/App/App/Info.plist"
/usr/libexec/PlistBuddy -c "Add :NSPhotoLibraryUsageDescription string 'Editor Lo can quyen truy cap thu vien anh/video de dung va xuat du an CapCut.'" "$PLIST" || true
cd ios/App
if [ -d "App.xcworkspace" ]; then TARGET_FLAG="-workspace App.xcworkspace"; else TARGET_FLAG="-project App.xcodeproj"; fi
xcodebuild $TARGET_FLAG -scheme App -configuration Release -sdk iphoneos \
  -destination "generic/platform=iOS" -derivedDataPath build \
  CODE_SIGN_IDENTITY="" CODE_SIGNING_REQUIRED=NO CODE_SIGNING_ALLOWED=NO \
  DEVELOPMENT_TEAM="" PROVISIONING_PROFILE_SPECIFIER="" build
APP_PATH=$(find build/Build/Products -name "*.app" -maxdepth 3 | head -n 1)
rm -rf Payload EditorLo-v3.2.0.1.1-iOS-Unsigned.ipa
mkdir -p Payload
cp -R "$APP_PATH" Payload/EditorLo.app
zip -r EditorLo-v3.2.0.1.1-iOS-Unsigned.ipa Payload
echo "Done: ios/App/EditorLo-v3.2.0.1.1-iOS-Unsigned.ipa"
