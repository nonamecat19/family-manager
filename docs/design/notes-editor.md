# Notes editor: rich text input

The n17 prototype compared four ways to edit bold, italic and links inside a block on
Android, the web export and WebKitGTK. The decision, measured sizes, observations and what was
not tested are in [ADR 0025](../adr/0025-notes-rich-text-input.md).

In short:

- n18 uses `react-native-enriched-html@1.3.0`, one input per block, wrapped in a
  `RichBlockInput` in `@fm/ui/notes` that reads and writes the n16 marks.
- Two human rulings come first: the new dependency, and the notes size budget. Only about 11.7 KB
  (Android) and 13.2 KB (web) of room is left; the library adds about 28 KB and 647 KB.
- If either ruling is refused, n18 falls back to our own marks model on a plain `TextInput`,
  with a `contentEditable` block of our own on web.
