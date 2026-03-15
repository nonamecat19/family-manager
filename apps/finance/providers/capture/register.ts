import { AppRegistry, Platform } from "react-native";

import { runHeadlessCaptureUpload } from "./headless.ts";

if (Platform.OS !== "web") {
  AppRegistry.registerHeadlessTask("CaptureUpload", () => runHeadlessCaptureUpload);
}
