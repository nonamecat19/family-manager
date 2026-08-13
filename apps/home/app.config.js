const organic = require("@fm/config/organic.preset.cjs").theme.extend.colors;

module.exports = {
  expo: {
    name: "Family Home",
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
      ["react-native-ble-manager", { neverForLocation: false }],
    ],
    experiments: { typedRoutes: true },
    android: {
      package: "dev.familymanager.home",
      softwareKeyboardLayoutMode: "resize",
      adaptiveIcon: { backgroundColor: organic.accent.DEFAULT },
    },
  },
};
