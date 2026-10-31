package dev.familymanager.capture

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

class CaptureListenerService : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification) {
    val preferences = getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)
    if (!preferences.getBoolean(KEY_ENABLED, false)) return
    val allowedPackages = preferences.getStringSet(KEY_ALLOWED_PACKAGES, emptySet()).orEmpty()
    if (sbn.packageName !in allowedPackages) return

    val extras = sbn.notification.extras
    val title = truncateCodePoints(extras.getCharSequence("android.title")?.toString().orEmpty(), MAX_TITLE_CODE_POINTS)
    val text = truncateCodePoints(extras.getCharSequence("android.text")?.toString().orEmpty(), MAX_TEXT_CODE_POINTS)
    val notificationKey = CaptureQueue.notificationKey(sbn.key, sbn.postTime)
    runCatching {
      CaptureQueue(applicationContext).enqueue(CaptureQueueItem(
        key = notificationKey,
        packageName = sbn.packageName,
        title = title,
        text = text,
        postedAt = sbn.postTime,
      ))
      triggerUploader()
    }
  }

  private fun triggerUploader() {
    val intent = Intent().setComponent(ComponentName(
      packageName,
      UPLOADER_SERVICE_CLASS,
    ))
    runCatching { startService(intent) }
  }

  private fun truncateCodePoints(value: String, limit: Int): String {
    val codePoints = value.codePoints().limit(limit.toLong()).toArray()
    return String(codePoints, 0, codePoints.size)
  }

  companion object {
    const val PREFERENCES_NAME = "capture_notification_listener"
    const val KEY_ENABLED = "capture_enabled"
    const val KEY_ALLOWED_PACKAGES = "allowed_packages"
    private const val MAX_TITLE_CODE_POINTS = 256
    private const val MAX_TEXT_CODE_POINTS = 2048
    private const val UPLOADER_SERVICE_CLASS = "dev.familymanager.capture.CaptureHeadlessService"
  }
}
