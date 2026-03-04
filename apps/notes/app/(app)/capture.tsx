import { useRouter } from "expo-router";
import { useEffect } from "react";

import { useShell } from "../../components/shell/context.ts";

export default function CaptureRoute() {
  const router = useRouter();
  const { openCapture } = useShell();

  useEffect(() => {
    openCapture();
    router.replace("/(app)");
  }, [openCapture, router]);

  return null;
}
