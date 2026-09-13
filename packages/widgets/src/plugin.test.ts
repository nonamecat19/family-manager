import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath, URL } from "node:url";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const withWidgets = require("../plugin/withWidgets.cjs");
const projectRoot = fileURLToPath(new URL("../../../apps/finance", import.meta.url));

type BaseConfig = {
  name: string;
  slug: string;
  ios: { bundleIdentifier: string; entitlements?: Record<string, string[]> };
  android: { package: string };
  _internal: { projectRoot: string };
};

function baseConfig(): BaseConfig {
  return {
    name: "Family Money",
    slug: "fm-finance",
    ios: { bundleIdentifier: "dev.familymanager.finance" },
    android: { package: "dev.familymanager.finance" },
    _internal: { projectRoot },
  };
}

test("android widget sizes become picker dimensions and resize mode", () => {
  const widget = withWidgets.androidWidget({
    name: "FinanceMonth",
    label: "Month",
    description: "Spending this month",
    sizes: ["2x2", "4x2"],
  });
  assert.equal(widget.minWidth, "110dp");
  assert.equal(widget.minHeight, "110dp");
  assert.equal(widget.maxResizeWidth, "250dp");
  assert.equal(widget.maxResizeHeight, "110dp");
  assert.equal(widget.targetCellWidth, 2);
  assert.equal(widget.targetCellHeight, 2);
  assert.equal(widget.resizeMode, "horizontal");
  assert.equal(widget.updatePeriodMillis, 0);
});

test("a fixed-size widget is not resizable and bad sizes throw", () => {
  const widget = withWidgets.androidWidget({
    name: "A",
    sizes: ["4x1"],
  });
  assert.equal(widget.resizeMode, "none");
  assert.equal(widget.label, "A");
  assert.throws(() => withWidgets.androidWidget({ name: "B", sizes: ["wide"] }));
  assert.throws(() => withWidgets.androidWidget({ name: "C", sizes: [] }));
});

test("the App Group derives from the bundle identifier", () => {
  assert.equal(
    withWidgets.appGroupFor(baseConfig()),
    "group.dev.familymanager.finance",
  );
  assert.throws(() => withWidgets.appGroupFor({ ios: {} }));
});

test("shared group adds entitlements, the info key and the extra entry", () => {
  const config = withWidgets.withSharedGroup(baseConfig());
  const group = "group.dev.familymanager.finance";
  assert.deepEqual(config.ios.entitlements["com.apple.security.application-groups"], [group]);
  assert.deepEqual(config.ios.entitlements["keychain-access-groups"], [
    "$(AppIdentifierPrefix)dev.familymanager.finance",
    `$(AppIdentifierPrefix)${group}`,
  ]);
  assert.equal(config.ios.infoPlist.FMWidgetAppGroup, group);
  assert.equal(config.ios.infoPlist.FMKeychainPrefix, "$(AppIdentifierPrefix)");
  assert.equal(
    config.ios.infoPlist.FMKeychainLegacyGroup,
    "$(AppIdentifierPrefix)dev.familymanager.finance",
  );
  assert.equal(config.extra.widgets.appGroup, group);
});

test("shared group keeps existing entitlements and is idempotent", () => {
  const base = baseConfig();
  base.ios.entitlements = {
    "com.apple.security.application-groups": ["group.other"],
  };
  const once = withWidgets.withSharedGroup(base);
  const twice = withWidgets.withSharedGroup(once);
  assert.deepEqual(twice.ios.entitlements["com.apple.security.application-groups"], [
    "group.other",
    "group.dev.familymanager.finance",
  ]);
});

test("the composed plugin returns a config carrying the app group and widgets", () => {
  const config = withWidgets(baseConfig(), {
    widgets: [
      { name: "FinanceMonth", sizes: ["2x2"], description: "Month" },
    ],
  });
  assert.equal(config.extra.widgets.appGroup, "group.dev.familymanager.finance");
  assert.equal(typeof config.mods, "object");
  assert.throws(() => withWidgets(baseConfig(), { widgets: [] }));
});

test("a localized widget points the label at a string resource and keeps Ukrainian as the default", () => {
  const widget = {
    name: "FinanceMonth",
    sizes: ["2x2"],
    label: { en: "Month", uk: "Місяць" },
    description: { en: "This month's total", uk: "Підсумок місяця" },
  };
  const android = withWidgets.androidWidget(widget);
  assert.equal(android.label, "@string/widget_financemonth_label");
  assert.equal(android.description, "Підсумок місяця");
  assert.deepEqual(withWidgets.localizedStrings([widget], "en"), [
    ["widget_financemonth_label", "Month"],
    ["widget_financemonth_description", "This month's total"],
  ]);
  const file = withWidgets.stringsFile(withWidgets.localizedStrings([widget], "en"));
  assert.match(file, /<string name="widget_financemonth_description">This month\\'s total<\/string>/);
});
