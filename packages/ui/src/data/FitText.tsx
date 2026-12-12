import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Platform, Text, View, type TextStyle } from "react-native";

const MIN_SCALE = 0.5;

let canvas: CanvasRenderingContext2D | null | undefined;

function naturalWidth(text: string, size: number, font: TextStyle): number {
  if (canvas === undefined) canvas = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  if (!canvas) return 0;
  const family = font.fontFamily ? `"${font.fontFamily}"` : "sans-serif";
  canvas.font = `${font.fontWeight ?? "normal"} ${size}px ${family}`;
  return canvas.measureText(text).width;
}

function useFontsReady(): number {
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined" || !document.fonts) return;
    let live = true;
    const bump = () => {
      if (live) setLoaded((count) => count + 1);
    };
    void document.fonts.ready.then(bump);
    document.fonts.addEventListener?.("loadingdone", bump);
    return () => {
      live = false;
      document.fonts.removeEventListener?.("loadingdone", bump);
    };
  }, []);
  return loaded;
}

export interface FitTextProps {
  children: string;
  size: number;
  font: TextStyle;
  align?: "left" | "right";
}

export function FitText({ children, size, font, align }: FitTextProps) {
  const host = useRef<unknown>(null);
  const [fitted, setFitted] = useState(size);
  const fonts = useFontsReady();
  useLayoutEffect(() => {
    if (Platform.OS !== "web") return;
    const node = host.current as HTMLElement | null;
    if (!node || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      const room = node.clientWidth;
      const wide = naturalWidth(children, size, font);
      if (room <= 0 || wide <= 0) return;
      const scale = Math.min(1, Math.max(MIN_SCALE, room / wide));
      setFitted(Math.floor(size * scale * 2) / 2);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [children, size, font.fontFamily, font.fontWeight, fonts]);
  return (
    <View ref={host as never}>
      <Text
        numberOfLines={Platform.OS === "web" ? undefined : 1}
        adjustsFontSizeToFit={Platform.OS !== "web"}
        minimumFontScale={MIN_SCALE}
        style={[font, { fontSize: Platform.OS === "web" ? fitted : size }, align ? { textAlign: align } : null]}
      >
        {children}
      </Text>
    </View>
  );
}
