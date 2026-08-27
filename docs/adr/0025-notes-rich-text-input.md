# ADR 0025 — Rich text input in the notes editor: `react-native-enriched-html`, behind two gates

- Status: proposed (needs a dependency ruling and a size-budget ruling before n18 starts)
- Date: 2026-12-09
- Decides: backlog 0013 unit n18 (bold, italic and links in the editor), from the n17 prototype

## Context

Brief 0013 asks for formatting inside a block, not only per block. n16 added it to `notes.v1`:
a block carries `Formatting { repeated Mark marks }`, a mark is `{type, start, end, url}`, the
offsets count UTF-16 units, and the types are bold, italic, strikethrough, code and link
(`http`, `https`, `mailto`, `tel` only). n18 must add a selection toolbar, Markdown typing,
Ctrl+B, Ctrl+I and Ctrl+K, paste from web pages with cleanup, and undo, on Android, on the web
export and in the Tauri desktop shell (WebKitGTK on Linux, ADR 0009). The editor today is one
React Native `TextInput` per block (`apps/notes/components/editor/BlockEditor.tsx`).

The notes export is close to its size budget. `tools/perf/apps.py` allows +5% over
`docs/performance/app-baseline-v1.json`. Measured on master `1131fcac` with the same export
function:

| metric | baseline | now | growth | room left before +5% |
|---|---:|---:|---:|---:|
| `android_hbc_bytes` | 5,534,907 | 5,799,991 | +4.79% | **11,661 bytes** |
| `web_js_bytes` | 2,213,834 | 2,311,306 | +4.40% | **13,219 bytes** |

## What was compared

A throwaway Expo 58 / RN 0.88.1 / React 19.3 app, `prototypes/notes-rich-text/`. It sat outside
the pnpm workspace with its own lockfile, so `apps/notes` and the root `pnpm-lock.yaml` did not
change. It was removed again in the last commit of the n17 work; the commits that added it
hold the code and the probe scripts.

| option | version | how it edits |
|---|---|---|
| A. `TextInput` with styled `<Text>` children | RN 0.88.1 | our own marks model (`marks.ts`: shift marks on edit, toggle, Markdown typing) |
| B. `react-native-enriched-html` | 1.3.0 (2026-12-01, Software Mansion; the renamed, maintained `react-native-enriched`, whose 0.8.1 is deprecated) | native spans on Android, TipTap/ProseMirror on web; HTML in and out |
| C. `react-native-enriched-markdown` | 1.2.0 (2026-11-12, Software Mansion) | native on Android, md4c WebAssembly on web; Markdown in and out |
| D. `@expensify/react-native-live-markdown` | 0.1.379 (2026-12-07, Expensify) | a `TextInput` whose Markdown source stays visible and is styled by a parser worklet |

All four compile into one Android release build on RN 0.88.1 (Gradle 9.4.1, JDK 17). B and C
declare RN 0.88 support; D declares RN 0.88 and `react-native-worklets` 0.13.

## Size, measured

`prototypes/notes-rich-text/measure.mjs` exports the same app with one variant entry at a
time (`expo export --platform android --platform web`, production, `--clear`) and sums the
files the way `tools/perf/apps.py` does. Library cost is the variant minus the variant with
option A alone, so the small wrapper screens (about 1–2 KB) are included.

| variant | `android_hbc_bytes` | `web_js_bytes` | cost over A, Android | cost over A, web |
|---|---:|---:|---:|---:|
| plain `TextInput` | 1,491,475 | 379,714 | | |
| A (own model and toolbar) | 1,504,167 | 386,289 | +12,692 over plain | +6,575 over plain |
| A + B | 1,532,232 | 1,033,005 | **+28,065** | **+646,716** |
| A + C | 1,573,337 | 898,755 | **+69,170** | **+512,466** (373,669 of it a lazily loaded md4c chunk) |
| A + D | 1,675,982 | 446,421 | **+171,815** | **+60,132** |

D was measured with `expensify-common` and `html-entities` replaced by an empty module (see
below); its default parser would add more. Nothing fits in the room left. Even option A, with
no dependency, costs more on Android than the 11,661 bytes that remain.

## Behaviour, observed

### Web, Chromium 159 (Playwright, real key events, CDP IME composition)

| check | A | B | C | D |
|---|---|---|---|---|
| renders formatting | **crashes**: react-native-web renders a `<textarea>`, and React 19 throws error #93 on children; with children removed it works but shows no formatting | yes | yes | yes, Markdown signs stay visible in grey |
| Ukrainian text, `ʼ`, IME composition | ok | ok | ok | ok |
| Ctrl+B / Ctrl+I on a selection | ok (in the model only) | ok | **wrong range**: `ж**ирне**`, `н*ахил*` | ok (our wrapper) |
| Ctrl+K | ok (our handler) | not handled | not handled | ok (our wrapper) |
| Markdown typing `**x**`, `_x_`, `[t](url)` | all three (our code) | `**` and `_` via `textShortcuts`; links not | none: typed signs are escaped to `\*\*` | stays as source by design |
| Ctrl+Z | one character per step (our stack) | grouped, then redo ok | undid far more than the last word | word-sized, redo ok |
| paste HTML from a web page | plain text | **keeps bold and link, drops `<script>` and colour** | plain text | plain text |

### Linux desktop engine: WebKitGTK 2.54.3

`/usr/lib/webkit2gtk-4.1/MiniBrowser` under Xvfb with an injected script
(`probe-webkitgtk.js`). The events were synthetic: `execCommand('insertText')`, programmatic
selection and dispatched `keydown` and `paste`. They exercise each editor's own handlers, not
the engine's native shortcuts or a real IME.

The results match Chromium, with three exceptions:

- C applied bold to the correct range here.
- A missed the first Ctrl+B, probably because the programmatic selection had not reached
  `onSelectionChange` yet. Ctrl+I and Ctrl+K worked.
- A has no paste result, because a dispatched paste does not insert into a `<textarea>`. Ukrainian text
went through all four. Playwright's own WebKit could not start (it needs `libicu74`; the host
has ICU 78).

### Android 15 emulator (google_apis x86_64, Gboard, release APK, adb key events)

| check | A | B | C | D |
|---|---|---|---|---|
| first render | correct | correct | correct | correct, signs visible |
| render after edits | **diverged from the model**: the whole text turned bold while the model said only three ranges were bold | correct | correct | correct |
| toolbar bold on a selection | ok | ok | **no effect** | ok |
| hardware Ctrl+B / I / K | none (`onKeyPress` has no modifiers on Android) | none | none | none |
| Markdown typing `**x**`, `_x_` | ok (our code) | ok (`textShortcuts`) | no | source by design |
| hardware Ctrl+Z | nothing | **undid the text and dropped all formatting** | undid a large chunk | nothing |
| HTML output | n/a | Cyrillic arrives as numeric entities (`&#1055;…`); decode before storing | n/a | n/a |

### Supply chain

- D's `expensify-common` peer pulls a git dependency (`simply-deferred`), which pnpm refuses
  under `blockExoticSubdeps`. Without it the package bundles only if the module is stubbed.
  `expensify-common` also pins React 16 and jQuery.
- C runs a `postinstall` that downloads native assets. pnpm 12 fails the install unless the
  build is approved or `strict-dep-builds` is off.
- B installs 20 exact-pinned `@tiptap/*` 3.31.3 packages and `dompurify` 3.4.17. Its peers
  want `@types/react-dom`, and TipTap's optional menus want `@tiptap/*` 3.35.2.

## Decision

n18 uses **`react-native-enriched-html@1.3.0`** (`EnrichedTextInput`), one per text block, with
these limits:

- The stored form stays the n16 marks. n18 converts marks to the library's HTML subset when a
  block loads, and back when it changes (`onChangeHtml`, numeric entities decoded). HTML is
  never stored or sent.
- `useHtmlNormalizer` is on, so a paste keeps only bold, italic, strikethrough, code and links.
  Links outside the allowed schemes are dropped while converting back to marks.
- Markdown typing uses `textShortcuts` (`**` bold, `_` italic). n18 adds `[text](url)` and
  Ctrl+K on web itself. On Android, hardware Ctrl+B, Ctrl+I, Ctrl+K and Ctrl+Z are not
  supported; the selection toolbar is the way in.
- Undo is the library's on web. On Android, n18 keeps its own undo of the marks model for the
  undo bar, because native undo drops formatting.

The choice rests on behaviour: B was the only option that passed web, WebKitGTK and Android on
rendering, shortcuts or toolbar, Markdown typing, and paste cleanup. A crashes on web and
mis-renders on Android. C applied formatting to the wrong range on web and its toolbar did
nothing on Android. D keeps Markdown signs visible, costs the most on Android, and needs a
stubbed git dependency.

### The two gates

1. **Dependency.** Adding `react-native-enriched-html@1.3.0` (and so `@tiptap/*@3.31.3` and
   `dompurify@3.4.17`) to `@fm/ui` or `apps/notes` needs a human ruling. Nothing was added on
   master.
2. **Size budget.** B costs about +28 KB on Android and +647 KB of web JavaScript against
   11.7 KB and 13.2 KB of room. n18 cannot pass `perf.py check app-notes` without a ruling:
   raise or rebase the notes baseline, or count only the initial web chunk and load the
   editor with `import()`. Even with no dependency at all (option A), our own code took
   12.7 KB on Android, so n18 needs this ruling whichever option ships.

### If the gates refuse

Fall back to option A with no new dependency. The marks model and Markdown typing are cheap and
already work. The costs and risks are known:

- the web needs a `contentEditable` block of our own, because children crash `<textarea>`;
- the Android render divergence must be fixed and covered by a test before it ships;
- undo and paste cleanup become our code on every platform.

## Not tested

- **iOS**: nothing at all.
- **A real Ukrainian keyboard on Android**: `adb shell input text` rejects non-ASCII, and Gboard
  was not switched to a Ukrainian layout. Cyrillic on Android was rendered and preserved, not
  typed. Autocorrect and suggestion-strip replacement were not driven on any platform.
  Contenteditable and textarea report `spellcheck` on. D's Android field showed the English
  spellchecker underlining Ukrainian words.
- **Paste on Android**, and paste from a real clipboard in WebKitGTK (only a synthetic event).
- **Selection across blocks**: every option was a single field. Per-block inputs cannot hold a
  selection across blocks with any of them, so that stays the editor's job (block selection
  mode), not the input's.
- **The real Tauri shell**: WebKitGTK was driven through MiniBrowser, the same engine, not
  through `apps/notes/desktop`. Native engine shortcuts and IME in WebKitGTK were not driven.
- **Long notes, performance and memory**; TalkBack and screen readers; dark mode.
- The rec35 emulator used by another lane was not touched. The Android 36.1 Play image
  (`test-device`) did not stay up here: its system server kept restarting. All Android results
  come from a fresh Android 15 `google_apis` AVD created for this run and deleted afterwards.

## Alternatives

- **C, `react-native-enriched-markdown`** — Markdown in and out would match Markdown typing, but
  it formatted the wrong range on Chromium, had no inline Markdown typing, did nothing from the
  toolbar on Android, adds 512 KB on web, and needs a `postinstall` approval.
- **D, `@expensify/react-native-live-markdown`** — the smallest on web and good on web, but the
  Markdown signs are part of the text, so the n16 offsets would have to be translated on every
  keystroke. It adds `react-native-worklets` (+172 KB on Android), and its peer brings a git
  dependency that pnpm refuses here.
- **A WebView editor (`@10play/tentap-editor`, TipTap in a WebView)** — not prototyped. It would
  duplicate the web engine inside Android and adds `react-native-webview`.

## Consequences

- n18 is blocked on the two gate rulings above. n17's acceptance file,
  `docs/design/notes-editor.md`, points here.
- `@fm/ui/notes` gets a `RichBlockInput` that hides the library and speaks marks, so the choice
  stays reversible behind one component.
- The size budget for notes has to be revisited before any formatting work lands.
