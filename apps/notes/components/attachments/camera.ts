export type CameraAccess = "granted" | "denied" | "blocked";

export class CameraRefused extends Error {
  readonly access: Exclude<CameraAccess, "granted">;

  constructor(access: Exclude<CameraAccess, "granted">) {
    super(`camera ${access}`);
    this.access = access;
  }
}

export function cameraAccess(permission: { granted: boolean; canAskAgain: boolean }): CameraAccess {
  if (permission.granted) return "granted";
  return permission.canAskAgain ? "denied" : "blocked";
}

export function cameraProblem(error: unknown): { key: "files.cameraDenied" | "files.cameraBlocked"; openSettings: boolean } | null {
  if (!(error instanceof CameraRefused)) return null;
  return error.access === "blocked"
    ? { key: "files.cameraBlocked", openSettings: true }
    : { key: "files.cameraDenied", openSettings: false };
}
