import { useEffect, useState } from "react";

const reachable = () => typeof navigator === "undefined" || navigator.onLine !== false;

export function useOnline(): boolean {
  const [online, setOnline] = useState(reachable);
  useEffect(() => {
    const update = () => setOnline(reachable());
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}
