#!/usr/bin/env bash
# Runs inside the emulator step of .github/workflows/maestro-check.yml: installs the
# app, runs signed-out.yaml and keeps the evidence in ./maestro-check.
set -u
OUT="$PWD/maestro-check"
FLOW="$PWD/apps/native/e2e/maestro/signed-out.yaml"
APK="$PWD/apps/native/android/app/build/outputs/apk/release/app-release.apk"
API_LOG="${API_LOG:-/tmp/android-check-api.log}"
mkdir -p "$OUT"
adb shell settings put global hide_error_dialogs 1 || true
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null 2>&1 || true
sleep 20
{
  echo "commit: $(git rev-parse HEAD)"
  echo "apk sha256: $(sha256sum "$APK" | cut -d' ' -f1)"
  echo "maestro: $(maestro --version 2>/dev/null | tail -1)"
  echo "device: $(adb shell getprop ro.product.model | tr -d '\r')"
  echo "android: $(adb shell getprop ro.build.version.release | tr -d '\r') (API $(adb shell getprop ro.build.version.sdk | tr -d '\r'))"
} | tee "$OUT/details.txt"
adb install -r "$APK" || exit 1
adb logcat -c || true
# Only what the app asks for from here on counts, not the server's own setup.
before=$(wc -l < "$API_LOG")
(cd "$OUT" && maestro test --format junit --output "$OUT/result.xml" --debug-output "$OUT/debug" "$FLOW")
status=$?
tail -n "+$((before + 1))" "$API_LOG" | sed 's/\x1b\[[0-9;]*m//g' > "$OUT/api-requests.txt"
reads=$(grep -cE '^(GET|HEAD) ' "$OUT/api-requests.txt")
writes=$(grep -cE '^(POST|PUT|PATCH|DELETE) ' "$OUT/api-requests.txt")
# The app must have used the test server, and must have changed nothing on it.
{
  echo "flow exit: $status"
  echo "test server requests: $reads reads, $writes writes"
} | tee -a "$OUT/details.txt"
[ "$status" -ne 0 ] || [ "$reads" -gt 0 ] || { echo "The app never reached the test server"; status=1; }
[ "$status" -ne 0 ] || [ "$writes" -eq 0 ] || { echo "The app wrote to the server"; status=1; }
adb logcat -d > "$OUT/logcat.txt" || true
exit "$status"
