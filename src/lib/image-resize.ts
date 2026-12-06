"use client";

import { WISH_IMAGE_MAX_BYTES, WISH_IMAGE_TYPES, WISH_IMAGE_UPLOAD_PX } from "./wishlist";

export class ImageFileError extends Error {
  constructor(readonly reason: "unsupported" | "too_large") {
    super(reason);
    this.name = "ImageFileError";
  }
}

// Downsizes a photo on the phone before upload (a 12–48 MP camera photo
// becomes a JPEG of at most WISH_IMAGE_UPLOAD_PX), honoring EXIF rotation.
// When the browser cannot decode the file, an accepted type within the size
// limit is sent as is and the server decides.
export async function prepareImageUpload(file: File, maxPx = WISH_IMAGE_UPLOAD_PX): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    if (!(WISH_IMAGE_TYPES as readonly string[]).includes(file.type)) {
      throw new ImageFileError("unsupported");
    }
    if (file.size > WISH_IMAGE_MAX_BYTES) throw new ImageFileError("too_large");
    return file;
  }
  try {
    const scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new ImageFileError("unsupported");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob) throw new ImageFileError("unsupported");
    if (blob.size > WISH_IMAGE_MAX_BYTES) throw new ImageFileError("too_large");
    return blob;
  } finally {
    bitmap.close();
  }
}
