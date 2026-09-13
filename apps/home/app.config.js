const organic = require("@fm/config/organic.preset.cjs").theme.extend.colors;

module.exports = {
  expo: {
    name: "Родинний дім",
    locales: { en: "./locales/en.json", uk: "./locales/uk.json" },
    slug: "fm-home",
    scheme: "fmhome",
    version: "0.1.0",
    platforms: ["android"],
    orientation: "portrait",
    userInterfaceStyle: "light",
    backgroundColor: organic.bg,
    newArchEnabled: true,
    plugins: [
      "expo-router",
      "expo-secure-store",
      ["expo-localization", { supportedLocales: ["uk", "en"] }],
      ["react-native-ble-manager", { neverForLocation: false }],
    ],
    experiments: { typedRoutes: true },
    android: {
      package: "dev.familymanager.home",
      softwareKeyboardLayoutMode: "resize",
      adaptiveIcon: { backgroundColor: organic.launcher },
    },
  },
};
