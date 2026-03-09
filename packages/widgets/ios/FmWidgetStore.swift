import ExpoModulesCore
import Foundation
#if canImport(WidgetKit)
import WidgetKit
#endif

public class FmWidgetStoreModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FmWidgetStore")

    Function("read") { (key: String) -> String? in
      return FmWidgetStoreModule.defaults().string(forKey: key)
    }

    Function("write") { (key: String, value: String) in
      FmWidgetStoreModule.defaults().set(value, forKey: key)
    }

    Function("remove") { (key: String) in
      FmWidgetStoreModule.defaults().removeObject(forKey: key)
    }

    Function("removeByPrefix") { (prefix: String) in
      let defaults = FmWidgetStoreModule.defaults()
      for key in defaults.dictionaryRepresentation().keys where key.hasPrefix(prefix) {
        defaults.removeObject(forKey: key)
      }
    }

    Function("reload") {
      FmWidgetStoreModule.reloadTimelines()
    }
  }

  static func appGroup() -> String? {
    return Bundle.main.object(forInfoDictionaryKey: "FMWidgetAppGroup") as? String
  }

  static func defaults() -> UserDefaults {
    if let group = appGroup(), let shared = UserDefaults(suiteName: group) {
      return shared
    }
    return UserDefaults.standard
  }

  static func reloadTimelines() {
    #if canImport(WidgetKit)
    if #available(iOS 14.0, *) {
      WidgetCenter.shared.reloadAllTimelines()
    }
    #endif
  }
}
