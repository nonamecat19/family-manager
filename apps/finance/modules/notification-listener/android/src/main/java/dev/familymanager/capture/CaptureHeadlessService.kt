package dev.familymanager.capture

import android.content.Intent
import com.facebook.react.bridge.Arguments
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.jstasks.HeadlessJsTaskConfig

class CaptureHeadlessService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig {
    val data = Arguments.createMap()
    intent?.extras?.keySet()?.forEach { key ->
      when (val value = intent.extras?.get(key)) {
        is String -> data.putString(key, value)
        is Int -> data.putInt(key, value)
        is Long -> data.putDouble(key, value.toDouble())
        is Double -> data.putDouble(key, value)
        is Boolean -> data.putBoolean(key, value)
      }
    }
    return HeadlessJsTaskConfig(TASK_NAME, data, TASK_TIMEOUT_MS, false)
  }

  companion object {
    private const val TASK_NAME = "CaptureUpload"
    private const val TASK_TIMEOUT_MS = 60_000L
  }
}
