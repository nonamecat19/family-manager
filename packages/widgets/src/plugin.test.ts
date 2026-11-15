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
  assert.equal("maxResizeWidth" in widget, false);
  assert.equal(widget.maxResizeHeight, "110dp");
  assert.equal(widget.targetCellWidth, 2);
  assert.equal(widget.targetCellHeight, 2);
  assert.equal(widget.resizeMode, "horizontal");
  assert.equal(widget.updatePeriodMillis, 0);
});

test("a widget resizable up to 4x4 is capped by the launcher grid, not by 70dp cells", () => {
  const widget = withWidgets.androidWidget({
    name: "TasksList",
    sizes: ["2x1", "2x2", "4x1", "4x2", "4x3", "4x4"],
  });
  assert.equal(widget.minWidth, "110dp");
  assert.equal(widget.minHeight, "40dp");
  assert.equal(widget.targetCellWidth, 2);
  assert.equal(widget.targetCellHeight, 1);
  assert.equal("maxResizeWidth" in widget, false);
  assert.equal("maxResizeHeight" in widget, false);
  assert.equal(widget.resizeMode, "horizontal|vertical");
});

test("a widget narrower than the grid keeps its resize cap", () => {
  const widget = withWidgets.androidWidget({ name: "Small", sizes: ["2x1", "3x2"] });
  assert.equal(widget.maxResizeWidth, "180dp");
  assert.equal(widget.maxResizeHeight, "110dp");
});

const DECLARED_WIDGETS: Record<string, readonly string[]> = {
  FinanceQuickAdd: ["4x1", "4x2"],
  FinanceMonth: ["2x2", "4x2"],
  FinanceCategory: ["2x1", "2x2"],
  FinanceBudgets: ["4x2", "4x3"],
  FinanceRecent: ["4x2", "4x3"],
  FinanceAccounts: ["2x2", "4x2"],
  NotesRecent: ["4x2", "4x3"],
  NotesStarred: ["4x2", "4x3"],
  NotesChecklist: ["4x2", "4x3"],
  NotesNew: ["2x1", "4x1"],
  RecipesToday: ["4x2", "4x3", "2x2"],
  RecipesBasket: ["4x2", "4x3", "2x2"],
  TasksToday: ["4x2", "4x3", "2x2"],
  TasksBirthdays: ["4x2", "2x2"],
};

test("declared widgets keep their picker size and drop only the width cap at four columns", () => {
  const picker: Record<string, [string, string, string]> = {
    FinanceQuickAdd: ["250dp", "40dp", "110dp"],
    FinanceMonth: ["110dp", "110dp", "110dp"],
    FinanceCategory: ["110dp", "40dp", "110dp"],
    FinanceBudgets: ["250dp", "110dp", "180dp"],
    FinanceRecent: ["250dp", "110dp", "180dp"],
    FinanceAccounts: ["110dp", "110dp", "110dp"],
    NotesRecent: ["250dp", "110dp", "180dp"],
    NotesStarred: ["250dp", "110dp", "180dp"],
    NotesChecklist: ["250dp", "110dp", "180dp"],
    NotesNew: ["110dp", "40dp", "40dp"],
    RecipesToday: ["110dp", "110dp", "180dp"],
    RecipesBasket: ["110dp", "110dp", "180dp"],
    TasksToday: ["110dp", "110dp", "180dp"],
    TasksBirthdays: ["110dp", "110dp", "110dp"],
  };
  for (const [name, sizes] of Object.entries(DECLARED_WIDGETS)) {
    const widget = withWidgets.androidWidget({ name, sizes });
    const [minWidth, minHeight, maxResizeHeight] = picker[name] ?? [];
    assert.equal(widget.minWidth, minWidth, name);
    assert.equal(widget.minHeight, minHeight, name);
    assert.equal(widget.maxResizeHeight, maxResizeHeight, name);
    assert.equal("maxResizeWidth" in widget, sizes.every((size) => !size.startsWith("4")), name);
  }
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

test("backup rules keep widget snapshots and secure storage out of cloud backup and device transfer", () => {
  const legacy = withWidgets.backupRulesXml(["capture_notification_listener.xml"]);
  assert.match(legacy, /<full-backup-content>/);
  assert.match(legacy, /<include domain="sharedpref" path="\."\/>/);
  for (const name of ["SecureStore", "SecureStore.xml", "fm_widgets.xml", "capture_notification_listener.xml"]) {
    assert.ok(legacy.includes(`<exclude domain="sharedpref" path="${name}"/>`), `${name} is not excluded`);
  }
  const modern = withWidgets.dataExtractionRulesXml([]);
  for (const section of ["cloud-backup", "device-transfer"]) {
    const body = modern.split(`<${section}>`)[1]?.split(`</${section}>`)[0] ?? "";
    assert.match(body, /<include domain="sharedpref" path="\."\/>/, section);
    assert.match(body, /<exclude domain="sharedpref" path="fm_widgets\.xml"\/>/, section);
    assert.match(body, /<exclude domain="sharedpref" path="SecureStore"\/>/, section);
  }
  assert.throws(() => withWidgets.backupRulesXml(["../x"]));
});

test("the manifest points at the widget backup rules even after secure store set its own", () => {
  const manifest = {
    manifest: {
      application: [
        {
          $: {
            "android:name": ".MainApplication",
            "android:fullBackupContent": "@xml/secure_store_backup_rules",
            "android:dataExtractionRules": "@xml/secure_store_data_extraction_rules",
          },
        },
      ],
    },
  };
  const out = withWidgets.applyBackupRules(manifest);
  const app = out.manifest.application[0].$;
  assert.equal(app["android:fullBackupContent"], "@xml/fm_backup_rules");
  assert.equal(app["android:dataExtractionRules"], "@xml/fm_data_extraction_rules");
  assert.equal(app["android:name"], ".MainApplication");
});
