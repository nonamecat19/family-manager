const organic = require("@fm/config/organic.preset.cjs").theme.extend.colors;

module.exports = {
  expo: {
    name: "FM Storybook",
    locales: { en: "./locales/en.json", uk: "./locales/uk.json" },
    slug: "fm-storybook",
    version: "0.1.0",
    platforms: ["android"],
    orientation: "portrait",
    userInterfaceStyle: "light",
    backgroundColor: organic.bg,
    newArchEnabled: true,
    plugins: ["expo-secure-store", ["expo-localization", { supportedLocales: ["uk", "en"] }]],
    android: {
      package: "dev.familymanager.storybook",
      adaptiveIcon: { backgroundColor: organic.launcher },
    },
  },
};
