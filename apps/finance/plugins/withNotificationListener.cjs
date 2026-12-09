const { withAndroidManifest } = require("@expo/config-plugins");

const QUERY_ALL_PACKAGES = "android.permission.QUERY_ALL_PACKAGES";
const HEADLESS_SERVICE = "dev.familymanager.capture.CaptureHeadlessService";

function withNotificationListener(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    const permissions = manifest["uses-permission"] ?? [];
    if (!permissions.some((permission) => permission.$["android:name"] === QUERY_ALL_PACKAGES)) {
      permissions.push({ $: { "android:name": QUERY_ALL_PACKAGES } });
    }
    manifest["uses-permission"] = permissions;

    const application = manifest.application[0];
    const services = application.service ?? [];
    if (!services.some((service) => service.$["android:name"] === HEADLESS_SERVICE)) {
      services.push({
        $: {
          "android:name": HEADLESS_SERVICE,
          "android:exported": "false",
        },
      });
    }
    application.service = services;

    return modConfig;
  });
}

module.exports = withNotificationListener;
