package dev.familymanager.widgets

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FmWidgetStoreModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FmWidgetStore")

    Function("read") { key: String ->
      preferences().getString(key, null)
    }

    Function("write") { key: String, value: String ->
      preferences().edit().putString(key, value).apply()
    }

    Function("remove") { key: String ->
      preferences().edit().remove(key).apply()
    }

    Function("removeByPrefix") { prefix: String ->
      val prefs = preferences()
      val editor = prefs.edit()
      prefs.all.keys.filter { it.startsWith(prefix) }.forEach { editor.remove(it) }
      editor.apply()
    }

    Function("reload") {
      Unit
    }
  }

  private fun preferences() = requireNotNull(appContext.reactContext)
    .getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)

  companion object {
    private const val PREFERENCES_NAME = "fm_widgets"
  }
}
