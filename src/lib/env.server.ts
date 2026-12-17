import "server-only";
import { z } from "zod";

const serverSchema = z.object({
  // NEXUS AI (API de Claude) — Etapa 4. Solo servidor: nunca en NEXT_PUBLIC_*.
  ANTHROPIC_API_KEY: z.string().min(10).optional(),
  ANTHROPIC_MODEL: z.string().min(3).default("claude-opus-5-5"),
  AI_DAILY_LIMIT: z.coerce.number().int().positive().default(200),
});

export type ServerEnv = z.infer<typeof serverSchema>;

export function serverEnv(): ServerEnv {
  return serverSchema.parse({
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || undefined,
    ANTHROPIC_MODEL: process.env.ANTHROPIC_MODEL || undefined,
    AI_DAILY_LIMIT: process.env.AI_DAILY_LIMIT || undefined,
  });
}
