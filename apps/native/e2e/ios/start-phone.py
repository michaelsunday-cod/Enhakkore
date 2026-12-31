#!/usr/bin/env python3
"""start-phone.py <iPhone name> <iOS version>: starts exactly that simulator, or fails.

Never falls back to another phone or system, so a result always names what really ran.
The on-screen keyboard is shown, as on a phone. Writes PHONE to $GITHUB_ENV.
"""
import json
import os
import subprocess
import sys

name, version = sys.argv[1], sys.argv[2]


def simctl(*args):
    return subprocess.run(["xcrun", "simctl", *args], check=True, capture_output=True, text=True).stdout


runtimes = [r for r in json.loads(simctl("list", "runtimes", "--json"))["runtimes"] if r["name"].startswith("iOS")]
print("iOS systems here:", ", ".join(f'{r["name"]} ({r["version"]})' for r in runtimes))
wanted = [r["identifier"] for r in runtimes if r["isAvailable"] and (r["version"] == version or r["version"].startswith(version + "."))]
if not wanted:
    sys.exit(f"iOS {version} is not on this machine")
devices = json.loads(simctl("list", "devices", "available", "--json"))["devices"]
found = [d["udid"] for r in wanted for d in devices.get(r, []) if d["name"] == name]
phone = found[0] if found else simctl("create", name, name, wanted[0]).strip()
subprocess.run(["defaults", "write", "com.apple.iphonesimulator", "ConnectHardwareKeyboard", "-bool", "false"], check=False)
subprocess.run(["xcrun", "simctl", "boot", phone], check=True)
print(f"{name} on {wanted[0]}")
if os.environ.get("GITHUB_ENV"):
    with open(os.environ["GITHUB_ENV"], "a") as env:
        env.write(f"PHONE={phone}\n")
