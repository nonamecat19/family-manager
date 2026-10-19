import { describe, expect, it } from "vitest";

import { pageTitle, titleKeyFor, type TitleRoute } from "./documentTitle.ts";

const routes: readonly TitleRoute[] = [
  [/^\/$/, "home"],
  [/^\/note\/[^/]+$/, "note"],
  [/^\/capture\/settings$/, "captureSettings"],
  [/^\/login$/, "login"],
];

describe("document title", () => {
  it("picks the first route that matches the pathname", () => {
    expect(titleKeyFor("/", routes)).toBe("home");
    expect(titleKeyFor("/note/abc", routes)).toBe("note");
    expect(titleKeyFor("/capture/settings", routes)).toBe("captureSettings");
  });

  it("ignores a trailing slash, a query and a hash", () => {
    expect(titleKeyFor("/login/", routes)).toBe("login");
    expect(titleKeyFor("/note/abc?mode=edit", routes)).toBe("note");
    expect(titleKeyFor("/note/abc#top", routes)).toBe("note");
  });

  it("has no screen title for an unknown pathname", () => {
    expect(titleKeyFor("/nowhere", routes)).toBeNull();
    expect(titleKeyFor("/note/abc/more", routes)).toBeNull();
  });

  it("names the screen, then the app", () => {
    expect(pageTitle("Transactions", "Family Money")).toBe("Transactions · Family Money");
    expect(pageTitle(null, "Family Money")).toBe("Family Money");
    expect(pageTitle("Family Money", "Family Money")).toBe("Family Money");
  });
});
