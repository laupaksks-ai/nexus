import "server-only";
import { z } from "zod";

const optional = (schema: z.ZodString) => schema.optional();

const serverSchema = z.object({
  // Nexus AI (API de Claude)
  ANTHROPIC_API_KEY: optional(z.string().min(10)),
  ANTHROPIC_MODEL: z.string().min(3).default("claude-opus-5-5"),
  AI_DAILY_LIMIT: z.coerce.number().int().positive().default(200),

  // Clave de servicio de Supabase: SOLO el worker de automatizaciones y los webhooks.
  SUPABASE_SERVICE_ROLE_KEY: optional(z.string().min(20)),
  // Secreto con el que el programador de tareas llama a /api/cron/automations.
  CRON_SECRET: optional(z.string().min(16)),
  // 32 bytes en base64: cifra los tokens de WhatsApp de cada negocio.
  NEXUS_ENCRYPTION_KEY: optional(z.string().min(40)),

  // WhatsApp Cloud API (app de Meta de la plataforma)
  WHATSAPP_APP_SECRET: optional(z.string().min(16)),
  WHATSAPP_VERIFY_TOKEN: optional(z.string().min(16)),
  WHATSAPP_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/).default("v23.0"),
});

export type ServerEnv = z.infer<typeof serverSchema>;

export function serverEnv(): ServerEnv {
  const read = (k: keyof ServerEnv) => process.env[k] || undefined;
  return serverSchema.parse(Object.fromEntries(Object.keys(serverSchema.shape).map((k) => [k, read(k as keyof ServerEnv)])));
}

/** Qué falta en el servidor para enviar mensajes de WhatsApp (vacío = todo listo). */
export function missingMessagingEnv(env: ServerEnv = serverEnv()): string[] {
  const missing: string[] = [];
  if (!env.SUPABASE_SERVICE_ROLE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!env.NEXUS_ENCRYPTION_KEY) missing.push("NEXUS_ENCRYPTION_KEY");
  if (!env.CRON_SECRET) missing.push("CRON_SECRET");
  return missing;
}
