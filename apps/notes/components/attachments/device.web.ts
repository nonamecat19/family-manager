import { toBase64 } from "./bytes.ts";
import { withoutMetadata } from "./metadata.ts";
import { FILE_TYPES, PHOTO_EDGE, PHOTO_QUALITY, photoFileName, photoFormat, type PreparedFile } from "./uploads.ts";

export type PickSource = "camera" | "photos" | "files";

export interface Picked {
  uri: string;
  name: string;
  type: string;
  size: number;
  blob?: Blob;
}

export const CAN_TAKE_PHOTO = false;

export function fromBrowser(files: Iterable<File>): Picked[] {
  return [...files].map((file) => ({ uri: "", name: file.name || "file", type: file.type, size: file.size, blob: file }));
}

export function pickFiles(source: PickSource): Promise<Picked[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = source === "files" ? ["image/*", ...FILE_TYPES].join(",") : "image/*";
    input.addEventListener("change", () => resolve(fromBrowser(input.files ?? [])));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}

async function encode(blob: Blob, format: "jpeg" | "png"): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("this browser cannot redraw photos");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const type = format === "png" ? "image/png" : "image/jpeg";
  const drawn = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, PHOTO_QUALITY));
  if (!drawn) throw new Error("this browser cannot redraw photos");
  return new Uint8Array(await drawn.arrayBuffer());
}

export function releasePicked(_picked: Picked): void {}

export async function prepareFile(picked: Picked): Promise<PreparedFile> {
  const blob = picked.blob ?? (await (await fetch(picked.uri)).blob());
  const format = photoFormat(picked.type);
  if (!format) {
    return {
      fileName: picked.name,
      contentType: picked.type,
      data: toBase64(new Uint8Array(await blob.arrayBuffer())),
      photo: false,
    };
  }
  return {
    fileName: photoFileName(picked.name, format),
    contentType: format === "png" ? "image/png" : "image/jpeg",
    data: toBase64(withoutMetadata(await encode(blob, format))),
    photo: true,
  };
}
