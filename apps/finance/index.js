const { AppRegistry } = require("react-native");
const { runHeadlessCaptureUpload } = require("./components/capture/headless");

AppRegistry.registerHeadlessTask("CaptureUpload", () => runHeadlessCaptureUpload);

require("expo-router/entry");
