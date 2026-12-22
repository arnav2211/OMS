#!/usr/bin/env bash
# Build a new Mangalam Field release and publish it for the in-app forced update.
#   1. Raise versionCode (and versionName) in app/build.gradle.kts.
#   2. ./release.sh "what changed, one line"
#   3. Commit + push + run the OMS deploy (it copies ../track/* to track.mangalamagro.in).
# Every phone shows "Update required" on its next open and can't be used until updated.
# Needs keystore.properties + mangalam-field.jks (not in git; keep a backup - without
# them no update can ever be installed over the current app).
set -euo pipefail
cd "$(dirname "$0")"
NOTES="${1:-}"
export JAVA_HOME="${JAVA_HOME:-/c/Program Files/Android/Android Studio/jbr}"
[ -f keystore.properties ] || { echo "keystore.properties missing"; exit 1; }
./gradlew.bat assembleRelease --console=plain -q
APK=app/build/outputs/apk/release/app-release.apk
CODE=$(grep -oE 'versionCode = [0-9]+' app/build.gradle.kts | grep -oE '[0-9]+')
NAME=$(grep -oE 'versionName = "[^"]+"' app/build.gradle.kts | cut -d'"' -f2)
cp "$APK" ../track/field.apk
SHA=$(sha256sum ../track/field.apk | cut -d' ' -f1)
python - "$CODE" "$NAME" "$SHA" "$NOTES" > ../track/field-version.json <<'PY'
import json, sys
code, name, sha, notes = sys.argv[1:5]
print(json.dumps({"versionCode": int(code), "versionName": name,
                  "url": "https://track.mangalamagro.in/field.apk", "sha256": sha, "notes": notes}, indent=2))
PY
echo "Built v$NAME ($CODE) sha256 $SHA"
cat ../track/field-version.json
