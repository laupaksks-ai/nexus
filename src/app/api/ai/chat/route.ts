import { NextResponse } from "next/server";
import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { dbErrorMessage, ForbiddenError } from "@/lib/errors";
import { buildInstructions } from "@/server/ai/instructions";
import { aiStatus, getLanguageModel } from "@/server/ai/model";
import { buildTools } from "@/server/ai/tools";
import { loadDataset } from "@/server/dataset";

export const maxDuration = 60;

const bodySchema = z.object({
  id: z.uuid(),
  message: z.object({
    id: z.string().min(1).max(100),
    role: z.literal("user"),
    parts: z
      .array(z.object({ type: z.literal("text"), text: z.string().trim().min(1).max(4000) }))
      .min(1)
      .max(5),
  }),
});

const MAX_HISTORY = 30;

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(req: Request) {
  let ctx;
  try {
    ctx = await authorize("ai:use");
  } catch (e) {
    return jsonError(e instanceof ForbiddenError ? e.message : "No autorizado", e instanceof ForbiddenError ? 403 : 401);
  }

  const status = aiStatus();
  if (!status.configured) {
    return jsonError(`NEXUS AI no está configurado en este servidor (falta ${status.missing}). Consultá la documentación de instalación.`, 503);
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError("Solicitud inválida.", 400);
  const { id: conversationId, message } = parsed.data;
  const { supabase, org, user } = ctx;

  // Ensure the conversation exists and belongs to this user/org (RLS-enforced).
  const { data: existing } = await supabase.from("ai_conversations").select("id").eq("id", conversationId).eq("org_id", org.id).maybeSingle();
  if (!existing) {
    const title = message.parts[0].text.slice(0, 80);
    const { error } = await supabase.from("ai_conversations").insert({ id: conversationId, org_id: org.id, user_id: user.id, title });
    if (error) return jsonError("No se pudo iniciar la conversación.", 400);
  }

  // Monthly AI quota from the plan (atomic, server-side).
  const { error: quotaError } = await supabase.rpc("consume_quota", { p_org: org.id, p_metric: "ai_requests" });
  if (quotaError) return jsonError(dbErrorMessage(quotaError), quotaError.message.includes("plan_limit") ? 429 : 403);

  const { data: history } = await supabase
    .from("ai_messages")
    .select("id, role, parts")
    .eq("conversation_id", conversationId)
    .eq("org_id", org.id)
    .order("created_at", { ascending: false })
    .limit(MAX_HISTORY);
  const previous = ((history ?? []).reverse() as UIMessage[]).filter((m) => m.id !== message.id);

  const { error: insertError } = await supabase.from("ai_messages").insert({ id: message.id, org_id: org.id, conversation_id: conversationId, role: "user", parts: message.parts });
  if (insertError && insertError.code !== "23505") return jsonError("No se pudo guardar el mensaje.", 400);

  const messages: UIMessage[] = [...previous, message as UIMessage];
  const ds = await loadDataset(ctx);

  const result = streamText({
    model: getLanguageModel(),
    instructions: buildInstructions({
      orgName: org.name,
      currency: org.currency,
      today: ds.today,
      role: ctx.role,
      userName: ctx.profile?.full_name ?? null,
      isDemo: org.is_demo,
    }),
    messages: await convertToModelMessages(messages),
    tools: buildTools(ds),
    stopWhen: isStepCount(8),
    temperature: 0.2,
    abortSignal: req.signal,
  });
  result.consumeStream();

  const knownIds = new Set(messages.map((m) => m.id));
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: messages,
      generateMessageId: createIdGenerator({ prefix: "msg", size: 16 }),
      onError: (error) => {
        console.error("[nexus-ai] stream error", error);
        return "NEXUS AI no pudo completar la respuesta. Intentá nuevamente en unos segundos.";
      },
      onEnd: async ({ messages: finalMessages }) => {
        const fresh = finalMessages.filter((m) => !knownIds.has(m.id) && m.role === "assistant");
        if (fresh.length > 0) {
          const { error } = await supabase
            .from("ai_messages")
            .insert(fresh.map((m) => ({ id: m.id, org_id: org.id, conversation_id: conversationId, role: "assistant", parts: m.parts })));
          if (error) console.error("[nexus-ai] persist error", error.message);
        }
        await supabase.from("ai_conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
        await supabase.rpc("log_event", { p_org: org.id, p_action: "ai_query", p_entity_type: "ai_conversations", p_entity_id: conversationId, p_metadata: {} });
      },
    }),
  });
}
