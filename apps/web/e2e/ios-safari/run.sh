#!/usr/bin/env bash
# Runs on the Mac of .github/workflows/ios-safari-check.yml with a simulator started, the test
# API on 4000 and the website built. Opens the website in Safari, keeps the evidence in ./ios-safari.
# Usage: run.sh <simulator id>
set -u
PHONE=$1
OUT="$PWD/ios-safari" HERE="$PWD/apps/web/e2e/ios-safari" SITE=http://localhost:3000
mkdir -p "$OUT"; : > "$OUT/measured.jsonl"
(cd apps/web && npx next start -p 3100 > "$OUT/website.log" 2>&1) &
node "$HERE/proxy.mjs" "$OUT/measured.jsonl" > "$OUT/proxy.log" 2>&1 &
for _ in $(seq 1 60); do curl -sf -o /dev/null "$SITE/signin" && break; sleep 1; done
curl -sf "$SITE/signin" | grep -q __probe.js || { echo "The website did not start"; tail -20 "$OUT/website.log"; exit 1; }
data() { (cd apps/api && node ../native/e2e/maestro/test-data.cjs "$1"); }
data add || { echo "The made-up people could not be added"; exit 1; }
chat=$(cd apps/api && node -e '
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL || "file:/tmp/app-check.db" });
db.conversation.findFirst({ where: { title: "Sample trip chat" } }).then((c) => { console.log(c.id); return db.$disconnect(); });')
{
  echo "commit: $(git rev-parse HEAD)"
  xcrun simctl list devices --json | python3 -c '
import json, sys
print("phone:", *[(d["name"], r.split(".")[-1]) for r, ds in json.load(sys.stdin)["devices"].items() for d in ds if d["udid"] == sys.argv[1]])' "$PHONE"
} | tee "$OUT/details.txt"

status=0 results=""
step() { local name=$1; shift; if "$@"; then results+="ok   $name"$'\n'; else results+="FAIL $name"$'\n'; status=1; return 1; fi; }
# Tried once more only when the test tool itself did not start in time; a failed step is never retried.
flow() {
  (cd "$OUT" && maestro --device "$PHONE" test "${@:2}" "$HERE/$1.yaml" 2>&1) | tee "$OUT/flow.log"; local r=${PIPESTATUS[0]}
  if [ "$r" -ne 0 ] && grep -q "driver not ready in time" "$OUT/flow.log"; then echo "The test tool did not start; trying again"
    (cd "$OUT" && maestro --device "$PHONE" test "${@:2}" "$HERE/$1.yaml"); r=$?; fi
  return "$r"
}
shot() { xcrun simctl io "$PHONE" screenshot "$OUT/$1.png" > /dev/null 2>&1; }
# page <path> <picture>: opens it, and waits until it has been measured.
page() {
  local before; before=$(grep -c '"kind":"page"' "$OUT/measured.jsonl")
  curl -s -o /dev/null -w "%{http_code}" "$SITE$1" | grep -q 404 && { echo "$1 is not a page"; return 1; }
  # A free Mac can take longer than simctl waits (code 60) to start Safari; only that is tried again.
  for try in 1 2 3; do xcrun simctl openurl "$PHONE" "$SITE$1" && break; [ "$try" = 3 ] && return 1; echo "Safari did not start in time; trying again"; sleep 10; done
  for _ in $(seq 1 40); do [ "$(grep -c '"kind":"page"' "$OUT/measured.jsonl")" -gt "$before" ] && { sleep 2; shot "$2"; return 0; }; sleep 1; done
  shot "$2"; echo "$1 was never measured"; return 1
}
page / 00-first > /dev/null || true   # Safari's first start is slow; not counted
# The test tool's first start is slow too, on a new iOS most of all. Nothing is checked here.
for try in 1 2 3; do (cd "$OUT" && maestro --device "$PHONE" test -e TURN=PORTRAIT "$HERE/turn.yaml" > /dev/null 2>&1) && { echo "The test tool is ready (try $try)"; break; }; done
step "home opens" page "/" 01-home
step "trips open" page "/travel" 02-travel
step "places open" page "/experiences" 03-experiences
step "impact opens" page "/impact" 04-impact
step "create account opens" page "/join" 06-join
step "terms open" page "/legal/terms" 07-terms
step "a trip chat, signed out" page "/account/groups/$chat" 09-trip-chat-signed-out
step "contact opens" page "/contact" 08-contact
step "typing in the contact form" flow contact -e FIELD="Your name.*|Name.*|Full name.*" || true
if step "signing in" flow sign-in; then
  step "home, signed in" page "/" 27-home-signed-in
  step "chats open" page "/chats" 28-chats
  step "the trip chat opens" page "/account/groups/$chat" 29-trip-chat
  step "typing in the chat" flow chat || true
  # Closed and opened again: still signed in.
  xcrun simctl terminate "$PHONE" com.apple.mobilesafari; sleep 2
  step "Safari closed and opened again" page "/account" 30-after-restart
fi
if step "the phone turns sideways" flow turn -e TURN=LANDSCAPE_LEFT; then
  step "home, sideways" page "/" 40-home-sideways
  step "sign-in or chats, sideways" page "/chats" 41-chats-sideways
  step "trips, sideways" page "/travel" 42-travel-sideways
  flow turn -e TURN=PORTRAIT > /dev/null 2>&1 || true
fi
find "$HOME/.maestro/tests" -name "*.png" -exec cp -n {} "$OUT/" \; 2>/dev/null
printf '%s' "$results" | tee "$OUT/results.txt"
python3 "$HERE/verdict.py" "$OUT/measured.jsonl" | tee "$OUT/verdict.txt"
[ "${PIPESTATUS[0]}" -eq 0 ] || status=1
echo "$status" > "$OUT/maestro-exit.txt"
kill %1 %2 2> /dev/null
exit "$status"
