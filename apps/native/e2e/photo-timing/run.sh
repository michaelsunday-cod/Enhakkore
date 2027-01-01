#!/usr/bin/env bash
# Sends one chat photo on an iPhone simulator and writes down when each step happened.
# The steps are journey.yaml up to the sent photo, unchanged but for a longer wait, so the whole delay is seen.
# Usage: run.sh <simulator id> <Enhakkore.app>
set -u
PHONE=$1 APP=$2 OUT="$PWD/photo-timing" HERE="$PWD/apps/native/e2e"
mkdir -p "$OUT"
flow() { (cd "$OUT" && perl -e 'alarm shift; exec @ARGV' 1500 maestro --device "$PHONE" test "$1"); }
(cd apps/api && node ../native/e2e/maestro/test-data.cjs add) || exit 1
xcrun simctl addmedia "$PHONE" "$HERE/maestro/sample-photo.jpg"
xcrun simctl spawn "$PHONE" defaults write com.apple.launchservices.schemeapproval \
  "com.apple.CoreSimulator.CoreSimulatorBridge-->enhakkore" -string com.enhakkore.app
xcrun simctl install "$PHONE" "$APP"
xcrun simctl spawn "$PHONE" log stream --level default --style compact --predicate 'process == "Enhakkore"' > "$OUT/phone.log" 2>&1 &
LOG=$!
if ! flow "$HERE/ios/sign-in.yaml"; then
  # Say why: what the server answered (no addresses or passwords are in these lines), and what the phone shows.
  echo "===== sign-in failed ====="
  grep -aoE "(GET|POST|PATCH) /[^ ?\"]*[^a-z]+[0-9]{3}" "${API_LOG:-/tmp/android-check-api.log}" | tail -15
  tail -8 "${API_LOG:-/tmp/android-check-api.log}" | cut -c1-200
  perl -e 'alarm shift; exec @ARGV' 120 maestro --device "$PHONE" hierarchy 2> /dev/null | grep -oE '"(text|accessibilityText|resource-id)" : "[^"]+"' | sort -u | head -40
  echo "===== end sign-in failed ====="
  kill "$LOG"; exit 1
fi
sed -n '1,/takeScreenshot: 35-photo-sent/p' "$HERE/ios/journey.yaml" | sed 's/timeout: 180000/timeout: 900000/' > "$OUT/send-photo.yaml"
grep -q "timeout: 900000" "$OUT/send-photo.yaml" && grep -q "35-photo-sent" "$OUT/send-photo.yaml" || { echo "journey.yaml has changed"; exit 1; }
(while sleep 10; do echo "$(date '+%T') $(uptime | sed 's/.*load/load/')"; done) > "$OUT/load.txt" & LOAD=$!
if [ -n "${LEAVE_ALONE:-}" ]; then
  # Stop right after Send is tapped: the test tool closes, and nobody looks at the phone while the photo goes.
  awk '{print} /id: "chat-photo-send"/ {exit}' "$OUT/send-photo.yaml" > "$OUT/send-only.yaml"
  tail -1 "$OUT/send-only.yaml" | grep -q "chat-photo-send" || { echo "journey.yaml has changed"; exit 1; }
  flow "$OUT/send-only.yaml"; status=$?
  echo "test tool closed at $(date '+%T')"
  for _ in $(seq 60); do grep -aq "TIMING app: picture shown in chat" "$OUT/phone.log" && break; sleep 5; done
  grep -aq "TIMING app: picture shown in chat" "$OUT/phone.log" || { echo "no picture after 5 minutes"; status=1; }
else
  flow "$OUT/send-photo.yaml"; status=$?
fi
sleep 10; kill "$LOAD" "$LOG" 2> /dev/null
cp "${API_LOG:-/tmp/android-check-api.log}" "$OUT/api.log"
echo "===== timing ====="
echo "processors: $(sysctl -n hw.ncpu)"
grep -a "TIMING" "$OUT/phone.log" | sed -E 's/^([^ ]+ [^ ]+) .*TIMING/\1 TIMING/'
echo "--- the app's own marks (milliseconds since 1970)"
python3 - "$OUT/api.log" <<'PY'
import re, sys, urllib.parse
found = re.findall(r"timing=(\S+)", open(sys.argv[1], errors="ignore").read())
print(urllib.parse.unquote(found[-1]).replace("|", "\n") if found else "none reached the server")
PY
echo "--- how busy the Mac was"; cat "$OUT/load.txt"
echo "--- overload lines in the phone log: $(grep -ac 'due to overload' "$OUT/phone.log")"
(cd apps/api && node ../native/e2e/maestro/test-data.cjs check) | grep -i photo
echo "===== end timing ====="
exit "$status"
