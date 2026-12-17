"use server";

import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { serverEnv } from "@/lib/env.server";
import { askNexus, type AiTurn } from "@/server/ai/agent";

export interface AiMessage {
  id: string;
  question: string;
  answer: string;
  status: "ok" | "error" | "refused";
  created_at: string;
}

const questionSchema = z.string().trim().min(2, "Escribí una pregunta.").max(1000, "La pregunta es demasiado larga (máximo 1000 caracteres).");

/** Hace una pregunta a NEXUS AI. Solo lectura: las herramientas nunca modifican datos. */
export async function askNexusAction(rawQuestion: string): Promise<ActionResult<AiMessage>> {
  try {
    const ctx = await authorize("ai:use");
    const question = questionSchema.parse(rawQuestion);
    const { AI_DAILY_LIMIT } = serverEnv();

    const { data: usage, error: usageError } = await ctx.supabase.rpc("ai_usage_today", { p_org: ctx.org.id });
    if (usageError) throw usageError;
    if (Number(usage) >= AI_DAILY_LIMIT) throw new AppError("Se alcanzó el límite diario de consultas a NEXUS AI para este comercio.", 429);

    // Contexto: las últimas respuestas correctas del mismo usuario, para preguntas de seguimiento.
    const { data: prev } = await ctx.supabase
      .from("ai_messages")
      .select("question, answer")
      .eq("org_id", ctx.org.id)
      .eq("user_id", ctx.user.id)
      .eq("status", "ok")
      .is("hidden_at", null)
      .gte("created_at", new Date(Date.now() - 6 * 3600_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(6);
    const history = ((prev ?? []) as AiTurn[]).filter((h) => h.answer).reverse();

    let result;
    try {
      result = await askNexus(ctx, question, history);
    } catch (e) {
      // Se registra el intento fallido (cuenta para el límite diario) y se informa el error.
      await ctx.supabase.from("ai_messages").insert({ org_id: ctx.org.id, question, answer: null, status: "error", tools: [] });
      throw e;
    }

    const { data, error } = await ctx.supabase
      .from("ai_messages")
      .insert({
        org_id: ctx.org.id,
        question,
        answer: result.answer.slice(0, 20000),
        tools: result.tools,
        input_tokens: result.inputTokens,
        output_tokens: result.outputTokens,
        status: result.status,
      })
      .select("id, question, answer, status, created_at")
      .single();
    if (error) throw error;
    return { ok: true, data: data as AiMessage };
  } catch (e) {
    return fail(e);
  }
}

/** Oculta el historial propio (las filas quedan para el límite diario y la auditoría). */
export async function clearNexusHistoryAction(): Promise<ActionResult> {
  try {
    const ctx = await authorize("ai:use");
    const { error } = await ctx.supabase.from("ai_messages")
      .update({ hidden_at: new Date().toISOString() })
      .eq("org_id", ctx.org.id)
      .eq("user_id", ctx.user.id)
      .is("hidden_at", null);
    if (error) throw error;
    return { ok: true, data: undefined, message: "Historial borrado." };
  } catch (e) {
    return fail(e);
  }
}
