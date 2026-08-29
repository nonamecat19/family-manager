const { apiEnv, resolveEndpoints } = require("@fm/config/endpoints.cjs");

const organic = require("@fm/config/organic.preset.cjs").theme.extend.colors;

const widgets = require("./components/widgets/widgets.json").widgets.map(
  ({ id, label, description, sizes }) => ({ name: id, label, description, sizes }),
);

const env = apiEnv();
const serviceUrls = resolveEndpoints(env, ["auth", "family", "notifications", "finance", "recipes", "notes", "tasks"]);
const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? serviceUrls.tasks;

module.exports = {
  expo: {
    name: "Родинні завдання",
    locales: { en: "./locales/en.json", uk: "./locales/uk.json" },
    slug: "fm-tasks",
    scheme: "fmtasks",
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
      ["@fm/widgets", { widgets }],
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      apiEnv: env,
      telegramBot: process.env.EXPO_PUBLIC_TELEGRAM_BOT ?? "",
      googleWebClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? "",
      apiBaseUrl,
      serviceUrls,
    },
    ios: {
      supportsTablet: true,
      bundleIdentifier: "dev.familymanager.tasks",
    },
    android: {
      package: "dev.familymanager.tasks",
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
