const { apiEnv, resolveEndpoints } = require("@fm/config/endpoints.cjs");

const organic = require("@fm/config/organic.preset.cjs").theme.extend.colors;

const widgets = require("./components/widgets/widgets.json").widgets.map(
  ({ id, label, description, sizes }) => ({ name: id, label, description, sizes }),
);

const env = apiEnv();
const serviceUrls = resolveEndpoints(env, ["auth", "family", "notifications", "recipes"]);
const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL ?? serviceUrls.recipes;

module.exports = {
  expo: {
    name: "Родинні рецепти",
    locales: { en: "./locales/en.json", uk: "./locales/uk.json" },
    slug: "fm-recipes",
    scheme: "fmrecipes",
    version: "0.1.0",
    orientation: "portrait",
    icon: "./assets/icon.png",
    userInterfaceStyle: "light",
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
          photosPermission: "Family Recipes uses your photo library to attach a photo to a recipe.",
        },
      ],
      ["@fm/widgets", { widgets }],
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
      bundleIdentifier: "dev.familymanager.recipes",
    },
    android: {
      package: "dev.familymanager.recipes",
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
