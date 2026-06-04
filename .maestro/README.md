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

The task flows reach the backend from the host as well (`setup-second-member.js`,
`create-unassigned-task.js`). If the backend is not on ports 8081-8088, pass its URLs with
`-e AUTH_URL=... -e FAMILY_URL=... -e TASKS_URL=...`.

## Sharing into notes

`just test-android-share [en|uk] [case,case]` checks that notes accepts text, links and photos
shared from other apps (backlog 0013/n28). It needs the local release APK of notes installed, the
backend, `adb root` for the language switch, `jq`, `curl` and ImageMagick (`magick`) on the host.
The script registers an account, then for each case fires a `SEND` intent with
`adb shell am start` and runs a flow from `flows/notes/share/`; server state is read back over the
Connect API. Photos are pushed to `/sdcard/Pictures` and indexed by the media scanner, and sent as
the shell user, because `am` running as root cannot grant a MediaStore URI.

Cases: text to Inbox, a link, a chosen notebook, a photo that uploads, offline, signed out, another
account, a photo over 10 MB, a photo over 50 megapixels, a file that is not an image, a `file://`
stream, a stream from the app's own file provider, 30,000 characters of text, malformed extras, a
replay from recents, discard, and 25 shares in a row. Pass `AUTH_URL`, `FAMILY_URL` and
`NOTES_URL` when the backend is not on 8081-8085, `HOST_PORT_OFFSET` to forward the device's
8081-8089 to shifted host ports, and `OBJECT_STORE_PORT` to forward the object store for uploads.

Not covered here: several photos in one share (`am` cannot send a list of URIs), a forced session
end, a family change, and real senders such as Google Photos or a camera's HEIC files.

## Two people and offline

`just test-android-pair [en|uk]` covers backlog 0013/n31 on a device. The device registers an
account and creates the family, and a partner joins over the API. In order:

1. **Live checklist.** The partner shares a checklist and ticks an item from inside the flow. The
   tick must show on the device within five seconds; the open note polls every two. A tick on the
   device reaches the server, both items stay ticked, and neither tick makes a conflict copy.
2. **History.** The partner renames the checklist. The device opens History, picks the newest
   version and restores it. The server records a new version and the title is the one from before
   the rename.
3. **Both edit one note.** Each member sees the other's text.
4. **One block, both sides, device offline.** The device edits a block offline while the partner
   edits the same block. Back online, both texts are on the device and on the server in two
   blocks, one of them the only conflict copy.
5. **A photo and its link.** The partner uploads a photo, and it shows on the device. A download
   link the script asks for with the device's token lives at most five and a half minutes, and it
   works.
6. **Unshare while offline.** The device edits offline and the partner unshares the note. Back
   online, the offline edit is refused, the note leaves the device and the device can no longer
   get a photo link.
7. **Trash.** A note saved from the home capture field is deleted on the device, then restored from
   Settings, Trash.
   By then the device's outbox has drained, and the refused offline edit is still not on the server.
8. **Photo expiry.** The script waits until the photo link from step 5 has expired and checks that
   the object store answers 403. Set `PHOTO_EXPIRY_WAIT=0` to skip this five-minute wait.

Pass `AUTH_URL`, `FAMILY_URL`, `NOTES_URL`, `HOST_PORT_OFFSET` and `OBJECT_STORE_PORT` as for the
share flows. The script needs ImageMagick (`magick`) for the photo.

Airplane mode does not cut `adb reverse`, and an open connection survives removing the forward, so
the script also drops the forwards and reconnects adb while the device is offline. The server side
of the same rules, run concurrently, is `TestPairConcurrentEdits` in `services/notes/parity`. Using
notes daily for a week before release is the owner's part of n31.

## Expired access token

`just test-android-token-expiry [en|uk]` checks that a write rejected as unauthenticated refreshes
the token and saves. It needs the release APK of tasks and a backend whose auth service runs with a
short access token lifetime, above 60 seconds and below `TOKEN_EXPIRY_WAIT` (default 100), for
example `AUTH_ACCESS_TTL=90s`. Never set that outside a local backend. The script registers an
account, creates an unassigned task over the API, opens it under All, sets the device clock back
ten minutes so the app still trusts its token, waits until the server no longer does, then
completes the task. The clock is put back when the script exits. It needs `adb root`, and since
switching adbd to root drops port forwards, it forwards 8081-8089 itself, to the same host ports
or to ports shifted by `HOST_PORT_OFFSET`.

## Writing a flow

- Find elements by `testID` (`id:`), never by translated text. Text is only for data the flow
  typed itself, such as a task title. The home-screen widgets have no ids, so their wording per
  language is in `flows/widgets/labels.js`.
- Wait for the next screen with `extendedWaitUntil` before touching it. Do not retry.
- Shared steps are in `subflows/`: `open-signed-out`, `register` and `no-errors`.
- Add the flow's `name` to `flowsOrder` in the app's `config.yaml`.
