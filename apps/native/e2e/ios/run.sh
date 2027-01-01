#!/usr/bin/env bash
# Runs on the Mac of .github/workflows/ios-check.yml, with an iPhone simulator started and
# the app built: installs it, drives it with Maestro, keeps the evidence in ./ios-check.
# Usage: run.sh <simulator id> <Enhakkore.app>
set -u
PHONE=$1 APP=$2
OUT="$PWD/ios-check"
HERE="$PWD/apps/native/e2e"
mkdir -p "$OUT"
appearance() { xcrun simctl ui "$PHONE" appearance "$1"; sleep 3; }
# takeScreenshot writes where Maestro runs, so run it from the evidence folder.
# A test tool that has lost the simulator can hang for good, so each flow is stopped after 20 minutes.
flow() { (cd "$OUT" && perl -e 'alarm shift; exec @ARGV' 1200 maestro --device "$PHONE" test "${@:2}" "$HERE/ios/$1.yaml"); }
# A Mac that is still busy starting the simulator answers sign-in too slowly to judge the app: wait, up to 5 minutes, until it is calm.
settle() {
  local load cores; cores=$(sysctl -n hw.ncpu)
  for _ in $(seq 1 30); do
    load=$(sysctl -n vm.loadavg | awk '{ print int($2) }'); echo "LOAD $(date -u +%T) $load on $cores cores"
    [ "$load" -le "$cores" ] && break; sleep 10; done
}
# The first flow is tried once more only when the test tool lost the simulator; a failed step is never retried.
first() {
  flow "$1" 2>&1 | tee "$OUT/first.log"; local r=${PIPESTATUS[0]}
  if [ "$r" -ne 0 ] && grep -q "DeviceUnreachableException\|driver not ready in time" "$OUT/first.log"; then
    echo "The test tool lost the simulator; trying again"; sleep 20; flow "$1"; r=$?; fi
  return "$r"
}
# A film of a failed step goes into the log too, for when the evidence file cannot be downloaded.
film() {
  avconvert -p Preset640x480 -s "$OUT/$1" -o "$OUT/small-$1" > /dev/null 2>&1 || cp "$OUT/$1" "$OUT/small-$1"
  echo "=====FILM $1====="; base64 -b 20000 -i "$OUT/small-$1"; echo "=====END FILM====="
}
# How loaded the Mac is and what the app is busy with, every 40 seconds: a simulator app is an ordinary Mac program, so it can be looked into.
watch_app() {
  local n=0
  while sleep 40; do n=$((n + 1)); echo "LOAD $(date -u +%T) $(uptime | sed "s/.*load/load/")"; pgrep -x Enhakkore | head -1 | xargs -I{} sample {} 2 -file "$OUT/busy-$n.txt" > /dev/null 2>&1; done
}

{
  echo "commit: $(git rev-parse HEAD)"
  echo "maestro: $(maestro --version 2>/dev/null | tail -1)"
  xcrun simctl list devices booted | grep -E "^--|Booted" | sed -E 's/\([0-9A-F-]{36}\) //'
  xcrun simctl list devices --json | python3 -c '
import json, sys
print("system:", *[r.split(".")[-1] for r, ds in json.load(sys.stdin)["devices"].items() for d in ds if d["udid"] == sys.argv[1]])' "$PHONE"
} | tee "$OUT/details.txt"
data() { (cd apps/api && node ../native/e2e/maestro/test-data.cjs "$1"); }
data add || { echo "The made-up people could not be added"; exit 1; }
xcrun simctl addmedia "$PHONE" "$HERE/maestro/sample-photo.jpg"

appearance light
xcrun simctl status_bar "$PHONE" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
# Links like enhakkore://… open the app without iPhone asking first.
xcrun simctl spawn "$PHONE" defaults write com.apple.launchservices.schemeapproval \
  "com.apple.CoreSimulator.CoreSimulatorBridge-->enhakkore" -string com.enhakkore.app
xcrun simctl install "$PHONE" "$APP"
xcrun simctl spawn "$PHONE" log stream --level error --style compact --predicate 'process == "Enhakkore"' > "$OUT/phone.log" 2>&1 &
LOG=$!

results=""
step() { local name=$1; shift; if "$@"; then results+="ok   $name"$'\n'; else results+="FAIL $name"$'\n'; return 1; fi; }
status=0
settle
if step "sign in" first sign-in; then
  step "main tabs, football" flow tabs || status=1
  # Filmed: on the small iPhone the swipe started and was undone, and a picture afterwards cannot say why.
  xcrun simctl io "$PHONE" recordVideo --codec h264 --force "$OUT/swipe.mp4" > /dev/null 2>&1 &
  VIDEO=$!
  swiped=0
  step "swipe from the edge goes back" flow swipe-back || swiped=1
  step "swipe back from a plain page" flow swipe-back-plain || swiped=1
  step "a quick short swipe goes back" flow swipe-back-quick || swiped=1
  # The same swipe in Apple's own Settings. If that does not go back either, the swipe is at fault, not the app.
  if [ "$swiped" = 1 ]; then step "compare: the same swipe in Apple Settings" flow swipe-back-settings || true; fi
  sleep 2; kill -INT "$VIDEO" 2> /dev/null; wait "$VIDEO" 2> /dev/null
  [ "$swiped" = 0 ] || { status=1; film swipe.mp4; }
  xcrun simctl io "$PHONE" recordVideo --codec h264 --force "$OUT/journey.mp4" > /dev/null 2>&1 &
  VIDEO=$!
  watch_app & WATCH=$!
  if ! step "member journey" flow journey; then
    status=1
    last=$(ls -t "$OUT"/busy-*.txt 2> /dev/null | head -1)
    [ -n "$last" ] && { echo "=====BUSY $last====="; awk '/Thread_/ { n = 0 } n++ < 70' "$last" | head -1500 | cut -c1-200; echo "=====END BUSY====="; }
  fi
  kill "$WATCH" 2> /dev/null
  kill -INT "$VIDEO" 2> /dev/null; wait "$VIDEO" 2> /dev/null
  step "voting and the private young profile" flow votes-safety || status=1
  data votes | tee "$OUT/server-votes.txt"
  step "votes and blocking reached the server" test "${PIPESTATUS[0]}" -eq 0 || status=1
  step "a picture of every other screen" flow screens || status=1
  # What the app said it did must be what the server has.
  data check | tee "$OUT/server.txt"
  step "every change reached the server" test "${PIPESTATUS[0]}" -eq 0 || status=1
  if step "default, light, dark, restart" flow theme-check; then
    step "System, phone in light" flow system-light || status=1
    appearance dark
    step "System, phone in dark" flow system-dark || status=1
    appearance light
  else
    status=1
    # These only say where to look. Whatever they show, the check above has failed.
    step "compare: Dark, tapped a second time" flow theme-second-tap || true
    step "compare: Dark, first tap after a restart" flow theme-after-restart || true
  fi
  step "administrator switches Raspberry Pink off" bash "$HERE/emulator/switch-theme.sh" raspberry false \
    && step "app moves to Monochrome" flow theme-off || status=1
else status=1; fi
xcrun simctl io "$PHONE" screenshot "$OUT/99-last-screen.png" > /dev/null 2>&1 || true
kill "$LOG" 2> /dev/null || true

# This Maestro keeps its pictures in its own folder; older ones wrote them here.
find "$HOME/.maestro/tests" -path "*takeScreenshot*" -name "*.png" -exec cp {} "$OUT/" \; 2>/dev/null
echo "===== clock ====="
(cd "$OUT" && python3 "$HERE/clock-readable.py" 20-theme-default.png light 21-monochrome-dark.png dark \
  22-raspberry-light.png light 23-raspberry-dark.png dark 25-system-light.png light 26-system-dark.png dark 28-theme-gone.png light) \
  && results+="ok   clock can be read"$'\n' || { results+="FAIL clock can be read"$'\n'; status=1; }
echo "===== results ====="; printf '%s' "$results" | tee "$OUT/results.txt"
echo "===== end results ====="
echo "$status" > "$OUT/maestro-exit.txt"
grep -viE "nw_|CFNetwork|boringssl" "$OUT/phone.log" | tail -40 | cut -c1-300
exit "$status"
