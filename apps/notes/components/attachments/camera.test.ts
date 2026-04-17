import assert from "node:assert/strict";
import { test } from "node:test";

import { CameraRefused, cameraAccess, cameraProblem } from "./camera.ts";

test("a granted permission opens the camera", () => {
  assert.equal(cameraAccess({ granted: true, canAskAgain: true }), "granted");
  assert.equal(cameraAccess({ granted: true, canAskAgain: false }), "granted");
});

test("a refusal the system can ask about again is denied", () => {
  assert.equal(cameraAccess({ granted: false, canAskAgain: true }), "denied");
});

test("a refusal the system will not ask about again is blocked", () => {
  assert.equal(cameraAccess({ granted: false, canAskAgain: false }), "blocked");
});

test("a blocked camera explains itself and offers the system settings", () => {
  assert.deepEqual(cameraProblem(new CameraRefused("blocked")), { key: "files.cameraBlocked", openSettings: true });
});

test("a denied camera explains itself without sending the user to settings", () => {
  assert.deepEqual(cameraProblem(new CameraRefused("denied")), { key: "files.cameraDenied", openSettings: false });
});

test("other picker failures are not camera problems", () => {
  assert.equal(cameraProblem(new Error("picker crashed")), null);
  assert.equal(cameraProblem(undefined), null);
});
