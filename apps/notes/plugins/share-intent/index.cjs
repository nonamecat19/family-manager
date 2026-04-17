const fs = require("node:fs");
const path = require("node:path");
const { AndroidConfig, withAndroidManifest, withDangerousMod, withMainActivity } = require("expo/config-plugins");

const FILTERS = [
  { action: "android.intent.action.SEND", type: "text/plain" },
  { action: "android.intent.action.SEND", type: "image/*" },
  { action: "android.intent.action.SEND_MULTIPLE", type: "image/*" },
];

const SOURCE = path.join(__dirname, "ShareInbox.kt");
const ON_CREATE = "super.onCreate(null)";
const ACCEPT_ON_CREATE = "ShareInbox.accept(this, intent, savedInstanceState != null)";
const ON_NEW_INTENT = [
  "  override fun onNewIntent(intent: Intent) {",
  "    super.onNewIntent(intent)",
  "    ShareInbox.accept(this, intent, false)",
  "  }",
  "",
].join("\n");

function sameFilter(filter, { action, type }) {
  return (
    filter.action?.some((item) => item.$?.["android:name"] === action) &&
    filter.data?.some((item) => item.$?.["android:mimeType"] === type)
  );
}

function withShareFilters(config) {
  return withAndroidManifest(config, (mod) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults);
    const filters = activity["intent-filter"] ?? [];
    for (const wanted of FILTERS) {
      if (filters.some((filter) => sameFilter(filter, wanted))) continue;
      filters.push({
        action: [{ $: { "android:name": wanted.action } }],
        category: [{ $: { "android:name": "android.intent.category.DEFAULT" } }],
        data: [{ $: { "android:mimeType": wanted.type } }],
      });
    }
    activity["intent-filter"] = filters;
    return mod;
  });
}

function withShareActivity(config) {
  return withMainActivity(config, (mod) => {
    if (mod.modResults.language !== "kt") throw new Error("share-intent: MainActivity must be Kotlin");
    let source = mod.modResults.contents;
    if (source.includes("ShareInbox.accept")) return mod;
    if (!source.includes(ON_CREATE)) throw new Error("share-intent: MainActivity.onCreate has an unexpected shape");
    if (source.includes("fun onNewIntent")) throw new Error("share-intent: MainActivity already overrides onNewIntent");
    const anchor = "  override fun getMainComponentName()";
    if (!source.includes(anchor)) throw new Error("share-intent: MainActivity has no getMainComponentName");
    if (!source.includes("import android.content.Intent")) {
      source = source.replace("import android.os.Bundle", "import android.content.Intent\nimport android.os.Bundle");
    }
    source = source.replace(ON_CREATE, `${ON_CREATE}\n    ${ACCEPT_ON_CREATE}`);
    source = source.replace(anchor, `${ON_NEW_INTENT}\n${anchor}`);
    mod.modResults.contents = source;
    return mod;
  });
}

function withShareSource(config) {
  return withDangerousMod(config, [
    "android",
    async (mod) => {
      const name = mod.android?.package;
      if (!name) throw new Error("share-intent: android.package is not set");
      const folder = path.join(mod.modRequest.platformProjectRoot, "app/src/main/java", ...name.split("."));
      fs.mkdirSync(folder, { recursive: true });
      const source = fs.readFileSync(SOURCE, "utf8").replace(/^package .*$/m, `package ${name}`);
      fs.writeFileSync(path.join(folder, "ShareInbox.kt"), source);
      return mod;
    },
  ]);
}

module.exports = function withShareIntent(config) {
  return withShareSource(withShareActivity(withShareFilters(config)));
};
