#!/usr/bin/env python3
"""patch.py original|prompt: adds time marks to the app in this checkout, for the photo timing check only.

Run on the throwaway Mac before the app is built, never committed: each mark is one log line. "prompt"
also runs Expo's picture work at the priority of something a person asked for, the change being looked at.
Every replacement must fit exactly, so a changed file stops the check instead of measuring something else.
"""
import json
import sys

change = sys.argv[1]
assert change in ("original", "prompt"), change


def edit(path, *pairs):
    text = open(path, encoding="utf-8").read()
    for old, new, times in pairs:
        assert text.count(old) == times, f"{path}: expected {times} of {old!r}, found {text.count(old)}"
        text = text.replace(old, new)
    open(path, "w", encoding="utf-8").write(text)


# --- the app's own steps ---
open("src/core/timing.ts", "w").write("""import { API_URL } from './config/env';
const marks: string[] = [];
export function mark(name: string) {
  marks.push(`${Date.now()}~${name}`);
  console.error(`TIMING app: ${name}`);
}
/** All marks at once, after the last one, so nothing extra is sent while the photo is on its way. */
export const marksDone = () => void fetch(`${API_URL}/health?timing=${encodeURIComponent(marks.join('|'))}`).catch(() => undefined);
""")
IMPORT = "import { mark } from '@/core/timing';\n"
edit("src/features/chats/pickPhoto.ts",
     ("import { resizeFor }", IMPORT + "import { resizeFor }", 1),
     ("  const resize = resizeFor(", "  mark('photo step asked for');\n  const resize = resizeFor(", 1),
     ("  return out.uri;", "  mark('photo step answered');\n  return out.uri;", 1))
edit("src/features/chats/ThreadScreen.tsx",
     ("import { pickPhoto, preparePhoto }", IMPORT + "import { pickPhoto, preparePhoto }", 1),
     ("    if (!picked || uploading) return;\n", "    if (!picked || uploading) return;\n    mark('Send tapped');\n", 1),
     ("      chat.sendPhoto(stored.url", "      mark('upload confirmed');\n      chat.sendPhoto(stored.url", 1))
edit("src/core/upload.ts",
     ("import { api } from './api';", "import { mark } from './timing';\nimport { api } from './api';", 1),
     ("  const ticket = await api.uploads.ticket(kind, file.type, file.size);\n  const result = await send(ticket, file, onProgress);\n",
      "  mark('ticket asked for');\n  const ticket = await api.uploads.ticket(kind, file.type, file.size);\n  mark('file upload started');\n"
      "  const result = await send(ticket, file, onProgress);\n  mark('file upload finished');\n", 1))
edit("src/features/chats/Bubble.tsx",
     ('<Image testID="chat-photo-image"', '<Image onLoad={() => { mark(\'picture shown in chat\'); marksDone(); }} testID="chat-photo-image"', 1))
text = open("src/features/chats/Bubble.tsx").read()
open("src/features/chats/Bubble.tsx", "w").write("import { mark, marksDone } from '@/core/timing';\n" + text)

# --- Expo's picture library ---
LIB = "node_modules/expo-image-manipulator/ios/"


def log(words):
    return f'photoTiming.notice("TIMING photo: {words}")'


edit(LIB + "ImageManipulatorContext.swift",
     ("import UIKit\n", 'import UIKit\nimport os\n\ninternal let photoTiming = Logger(subsystem: "enhakkore.timing", category: "photo")\n', 1),
     ("    self.loader = loader\n    currentTask = Task(priority: .background) {\n      return try await loader()\n    }\n",
      "    self.loader = loader\n    " + log("load put in line") + "\n    currentTask = Task(priority: .background) {\n      " + log("load started")
      + "\n      let image = try await loader()\n      " + log("load finished") + "\n      return image\n    }\n", 1),
     ("      let image = try await currentTask.value\n      return try await transformer.transform(image: image)\n",
      "      let image = try await currentTask.value\n      " + log("change started") + "\n      let changed = try await transformer.transform(image: image)\n      "
      + log("change finished") + "\n      return changed\n", 1))
edit(LIB + "ImageManipulatorModule.swift",
     ("        let image = try await context.render()\n", "        " + log("result waited for") + "\n        let image = try await context.render()\n        " + log("result ready") + "\n", 1),
     ("        let result = try saveImage(image.ref, options: options, appContext: appContext)\n",
      "        " + log("save started") + "\n        let result = try saveImage(image.ref, options: options, appContext: appContext)\n        " + log("save finished") + "\n", 1))
if change == "prompt":
    edit(LIB + "ImageManipulatorContext.swift", ("Task(priority: .background)", "Task(priority: .userInitiated)", 3))

# The library comes ready-built; both versions are built from the source marked above.
package = json.load(open("package.json"))
package["expo"] = {"autolinking": {"ios": {"buildFromSource": ["expo-image-manipulator"]}}}
json.dump(package, open("package.json", "w"), indent=2)
print("marked, priority:", change)
