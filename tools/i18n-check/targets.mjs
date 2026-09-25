const app = (name) => ({ roots: [`apps/${name}`], catalogs: [`apps/${name}`], needsCatalog: true, kind: "ts" });
const service = (dir) => ({ roots: [dir], catalogs: [dir], needsCatalog: true, kind: "go" });

export const TARGETS = {
  finance: app("finance"),
  home: app("home"),
  notes: app("notes"),
  recipes: app("recipes"),
  storybook: app("storybook"),
  tasks: app("tasks"),
  ui: {
    roots: ["packages/ui/src", "packages/i18n/src"],
    catalogs: ["packages/i18n/src"],
    needsCatalog: true,
    kind: "ts",
  },
  widgets: {
    roots: ["packages/widgets/src"],
    catalogs: ["packages/widgets/src"],
    needsCatalog: false,
    kind: "ts",
    manifests: ["finance", "notes", "recipes", "tasks"].map((n) => `apps/${n}/components/widgets/widgets.json`),
  },
  telegram: service("services/telegram"),
  notifications: service("services/notifications"),
  tui: service("apps/tui"),
  golib: { roots: ["libs/go"], catalogs: ["libs/go"], needsCatalog: false, kind: "go" },
};

export const SHARED_CATALOGS = ["packages/i18n/src"];

export const KEY_CONSUMERS = ["apps", "packages/ui/src", "packages/widgets/src", "packages/i18n/src", "packages/api/src"];

export const LOCALES = ["en", "uk"];

export const PLURAL_FORMS = { en: ["one", "other"], uk: ["one", "few", "many"] };

export const UNTRANSLATED = [
  "family-manager",
  "Commonplace",
  "Telegram",
  "Google Calendar",
  "Google",
  "Android",
  "iOS",
  "Wi-Fi",
  "Bluetooth",
  "English",
  "OK",
  "PIN",
  "UAH",
  "USD",
  "EUR",
];
