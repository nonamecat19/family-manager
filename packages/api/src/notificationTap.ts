export interface TapResponse {
  notification: { request: { identifier: string; content: { data?: unknown } } };
}

export interface TapSource {
  getLastNotificationResponse: () => TapResponse | null;
  clearLastNotificationResponse: () => void;
  addNotificationResponseReceivedListener: (listener: (response: TapResponse) => void) => { remove: () => void };
}

export type NoteTapTarget = { kind: "note" | "notebook"; id: string };

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function noteTapTarget(data: unknown, familyId: string): NoteTapTarget | null {
  if (typeof data !== "object" || data === null) return null;
  const { note_id: note, notebook_id: notebook, family_id: family } = data as Record<string, unknown>;
  if (typeof family === "string" && family !== "" && familyId !== "" && family !== familyId) return null;
  const [kind, id] =
    note !== undefined && note !== "" ? (["note", note] as const) : (["notebook", notebook] as const);
  return typeof id === "string" && ID.test(id) ? { kind, id } : null;
}

function attempt(run: () => void): void {
  try {
    run();
  } catch (error) {
    console.warn("[notifications] could not read the tapped notification", error);
  }
}

export function watchNotificationTaps(source: TapSource, onTap: (data: unknown) => void): () => void {
  const seen = new Set<string>();
  const handle = (response: TapResponse | null) => {
    const request = response?.notification?.request;
    if (!request || seen.has(request.identifier)) return;
    seen.add(request.identifier);
    attempt(() => source.clearLastNotificationResponse());
    onTap(request.content?.data);
  };
  const subscription = source.addNotificationResponseReceivedListener(handle);
  attempt(() => handle(source.getLastNotificationResponse()));
  return () => subscription.remove();
}
