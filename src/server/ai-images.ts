import "server-only";
import { AppError } from "@/lib/errors";
import { sniffMime } from "@/server/storage";

/** Verifica que cada imagen base64 sea realmente del tipo declarado (firma del archivo). */
export function verifyImages(images: { media_type: string; data: string }[]) {
  for (const img of images) {
    const bytes = new Uint8Array(Buffer.from(img.data.slice(0, 64), "base64"));
    const real = sniffMime(bytes);
    if (real !== img.media_type) throw new AppError("Una de las imágenes no es válida (solo JPEG, PNG o WebP).", 400);
  }
}
