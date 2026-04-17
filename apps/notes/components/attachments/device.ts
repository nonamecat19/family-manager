import { getDocumentAsync } from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import {
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  type ImagePickerResult,
} from "expo-image-picker";

import { fromBase64, toBase64 } from "./bytes.ts";
import { CameraRefused, cameraAccess } from "./camera.ts";
import { withoutMetadata } from "./metadata.ts";
import { FILE_TYPES, PHOTO_EDGE, PHOTO_QUALITY, photoFileName, photoFormat, type PreparedFile } from "./uploads.ts";

export type PickSource = "camera" | "photos" | "files";

export interface Picked {
  uri: string;
  name: string;
  type: string;
  size: number;
}

export const CAN_TAKE_PHOTO = true;

const PICK_TYPES = ["image/*", ...FILE_TYPES];

function photos(result: ImagePickerResult): Picked[] {
  if (result.canceled) return [];
  return result.assets.map((asset) => ({
    uri: asset.uri,
    name: asset.fileName ?? "photo.jpg",
    type: asset.mimeType ?? "image/jpeg",
    size: asset.fileSize ?? 0,
  }));
}

export async function pickFiles(source: PickSource): Promise<Picked[]> {
  if (source === "camera") {
    const access = cameraAccess(await requestCameraPermissionsAsync());
    if (access !== "granted") throw new CameraRefused(access);
    return photos(await launchCameraAsync({ mediaTypes: ["images"], quality: 1, exif: false }));
  }
  if (source === "photos") {
    return photos(await launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, exif: false, allowsMultipleSelection: true }));
  }
  const result = await getDocumentAsync({ type: PICK_TYPES, multiple: true, copyToCacheDirectory: true });
  if (result.canceled) return [];
  return result.assets.map((asset) => ({
    uri: asset.uri,
    name: asset.name,
    type: asset.mimeType ?? "application/octet-stream",
    size: asset.size ?? 0,
  }));
}

function dropCopy(uri: string): void {
  if (!uri.startsWith(Paths.cache.uri)) return;
  try {
    const copy = new File(uri);
    if (copy.exists) copy.delete();
  } catch (error) {
    console.warn("[notes] a temporary copy of a picked file was not removed", error);
  }
}

export function releasePicked(picked: Picked): void {
  dropCopy(picked.uri);
}

export async function prepareFile(picked: Picked): Promise<PreparedFile> {
  const format = photoFormat(picked.type);
  if (!format) {
    return { fileName: picked.name, contentType: picked.type, data: await new File(picked.uri).base64(), photo: false };
  }
  const loaded = await ImageManipulator.manipulate(picked.uri).renderAsync();
  const longest = Math.max(loaded.width, loaded.height);
  const image =
    longest > PHOTO_EDGE
      ? await ImageManipulator.manipulate(loaded)
          .resize(loaded.width >= loaded.height ? { width: PHOTO_EDGE, height: null } : { width: null, height: PHOTO_EDGE })
          .renderAsync()
      : loaded;
  const saved = await image.saveAsync({
    base64: true,
    compress: PHOTO_QUALITY,
    format: format === "png" ? SaveFormat.PNG : SaveFormat.JPEG,
  });
  dropCopy(saved.uri);
  const data = toBase64(withoutMetadata(fromBase64(saved.base64 ?? "")));
  return {
    fileName: photoFileName(picked.name, format),
    contentType: format === "png" ? "image/png" : "image/jpeg",
    data,
    photo: true,
  };
}
