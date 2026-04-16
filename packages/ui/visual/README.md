# @fm/ui visual regression

`just ui-visual` builds Storybook and, inside the digest-pinned Playwright container
(`container.sh`), screenshots every story in `storybook-static/index.json`. Each story is recorded in
the light and dark scheme at the phone (390 px) and desktop (1240 px) width, full page, into
`__screenshots__/<story-id>-<scheme>-<size>.png`. `tools/ui-stories/screenshot-budget.mjs` then
checks that the files match the story set, that none is over 300 KiB and that all fit in 25 MiB.

## How a screenshot is compared

1. `toHaveScreenshot` decodes both PNGs and compares pixels with `threshold: 0` and
   `maxDiffPixels: 0`. Its comparator skips pixels it judges to be anti-aliasing.
2. The spec then decodes a second screenshot and the recorded file and requires every RGBA byte
   to be equal, so thin edges that step 1 skips still fail.

Neither step compares file bytes, so how a PNG is encoded does not matter, only its pixels.

## Recording and optimized PNGs

- `just ui-visual --update-snapshots=all` re-records. In update mode the spec re-encodes each
  recorded file with `tools/ui-stories/png.mjs` (palette when the image has 256 colours or fewer,
  best filter and zlib level 9) and keeps the result only if it is smaller and decodes to the
  same pixels.
- `just ui-visual-optimize` does the same for every file already in `__screenshots__`, inside
  the same container, so the bytes match what an update run writes. Run it on screenshots that
  were recorded before the optimizer existed or copied in from another branch. It is lossless and
  idempotent.

## Skipping a variant that adds nothing

A story can opt out of a scheme or a width with tags. The tags are in `index.json`, so the spec and
the budget check agree on the expected files:

```ts
export const Chart: Story = { tags: ["visual-only-light"] };
export const Sheet: Story = { tags: ["visual-only-phone"] };
```

| Tag | Records |
| --- | --- |
| `visual-only-light` / `visual-only-dark` | that scheme only |
| `visual-only-phone` / `visual-only-desktop` | that width only |

Tags combine: `["visual-only-dark", "visual-only-desktop"]` records one file. Tags on the meta
(`export default`) apply to every story in the file.

Use a tag only when the skipped variant is pixel-identical to a kept one, and prove it by
decoding both before you add it (record without the tag, then compare the decoded RGBA of the two
files). Never use it to hide a difference, to save room on a variant that renders differently, or
together with a change to what the story renders. After adding a tag, delete the skipped files;
the budget check reports them as orphans otherwise.

Phone and desktop images always differ in width, so a width tag can never pass that proof on its
own. Using one needs a recorded decision (E31) that the other width checks nothing new.

On the first pass (2026-12-10) all 1376 light/dark and phone/desktop pairs of the 344 stories
were decoded and none was pixel-identical, so no existing story carries a tag.
