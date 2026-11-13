require("@fm/api/services");
const { AppRegistry, Platform } = require("react-native");
const { runHeadlessCaptureUpload } = require("./components/capture/headless");

if (Platform.OS !== "web") {
  AppRegistry.registerHeadlessTask("CaptureUpload", () => runHeadlessCaptureUpload);
}

require("./components/widgets/register");
require("expo-router/entry");
