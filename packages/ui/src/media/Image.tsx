import { useState } from "react";
import { Image as NativeImage, View } from "react-native";

import { radius as tokenRadius } from "@fm/theme";

import { Icon } from "../icons.tsx";
import { useUiTranslate } from "../labels.tsx";
import type { Corner } from "../layout/Box.tsx";
import { Text } from "../text/Text.tsx";
import { useTheme } from "../theme.tsx";
import { initialOf } from "../tokens.ts";

export interface ImageProps {
  uri?: string | null;
  alt: string;
  width?: number;
  aspectRatio?: number;
  radius?: Corner;
  fit?: "cover" | "contain";
  fallback?: string;
  testID?: string;
}

type Phase = "loading" | "loaded" | "failed";

export function Image({ uri, alt, width, aspectRatio = 1, radius = "md", fit = "cover", fallback, testID }: ImageProps) {
  const t = useTheme();
  const tr = useUiTranslate();
  const [state, setState] = useState<{ uri: string | null | undefined; phase: Phase }>({ uri, phase: "loading" });
  const phase: Phase = state.uri === uri ? state.phase : "loading";
  const settle = (next: Phase) => setState({ uri, phase: next });
  const corner = radius === "none" ? 0 : radius === "full" ? tokenRadius.full : t.radius[radius];
  const decorative = alt === "";
  const empty = !uri;
  const failed = !empty && phase === "failed";
  const covered = empty || phase !== "loaded";
  const status = failed ? tr("ui.imageFailed") : !empty && phase === "loading" ? tr("ui.imageLoading") : "";
  const name = [alt, status].filter((part) => part !== "").join(": ");
  const initial = fallback ? initialOf(fallback) : "";

  return (
    <View
      testID={testID}
      accessible={!(decorative && !failed)}
      role={decorative && !failed ? "none" : "img"}
      aria-label={decorative && !failed ? undefined : name}
      aria-busy={!empty && phase === "loading" ? true : undefined}
      accessibilityLabel={decorative && !failed ? undefined : name}
      importantForAccessibility={decorative && !failed ? "no-hide-descendants" : "yes"}
      style={{
        width: width ?? "100%",
        aspectRatio,
        borderRadius: corner,
        overflow: "hidden",
        backgroundColor: covered ? t.neutral[200] : undefined,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {uri ? (
        <NativeImage
          key={uri}
          source={{ uri }}
          accessible={false}
          aria-hidden
          resizeMode={fit}
          onLoad={() => settle("loaded")}
          onError={() => settle("failed")}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: phase === "loaded" ? 1 : 0 }}
        />
      ) : null}
      {covered ? (
        <View aria-hidden importantForAccessibility="no-hide-descendants" style={{ alignItems: "center", gap: 6, padding: 8 }}>
          {failed ? (
            <>
              <Icon name="image" size={22} color={t.muted} />
              <Text variant="caption" tone="muted" align="center" lines={2}>
                {tr("ui.imageFailed")}
              </Text>
            </>
          ) : initial !== "" ? (
            <Text variant="title" tone="muted">
              {initial}
            </Text>
          ) : (
            <Icon name="image" size={22} color={t.muted} />
          )}
        </View>
      ) : null}
    </View>
  );
}
