const { apiEnv, resolveEndpoints } = require("@fm/config/endpoints.cjs");

const organic = require("@fm/config/organic.preset.cjs").theme.extend.colors;

const widgets = require("./components/widgets/widgets.json").widgets.map(
  ({ id, label, description, sizes }) => ({ name: id, label, description, sizes }),
);

const env = apiEnv();
const serviceUrls = resolveEndpoints(env, ["auth", "family", "notifications", "finance", "capture"]);
const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? serviceUrls.finance;

module.exports = {
  expo: {
    name: "Родинні гроші",
    locales: { en: "./locales/en.json", uk: "./locales/uk.json" },
    slug: "fm-finance",
    scheme: "fmfinance",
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
      "./plugins/withNotificationListener.cjs",
      ["@fm/widgets", { widgets, excludeFromBackup: ["capture_notification_listener.xml"] }],
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      "//": "Endpoints come from EXPO_PUBLIC_API_ENV (default: production). See the top of this file.",
      apiEnv: env,
      telegramBot: process.env.EXPO_PUBLIC_TELEGRAM_BOT ?? "",
      apiBaseUrl,
      serviceUrls,
    },
    ios: {
      supportsTablet: true,
      bundleIdentifier: "dev.familymanager.finance",
    },
    android: {
      package: "dev.familymanager.finance",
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
