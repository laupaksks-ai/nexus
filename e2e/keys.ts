// Claves JWT locales (anon y service_role) firmadas con el secreto de prueba.
// Solo para el Supabase local de las pruebas E2E: nunca se usan en producción.
import crypto from "node:crypto";

export const JWT_SECRET = "super-secret-jwt-token-with-at-least-32-characters-long";
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

export function sign(payload: Record<string, unknown>): string {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ iss: "supabase-e2e", iat: 1700000000, exp: 4100000000, ...payload });
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

export const ANON_KEY = sign({ role: "anon" });
