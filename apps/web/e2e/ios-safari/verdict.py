#!/usr/bin/env python3
"""verdict.py <measurements>: what Safari measured, as ok or FAIL lines. Fails on any problem."""
import json
import sys

rows = [json.loads(line) for line in open(sys.argv[1]) if line.strip()]
pages = [r for r in rows if r["kind"] in ("page", "scrolled", "resized")]
typing = [r for r in rows if r["kind"] == "typing"]
touches = [r for r in rows if r["kind"] == "touch" and r.get("box")]
errors = [r for r in rows if r["kind"] == "error"]
bad = 0


def check(name, problems, tried):
    global bad
    problems = sorted(set(problems))
    if not tried:
        print(f"FAIL {name}: nothing was measured")
        bad += 1
    elif problems:
        bad += 1
        print(f"FAIL {name}")
        for p in problems[:25]:
            print(f"       {p}")
    else:
        print(f"ok   {name} ({tried} measured)")


check("no page scrolls sideways", [f'{r["path"]} at {r["width"]}: {r["over"]}px too wide; {"; ".join(r["wide"][:2])}' for r in pages if r["over"] > 1], len(pages))
check("Safari does not zoom in on a text box", [f'{r["path"]}: {r["what"]} ({r["size"]}) zoomed to {r["scale"]}' for r in typing if r["scale"] > 1.02] + [f'{r["path"]}: the page was zoomed to {r["scale"]}' for r in pages if r["scale"] > 1.02], len(typing))
check("the keyboard never covers the box", [f'{r["path"]}: {r["what"]} is at {r["top"]}-{r["bottom"]}, seen height {r["seenHeight"]}' for r in typing if r["covered"]], len(typing))
check("a touch on a box opens it", [f'{r["path"]}: {r["box"]} stayed closed after a touch on {r["what"]} at {r["x"]},{r["y"]}' for r in touches if not r["opened"]], len(touches))
check("text boxes are at least 16px", [f'{r["path"]}: {b["what"]} is {b["size"]}' for r in pages for b in r["smallText"]], len(pages))
check("every text box fits the screen", [f'{r["path"]} at {r["width"]}: {b["what"]} runs from {b["left"]} to {b["right"]}' for r in pages for b in r.get("wideBoxes", [])], len(pages))
check("nothing sits under the camera cut-out, sideways", [f'{r["path"]}: {b["what"]} starts at {b["left"]}, safe from {r["inset"]["left"]}' for r in pages for b in r.get("underCutout", [])], len(pages))
nia = [(r["path"], n) for r in pages for n in r.get("nia", [])]
check("Nia's icon is there and does nothing", [f"{path}: the icon can be pressed" for path, n in nia if n["acts"]], len(nia))
check("no page reports an error", [f'{r["path"]}: {r["text"]}' for r in errors], len(pages))
sizes = sorted({(r["width"], r["height"]) for r in pages})
print("screen sizes seen by the pages:", ", ".join(f"{w}x{h}" for w, h in sizes))
if typing and all(r["seenHeight"] > r["height"] * 0.85 for r in typing):
    print("FAIL the on-screen keyboard was never shown, so the keyboard checks prove nothing")
    bad += 1
sys.exit(1 if bad else 0)
