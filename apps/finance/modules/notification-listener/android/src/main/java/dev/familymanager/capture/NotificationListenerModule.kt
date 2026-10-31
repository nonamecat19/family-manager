package dev.familymanager.capture

import android.content.Context
import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NotificationListenerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NotificationListener")

    AsyncFunction("getAccessStatus") {
      val context = requireNotNull(appContext.reactContext)
      val enabledListeners = Settings.Secure.getString(
        context.contentResolver,
        "enabled_notification_listeners",
      )
      val component = "${context.packageName}/${CaptureListenerService::class.java.name}"
      enabledListeners?.split(":")?.any { it.equals(component, ignoreCase = true) } ?: false
    }

    AsyncFunction("openNotificationAccessSettings") {
      val context = requireNotNull(appContext.reactContext)
      context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      })
    }

    AsyncFunction("getInstalledApps") {
      val context = requireNotNull(appContext.reactContext)
      val launcherIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
      @Suppress("DEPRECATION")
      context.packageManager.queryIntentActivities(launcherIntent, 0)
        .asSequence()
        .map { it.activityInfo }
        .distinctBy { it.packageName }
        .map { activity ->
          mapOf(
            "packageName" to activity.packageName,
            "label" to context.packageManager.getApplicationLabel(activity.applicationInfo).toString(),
          )
        }
        .sortedBy { it["label"] as String }
        .toList()
    }

    AsyncFunction("getSettings") {
      val context = requireNotNull(appContext.reactContext)
      val preferences = context.getSharedPreferences(
        CaptureListenerService.PREFERENCES_NAME,
        Context.MODE_PRIVATE,
      )
      mapOf(
        "enabled" to preferences.getBoolean(CaptureListenerService.KEY_ENABLED, false),
        "allowedPackages" to preferences.getStringSet(
          CaptureListenerService.KEY_ALLOWED_PACKAGES,
          emptySet(),
        ).orEmpty().toList(),
      )
    }

    AsyncFunction("updateSettings") { enabled: Boolean, allowedPackages: List<String> ->
      val context = requireNotNull(appContext.reactContext)
      context.getSharedPreferences(
        CaptureListenerService.PREFERENCES_NAME,
        Context.MODE_PRIVATE,
      ).edit()
        .putBoolean(CaptureListenerService.KEY_ENABLED, enabled)
        .putStringSet(CaptureListenerService.KEY_ALLOWED_PACKAGES, allowedPackages.toSet())
        .apply()
    }

    AsyncFunction("drainQueue") { limit: Int ->
      CaptureQueue(requireNotNull(appContext.reactContext)).peek(limit).map { item ->
        mapOf(
          "key" to item.key,
          "packageName" to item.packageName,
          "title" to item.title,
          "text" to item.text,
          "postedAt" to item.postedAt,
        )
      }
    }

    AsyncFunction("acknowledge") { keys: List<String> ->
      CaptureQueue(requireNotNull(appContext.reactContext)).acknowledge(keys.toSet())
    }
  }
}
