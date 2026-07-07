export const CAPTURE_EVENT = "quick-capture";

type Unlisten = () => void;

interface TauriEvents {
  listen: (event: string, handler: () => void) => Promise<Unlisten>;
}

function tauriEvents(host: unknown): TauriEvents | null {
  const events = (host as { __TAURI__?: { event?: Partial<TauriEvents> } } | null)?.__TAURI__?.event;
  const listen = events?.listen;
  return events && typeof listen === "function" ? { listen: listen.bind(events) } : null;
}

export function listenForCapture(host: unknown, onCapture: () => void): Unlisten {
  const events = tauriEvents(host);
  if (!events) return () => undefined;
  let stopped = false;
  let unlisten: Unlisten | null = null;
  events
    .listen(CAPTURE_EVENT, () => {
      if (!stopped) onCapture();
    })
    .then(
      (stop) => {
        if (stopped) stop();
        else unlisten = stop;
      },
      () => undefined,
    );
  return () => {
    stopped = true;
    unlisten?.();
    unlisten = null;
  };
}
