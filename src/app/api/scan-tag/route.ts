import { NextResponse, type NextRequest } from "next/server";
import { authorize } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { tagScanRequestSchema } from "@/lib/validation/schemas";
import { verifyImages } from "@/server/ai-images";
import { jsonError } from "@/server/http";
import { AI_DAILY_LIMIT, aiConfigured, scanTagImage } from "@/server/intelligence";

export const maxDuration = 60;

/** Lectura de caravanas / microchips en una foto y búsqueda del animal correspondiente. */
export async function POST(req: NextRequest) {
  try {
    const ctx = await authorize("ai:use");
    if (!aiConfigured()) throw new AppError("La lectura por foto requiere configurar ANTHROPIC_API_KEY. Ingresá el número manualmente.", 503);
    const { image } = tagScanRequestSchema.parse(await req.json());
    verifyImages([image]);
    const { error: quotaError } = await ctx.supabase.rpc("consume_ai_quota", { p_org: ctx.org.id, p_limit: AI_DAILY_LIMIT });
    if (quotaError) throw quotaError;
    const read = await scanTagImage(image);
    const values = [...new Set(read.candidates.map((c) => c.value.trim()).filter((v) => v.length >= 2 && v.length <= 60))].slice(0, 6);
    const matches: { id: string; code: string; name: string | null; tag_number: string | null; microchip: string | null; matched: string }[] = [];
    for (const v of values) {
      const clean = v.replace(/[^0-9A-Za-z-]/g, "");
      if (!clean) continue;
      const { data } = await ctx.supabase
        .from("animals")
        .select("id, code, name, tag_number, microchip")
        .eq("org_id", ctx.org.id)
        .or(`tag_number.ilike.${clean},microchip.ilike.${clean},code.ilike.${clean}`)
        .limit(3);
      for (const a of data ?? []) if (!matches.some((m) => m.id === a.id)) matches.push({ ...a, matched: v });
    }
    return NextResponse.json({ candidates: read.candidates, notes: read.notes, matches });
  } catch (e) {
    return jsonError(e);
  }
}
