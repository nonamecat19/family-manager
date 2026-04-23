import type { QueueRejection } from "../offline/captures.ts";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const PHOTO_EDGE = 2048;
export const PHOTO_QUALITY = 0.8;
export const ATTACHMENT_PREFIX = "attachment:";
export const TOO_LARGE = "too_large";
export const UNSUPPORTED = "unsupported_type";
export const UNREADABLE = "unreadable";

const PHOTO_FORMATS: Record<string, PhotoFormat> = {
  "image/jpeg": "jpeg",
  "image/jpg": "jpeg",
  "image/heic": "jpeg",
  "image/heif": "jpeg",
  "image/png": "png",
  "image/webp": "png",
  "image/gif": "png",
};

export const FILE_TYPES: ReadonlySet<string> = new Set([
  "application/pdf",
  "text/plain",
  "text/csv",
  "audio/mpeg",
  "audio/mp4",
  "video/mp4",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
]);

export type PhotoFormat = "jpeg" | "png";

export interface PreparedFile {
  fileName: string;
  contentType: string;
  data: string;
  photo: boolean;
}

export interface QueuedUpload extends PreparedFile {
  id: string;
  noteId: string;
  familyId: string;
  size: number;
  afterBlockId: string;
  queuedAt: number;
  attachmentId?: string;
  uploaded?: boolean;
  rejection?: QueueRejection;
}

export function photoFormat(contentType: string): PhotoFormat | null {
  return PHOTO_FORMATS[contentType.trim().toLowerCase()] ?? null;
}

export function photoFileName(name: string, format: PhotoFormat): string {
  const base = name.replace(/\.[^./\\]*$/, "").trim() || "photo";
  return `${base}.${format === "png" ? "png" : "jpg"}`;
}

export function fileRefusal(contentType: string, size: number): string | null {
  const type = contentType.trim().toLowerCase();
  if (photoFormat(type) === null && !FILE_TYPES.has(type)) return UNSUPPORTED;
  return size > MAX_UPLOAD_BYTES ? TOO_LARGE : null;
}

export function base64Size(data: string): number {
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return Math.floor((data.length * 3) / 4) - padding;
}

export function attachmentIdOf(imageUrl: string): string {
  return imageUrl.startsWith(ATTACHMENT_PREFIX) ? imageUrl.slice(ATTACHMENT_PREFIX.length) : "";
}

export function decodeUpload(data: string): QueuedUpload | null {
  try {
    const value = JSON.parse(data) as Partial<QueuedUpload> | null;
    if (
      typeof value?.id === "string" &&
      value.id !== "" &&
      typeof value.noteId === "string" &&
      typeof value.data === "string" &&
      typeof value.contentType === "string" &&
      typeof value.fileName === "string"
    ) {
      return value as QueuedUpload;
    }
  } catch {
    return null;
  }
  return null;
}

export interface UploadSender {
  begin: (item: QueuedUpload) => Promise<{ attachmentId: string; uploadUrl: string }>;
  put: (url: string, contentType: string, data: string) => Promise<void>;
  confirm: (attachmentId: string) => Promise<void>;
  place: (item: QueuedUpload, attachmentId: string) => Promise<void>;
  progress: (item: QueuedUpload) => Promise<void>;
  refusalOf: (error: unknown) => string | null;
  notUploaded: (error: unknown) => boolean;
}

export function uploadRequest(item: QueuedUpload) {
  return {
    noteId: item.noteId,
    fileName: item.fileName,
    contentType: item.contentType,
    sizeBytes: item.size,
    clientUploadId: item.id,
  };
}

export async function deliverUpload(item: QueuedUpload, send: UploadSender): Promise<string | null> {
  let retry = false;
  try {
    let current = item;
    if (!current.attachmentId || !current.uploaded) {
      const { attachmentId, uploadUrl } = await send.begin(current);
      if (attachmentId === "" || uploadUrl === "") throw new Error("the server answered without an upload link");
      await send.put(uploadUrl, current.contentType, current.data);
      current = { ...current, attachmentId, uploaded: true };
      await send.progress(current);
    }
    const attachmentId = current.attachmentId ?? "";
    try {
      await send.confirm(attachmentId);
    } catch (error) {
      if (!send.notUploaded(error)) throw error;
      retry = true;
      await send.progress({ ...current, attachmentId: undefined, uploaded: false });
      throw error;
    }
    if (current.photo) await send.place(current, attachmentId);
    return null;
  } catch (error) {
    const refusal = retry ? null : send.refusalOf(error);
    if (refusal === null) throw error;
    return refusal;
  }
}
