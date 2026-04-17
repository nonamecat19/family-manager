export const SHARING = false;

export interface IncomingFile {
  id: string;
  data: string | null;
}

export function readIncoming(): IncomingFile[] {
  return [];
}

export function removeIncoming(): void {}

export function readHeld(): string | null {
  return null;
}

export async function writeHeld(): Promise<void> {}

export function takeRefusals(): number {
  return 0;
}

export function listFiles(): string[] {
  return [];
}

export function removeFile(): void {}

export function fileUri(): string {
  return "";
}
