const { apiEnv, resolveEndpoints } = require("@fm/config/endpoints.cjs");

const organic = require("@fm/config/organic.preset.cjs").theme.extend.colors;

const widgets = require("./components/widgets/widgets.json").widgets.map(
  ({ id, label, description, sizes }) => ({ name: id, label, description, sizes }),
);

const env = apiEnv();
const serviceUrls = resolveEndpoints(env, ["auth", "family", "notifications", "notes", "tasks"]);
const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? serviceUrls.notes;

module.exports = {
  expo: {
    name: "Commonplace",
    locales: { en: "./locales/en.json", uk: "./locales/uk.json" },
    slug: "fm-notes",
    scheme: "fmnotes",
    version: "0.1.0",
    orientation: "portrait",
    icon: "./assets/icon.png",
    userInterfaceStyle: "light",
    backgroundColor: organic.bg,
    newArchEnabled: true,
    plugins: [
      ...(env === "production" ? [] : [require("@fm/config/cleartext.plugin.cjs")]),
      "expo-router",
      "expo-secure-store",
      ["expo-localization", { supportedLocales: ["uk", "en"] }],
      "expo-notifications",
      [
        "expo-image-picker",
        {
          photosPermission: "Family Notes uses your photo library to add a photo to a note.",
          cameraPermission: "Family Notes uses the camera to add a photo to a note.",
          microphonePermission: false,
        },
      ],
      ["@fm/widgets", { widgets }],
      "./plugins/share-intent/index.cjs",
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      apiEnv: env,
      telegramBot: process.env.EXPO_PUBLIC_TELEGRAM_BOT ?? "",
      nativeRichText: process.env.EXPO_PUBLIC_NOTES_NATIVE_RICH_TEXT === "1",
      apiBaseUrl,
      serviceUrls,
    },
    ios: {
      supportsTablet: true,
      bundleIdentifier: "dev.familymanager.notes",
    },
    android: {
      package: "dev.familymanager.notes",
      adaptiveIcon: {
        foregroundImage: "./assets/adaptive-icon.png",
        backgroundColor: organic.launcher,
      },
    },
    web: {
      bundler: "metro",
      output: "static",
      favicon: "./assets/favicon.png",
    },
  },
};
