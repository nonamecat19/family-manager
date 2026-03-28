# Maestro mobile testing

[Maestro](https://maestro.mobile.dev) flows for the finance, notes, recipes and tasks apps and
their home-screen widgets, in English and Ukrainian.

## Prerequisites

1. **Android emulator** running. Use a `google_apis` image: the language switch needs `adb root`,
   and the widget flows drive the Pixel launcher.
2. **Release APKs of the local variant** installed: `just build-apk-release local tasks`, then
   `just install-apk-release tasks`, and the same for the other apps.
3. **Backend running**: `just up-all`. The recipe forwards ports 8081-8089 to the device.

## Run tests

```sh
just test-android tasks                      # every tasks flow, in English
TEST_LANG=uk just test-android tasks         # the same in Ukrainian
just test-android tasks smoke-launch uk      # one flow
for a in finance notes recipes tasks widgets; do just test-android $a; done
```

`device-language.sh` switches the whole device, because a new account, the app name and the
launcher's widget picker all follow the device language. On a device without `adb root`, set the
language by hand first. Every flow that starts signed out asserts that the app opened in the
requested language.

Each run registers a fresh account. Flows other than `smoke-launch` and `auth-register` use the
session left by `auth-register`, so run the whole app folder unless the device is already signed in.

## Writing a flow

- Find elements by `testID` (`id:`), never by translated text. Text is only for data the flow
  typed itself, such as a task title. The home-screen widgets have no ids, so their wording per
  language is in `flows/widgets/labels.js`.
- Wait for the next screen with `extendedWaitUntil` before touching it. Do not retry.
- Shared steps are in `subflows/`: `open-signed-out`, `register` and `no-errors`.
- Add the flow's `name` to `flowsOrder` in the app's `config.yaml`.
