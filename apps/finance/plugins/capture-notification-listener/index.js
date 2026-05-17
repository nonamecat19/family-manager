const { withAndroidManifest } = require("@expo/config-plugins");

const NOTIFICATION_LISTENER_SERVICE = `
    <service
      android:name="dev.familymanager.finance.capture.CaptureNotificationListenerService"
      android:label="@string/capture_notification_listener_label"
      android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE"
      android:exported="true">
      <intent-filter>
        <action android:name="android.service.notification.NotificationListenerService" />
      </intent-filter>
    </service>`;

const HEADLESS_TASK_SERVICE = `
    <service
      android:name="dev.familymanager.finance.capture.CaptureHeadlessTaskService"
      android:exported="false" />`;

const PERMISSIONS = [
  "android.permission.BIND_NOTIFICATION_LISTENER_SERVICE",
];

function withCaptureNotificationListener(config) {
  return withAndroidManifest(config, (config) => {
    let manifest = config.modResults;

    // Add permissions
    if (!manifest.manifest["uses-permission"]) {
      manifest.manifest["uses-permission"] = [];
    }
    const existingPermissions = manifest.manifest["uses-permission"].map(
      (p) => p.$["android:name"]
    );
    PERMISSIONS.forEach((permission) => {
      if (!existingPermissions.includes(permission)) {
        manifest.manifest["uses-permission"].push({
          $: {
            "android:name": permission,
          },
        });
      }
    });

    // Add services to application
    const application = manifest.manifest.application[0];
    if (!application.service) {
      application.service = [];
    }

    // Add notification listener service
    const hasNotificationListener = application.service.some(
      (s) => s.$["android:name"] === "dev.familymanager.finance.capture.CaptureNotificationListenerService"
    );
    if (!hasNotificationListener) {
      const serviceXml = NOTIFICATION_LISTENER_SERVICE;
      const serviceElement = parseXmlElement(serviceXml);
      application.service.push(serviceElement);
    }

    // Add headless task service
    const hasHeadlessTask = application.service.some(
      (s) => s.$["android:name"] === "dev.familymanager.finance.capture.CaptureHeadlessTaskService"
    );
    if (!hasHeadlessTask) {
      const serviceXml = HEADLESS_TASK_SERVICE;
      const serviceElement = parseXmlElement(serviceXml);
      application.service.push(serviceElement);
    }

    return config;
  });
}

function parseXmlElement(xmlString) {
  const { DOMParser } = require("xmldom");
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<root>${xmlString}</root>`, "text/xml");
  return convertDomElementToConfigPluginFormat(doc.documentElement.firstChild);
}

function convertDomElementToConfigPluginFormat(element) {
  if (!element || element.nodeType !== 1) return null;
  
  const result = { $: {} };
  
  // Attributes
  if (element.attributes) {
    for (let i = 0; i < element.attributes.length; i++) {
      const attr = element.attributes.item(i);
      result.$[attr.name] = attr.value;
    }
  }
  
  // Children
  if (element.childNodes && element.childNodes.length > 0) {
    for (let i = 0; i < element.childNodes.length; i++) {
      const child = element.childNodes.item(i);
      if (child.nodeType === 1) { // ELEMENT_NODE
        const childName = child.tagName;
        const childElement = convertDomElementToConfigPluginFormat(child);
        if (childElement) {
          if (!result[childName]) {
            result[childName] = [];
          }
          result[childName].push(childElement);
        }
      }
    }
  }
  
  return result;
}

module.exports = { withCaptureNotificationListener };