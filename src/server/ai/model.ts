import "server-only";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGateway } from "@ai-sdk/gateway";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { serverEnv } from "@/lib/env.server";

const DEFAULT_MODELS = {
  gateway: "anthropic/claude-sonnet-5-5",
  anthropic: "claude-sonnet-5-5",
  openai: "gpt-5-mini",
} as const;

export interface AIConfigStatus {
  configured: boolean;
  provider: "gateway" | "openai" | "anthropic";
  model: string;
  missing?: string;
}

/** Provider is selected with AI_PROVIDER; keys never leave the server. */
export function aiStatus(): AIConfigStatus {
  const env = serverEnv();
  const provider = env.AI_PROVIDER;
  const model = env.AI_MODEL ?? DEFAULT_MODELS[provider];
  const missing =
    provider === "gateway"
      ? env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN
        ? undefined
        : "AI_GATEWAY_API_KEY"
      : provider === "openai"
        ? env.OPENAI_API_KEY
          ? undefined
          : "OPENAI_API_KEY"
        : env.ANTHROPIC_API_KEY
          ? undefined
          : "ANTHROPIC_API_KEY";
  return { configured: !missing, provider, model, missing };
}

export function getLanguageModel(): LanguageModel {
  const env = serverEnv();
  const { provider, model, configured, missing } = aiStatus();
  if (!configured) throw new Error(`Proveedor de IA no configurado: falta ${missing}.`);
  switch (provider) {
    case "openai":
      return createOpenAI({ apiKey: env.OPENAI_API_KEY })(model);
    case "anthropic":
      return createAnthropic({ apiKey: env.ANTHROPIC_API_KEY })(model);
    default:
      return createGateway(env.AI_GATEWAY_API_KEY ? { apiKey: env.AI_GATEWAY_API_KEY } : {})(model);
  }
}
