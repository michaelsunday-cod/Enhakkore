#!/usr/bin/env bash
# Runs inside the emulator step of .github/workflows/maestro-check.yml: installs the
# app, runs signed-out.yaml, signed-in.yaml and ../ios/votes-safety.yaml (shared with the iPhone
# check), and keeps the evidence in ./maestro-check.
set -u
OUT="$PWD/maestro-check"
FLOWS="$PWD/apps/native/e2e/maestro"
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
# Cut the emulator off from the internet: only this machine (10.0.2.2, the test
# server and adb) stays reachable. The app's own refused attempts are counted.
adb root > /dev/null 2>&1; adb wait-for-device; sleep 3
uid=$(adb shell pm list packages -U com.enhakkore.app | tr -d '\r' | grep -oE 'package:com\.enhakkore\.app uid:[0-9]+' | grep -oE '[0-9]+$')
adb shell "iptables -I OUTPUT 1 -o lo -j ACCEPT && iptables -I OUTPUT 2 -d 10.0.2.2 -j ACCEPT && iptables -I OUTPUT 3 -m owner --uid-owner $uid -j REJECT && iptables -I OUTPUT 4 -j REJECT && ip6tables -I OUTPUT 1 -o lo -j ACCEPT && ip6tables -I OUTPUT 2 -j REJECT" \
  || { echo "Could not block the internet"; exit 1; }
reach() { adb shell "nc -w 5 $1 $2 < /dev/null > /dev/null 2>&1; echo \$?" | tr -d '\r'; }
server=$(reach 10.0.2.2 4000); outside=$(reach 1.1.1.1 443)
echo "network: test server $([ "$server" = 0 ] && echo reachable || echo unreachable), internet $([ "$outside" = 0 ] && echo reachable || echo blocked)" | tee -a "$OUT/details.txt"
[ "$server" = 0 ] && [ "$outside" != 0 ] || { echo "The emulator is not cut off as it should be"; exit 1; }
data() { (cd apps/api && node ../native/e2e/maestro/test-data.cjs "$1"); }
data add || { echo "The made-up people could not be added"; exit 1; }
# The photo signed-in.yaml sends. The gallery lists it only once Android has read it in,
# which can take longer than a flow would wait.
photo=/sdcard/Pictures/sample-photo.jpg
adb shell mkdir -p /sdcard/Pictures && adb push "$FLOWS/sample-photo.jpg" "$photo" > /dev/null || exit 1
listed=0
for _ in $(seq 30); do
  adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file://$photo" > /dev/null 2>&1
  adb shell content query --uri content://media/external/images/media --projection _display_name 2>/dev/null | grep -q sample-photo.jpg && { listed=1; break; }
  sleep 2
done
[ "$listed" = 1 ] || { echo "The gallery never listed the photo"; exit 1; }
echo "gallery: sample photo listed" | tee -a "$OUT/details.txt"
adb logcat -c || true
failed=0
# run <flow> <first digits of its screenshots> <how many there must be> [folder of the flow; only flows in $FLOWS film themselves]
run() {
  local name=$1 dir="$OUT/$1" from=${4:-$FLOWS} before status reads writes
  mkdir -p "$dir"
  # Only what the app asks for from here on counts, not the server's own setup.
  before=$(wc -l < "$API_LOG")
  touch "$OUT/.started"
  (cd "$dir" && maestro test --format junit --output "$dir/result.xml" --debug-output "$dir/debug" "$from/$name.yaml")
  status=$?
  # The pictures and the video, wherever this Maestro keeps them (often a hidden
  # folder, which the upload leaves out).
  find "$dir/debug" "$HOME/.maestro/tests" -type f -newer "$OUT/.started" \( -name '*.png' -o -name '*.mp4' -o -name 'maestro.log' \) -exec cp -n {} "$dir/" \; 2>/dev/null
  [ "$(find "$dir" -maxdepth 1 -name "[$2]*.png" | wc -l)" -ge "$3" ] || { echo "Screenshots are missing"; [ "$status" -ne 0 ] || status=1; }
  [ "$from" != "$FLOWS" ] || [ -s "$dir/$name.mp4" ] || { echo "The video is missing"; [ "$status" -ne 0 ] || status=1; }
  tail -n "+$((before + 1))" "$API_LOG" | sed 's/\x1b\[[0-9;]*m//g' > "$dir/api-requests.txt"
  reads=$(grep -cE '^(GET|HEAD) ' "$dir/api-requests.txt")
  writes=$(grep -cE '^(POST|PUT|PATCH|DELETE) ' "$dir/api-requests.txt")
  {
    echo "$name: flow exit $status"
    echo "$name: test server requests: $reads reads, $writes writes"
  } | tee -a "$OUT/details.txt"
  [ "$status" -ne 0 ] || [ "$reads" -gt 0 ] || { echo "The app never reached the test server"; status=1; }
  # Signed out, the app must change nothing on the server.
  [ "$name" != signed-out ] || [ "$status" -ne 0 ] || [ "$writes" -eq 0 ] || { echo "The app wrote to the server"; status=1; }
  [ "$status" -eq 0 ] || failed=1
}
run signed-out 0 4
run signed-in 12 14
# What the app said it did must be what the server has.
echo "on the server after signing in:" >> "$OUT/details.txt"
data check >> "$OUT/details.txt" 2>&1 || { echo "A change did not reach the server"; failed=1; }
run votes-safety 67 12 "$PWD/apps/native/e2e/ios"
echo "on the server after voting:" >> "$OUT/details.txt"
data votes >> "$OUT/details.txt" 2>&1 || { echo "A vote or a block did not reach the server"; failed=1; }
rm -f "$OUT/.started"
{ echo "IPv4"; adb shell iptables -L OUTPUT -v -n; echo "IPv6"; adb shell ip6tables -L OUTPUT -v -n; } > "$OUT/network.txt" 2>&1
adb logcat -d > "$OUT/logcat.txt" || true
exit "$failed"
