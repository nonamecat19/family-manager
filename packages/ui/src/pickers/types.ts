export interface DateFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  locale: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  disabled?: boolean;
  min?: string;
  max?: string;
  testID?: string;
}

export interface TimeFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  locale: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  disabled?: boolean;
  testID?: string;
}
