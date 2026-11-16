# Native changes in the 0008 v14 upgrades, 2026-12-08

Commits `b8cec40d` (google-signin) and `3df26955` (ble-manager) describe the JavaScript API only.
Both upgrades also change native code. The points below come from a diff of the installed packages
against the published tarballs of the previous versions. None was tried on a device, and no iOS
build was made.

## `@react-native-google-signin/google-signin` 15.0.0 to 17.0.0 (tasks)

- iOS: the `GoogleSignIn` pod requirement goes from `~> 8.0` to exactly `10.1.0`. The package notes
  that GoogleSignIn 10 needs iOS 15 or newer.
- iOS: Swift Package Manager is a new opt-in (`iosDependencyManager`). CocoaPods stays the default.
- iOS: the Expo adapter pod now also depends on `GoogleUtilities/Environment`,
  `GoogleUtilities/UserDefaults` and `RecaptchaInterop`.
- iOS: signing in or adding scopes without a presenting view controller rejects with
  `NULL_PRESENTER`.
- Android: the default `play-services-auth` goes from 21.3.0 to 21.4.0. The repo does not override
  `googlePlayServicesAuthVersion`.
- Android: a missing activity rejects with `NULL_PRESENTER` instead of `RNGoogleSignin`.
- Android: the Kotlin Gradle plugin is applied only when the Android Gradle plugin does not provide
  Kotlin itself.

## `react-native-ble-manager` 13.0.0 to 13.0.3 (home)

- Android: a failed write, including an authentication or bonding failure, now clears the write
  queue and rejects. Before, an authentication failure on the last or only chunk never called
  back, and a failure on an earlier chunk of a split write was ignored.
- Android: `start()` now reports a failure to register its broadcast receivers instead of throwing.
- Android: listing discovered peripherals no longer holds the scan lock while it reads their names.
- iOS: a scan without service UUIDs, which is how home scans, now passes `nil` to CoreBluetooth
  instead of an empty list.

## Not covered

Check Google sign-in on an iOS build and a controller write on a device before relying on either.
