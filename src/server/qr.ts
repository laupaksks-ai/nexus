import "server-only";
import QRCode from "qrcode";
import { headers } from "next/headers";

/** URL base pública: NEXT_PUBLIC_APP_URL o, en su defecto, el host de la solicitud. */
export async function appBaseUrl(): Promise<string> {
  const env = process.env.NEXT_PUBLIC_APP_URL;
  if (env) return env.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * El QR solo contiene un token aleatorio (no datos del animal). Al escanearlo,
 * la app exige sesión y pertenencia a la organización para mostrar la ficha.
 */
export async function animalQr(token: string): Promise<{ url: string; svg: string; png: string }> {
  const url = `${await appBaseUrl()}/q/${token}`;
  const [svg, png] = await Promise.all([
    QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#0b1220", light: "#ffffff" } }),
    QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 1, width: 512 }),
  ]);
  return { url, svg, png };
}
