import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { scan } from "./web-guard.mjs";

function fixture(files) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "web-guard-"));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    fs.writeFileSync(path.join(directory, name), text);
  }
  return directory;
}

test("finds the rich text libraries in any script or page, case-insensitively", () => {
  const directory = fixture({
    "_expo/static/js/web/entry.js": "var a=1;",
    "_expo/static/js/web/lazy.js": 'require("@TipTap/core");var p="ProseMirror-focused";',
    "_expo/static/js/web/sub/x.mjs": "import DOMPurify from 'dompurify'",
    "_expo/static/js/web/native.js": 'require("react-native-enriched-html/src/EnrichedTextInput")',
    "index.html": "<html></html>",
    "assets/readme.txt": "tiptap in a text file is ignored",
  });
  assert.deepEqual(
    scan(directory).sort((left, right) => left.file.localeCompare(right.file)),
    [
      { file: "_expo/static/js/web/lazy.js", found: ["tiptap", "prosemirror"] },
      { file: "_expo/static/js/web/native.js", found: ["react-native-enriched"] },
      { file: "_expo/static/js/web/sub/x.mjs", found: ["dompurify"] },
    ],
  );
});

test("a clean export has no findings", () => {
  assert.deepEqual(scan(fixture({ "_expo/static/js/web/entry.js": "contentEditable" })), []);
});
