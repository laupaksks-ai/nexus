import "server-only";
import type { OrgContext } from "@/lib/auth/session";

export const BUCKET = "vetguard";
export const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

export function storagePath(orgId: string, entityType: string, entityId: string, mime: string) {
  return `${orgId}/${entityType}/${entityId}/${crypto.randomUUID()}.${EXT[mime] ?? "bin"}`;
}

/** Verifica la firma del archivo (no confía en el Content-Type del cliente). */
export function sniffMime(bytes: Uint8Array): (typeof ALLOWED_MIME)[number] | null {
  const b = bytes;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "application/pdf";
  return null;
}

/** URLs firmadas (1 h) para mostrar archivos privados del bucket. */
export async function signedUrls(ctx: OrgContext, paths: (string | null | undefined)[], expiresIn = 3600): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => Boolean(p) && p!.startsWith(`${ctx.org.id}/`)))];
  const map = new Map<string, string>();
  if (!unique.length) return map;
  const { data, error } = await ctx.supabase.storage.from(BUCKET).createSignedUrls(unique, expiresIn);
  if (error) {
    console.error("[vetguard] signed urls", error.message);
    return map;
  }
  for (const d of data ?? []) if (d.signedUrl && d.path) map.set(d.path, d.signedUrl);
  return map;
}
