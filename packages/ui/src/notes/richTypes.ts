import type { RichText, Selection } from "./marks.ts";

export interface RichBlockLabels {
  bold: string;
  italic: string;
  strike: string;
  code: string;
  link: string;
  linkAddress: string;
  applyLink: string;
  removeLink: string;
  undo: string;
  redo: string;
  toolbar: string;
}

export interface RichFocusRequest {
  offset: number;
  nonce: number;
}

export interface RichBlockInputProps {
  value: RichText;
  onChange: (next: RichText, selection: Selection) => void;
  editable: boolean;
  accessibilityLabel: string;
  labels: RichBlockLabels;
  placeholder?: string;
  formatting?: boolean;
  rich?: boolean;
  className?: string;
  textStyle?: { fontSize?: number; lineHeight?: number; letterSpacing?: number; color?: string };
  focusRequest?: RichFocusRequest | null;
  onPlaced?: () => void;
  onFocus?: () => void;
  onBackspaceAtStart?: () => void;
  testID?: string;
}
