import { Component, type ErrorInfo, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";

import { crashColors } from "@fm/theme";

import { useUiTranslate } from "./labels.tsx";

export interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: (error: Error, reset: () => void) => ReactNode;
  onError?: (error: Error, info: ErrorInfo) => void;
  message?: string;
  retryLabel?: string;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    this.props.onError?.(error, info);
  }

  reset = () => this.setState({ error: null });

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    if (this.props.fallback) return this.props.fallback(error, this.reset);

    return (
      <ErrorState message={this.props.message} retryLabel={this.props.retryLabel} onRetry={this.reset} />
    );
  }
}

function ErrorState({
  message,
  retryLabel,
  onRetry,
}: {
  message?: string;
  retryLabel?: string;
  onRetry: () => void;
}) {
  const tLabel = useUiTranslate();
  const retry = retryLabel ?? tLabel("common.tryAgain");
  return (
    <View
      testID="error-boundary"
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: 14,
        padding: 24,
        backgroundColor: crashColors.bg,
      }}
    >
      <Text style={{ color: crashColors.fg, fontSize: 15, textAlign: "center", lineHeight: 22 }}>
        {message ?? tLabel("ui.errorBoundary")}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={retry}
        onPress={onRetry}
        style={{ borderWidth: 1, borderColor: crashColors.border, borderRadius: 8, paddingHorizontal: 18, paddingVertical: 10 }}
      >
        <Text style={{ color: crashColors.fg, fontSize: 14, fontWeight: "600" }}>{retry}</Text>
      </Pressable>
    </View>
  );
}
