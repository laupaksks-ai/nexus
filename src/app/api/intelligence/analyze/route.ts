import { NextResponse, type NextRequest } from "next/server";
import { authorize } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { analyzeRequestSchema } from "@/lib/validation/schemas";
import { verifyImages } from "@/server/ai-images";
import { jsonError } from "@/server/http";
import { AI_DAILY_LIMIT, aiConfigured, analyzeObservation } from "@/server/intelligence";
import { logEvent } from "@/server/lookups";

export const maxDuration = 180;

/** VETGUARD Intelligence: análisis orientativo de una observación (texto + hasta 3 imágenes). */
export async function POST(req: NextRequest) {
  try {
    const ctx = await authorize("ai:use");
    if (!aiConfigured()) throw new AppError("VETGUARD Intelligence no está configurado en este servidor (falta ANTHROPIC_API_KEY).", 503);
    const input = analyzeRequestSchema.parse(await req.json());
    verifyImages(input.images);

    const { data: remaining, error: quotaError } = await ctx.supabase.rpc("consume_ai_quota", { p_org: ctx.org.id, p_limit: AI_DAILY_LIMIT });
    if (quotaError) throw quotaError;

    const out = await analyzeObservation(ctx, input);
    const { data: saved, error } = await ctx.supabase
      .from("ai_analyses")
      .insert({
        org_id: ctx.org.id,
        animal_id: input.animal_id,
        input_text: input.text,
        image_count: input.images.length,
        result: { ...out.result, pharma_removed: out.pharma_removed },
        urgency: out.urgency,
        red_flags: out.red_flags.map((f) => f.key),
        model: out.model,
      })
      .select("id, created_at")
      .single();
    if (error) throw error;
    await logEvent(ctx, "ai.analysis", "ai_analysis", saved.id, { urgency: out.urgency, images: input.images.length, animal_id: input.animal_id });

    return NextResponse.json({
      id: saved.id,
      created_at: saved.created_at,
      result: out.result,
      urgency: out.urgency,
      red_flags: out.red_flags,
      pharma_removed: out.pharma_removed,
      remaining: typeof remaining === "number" ? remaining : null,
    });
  } catch (e) {
    return jsonError(e);
  }
}
