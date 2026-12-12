import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { jsonError } from "@/server/http";
import { storeAttachment } from "@/server/attachments";

const fields = z.object({
  entity_type: z.enum(["animal", "inspection", "incident", "health_event"]),
  entity_id: z.uuid(),
  caption: z.string().max(300).optional(),
  client_uuid: z.uuid().optional().or(z.literal("").transform(() => undefined)),
  set_profile: z.enum(["1"]).optional(),
});

/** Subida de fotos y documentos (multipart). El archivo se valida por su firma, no por su extensión. */
export async function POST(req: NextRequest) {
  try {
    const ctx = await authorize("records:create");
    const fd = await req.formData();
    const file = fd.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Falta el archivo." }, { status: 400 });
    const v = fields.parse({
      entity_type: fd.get("entity_type"),
      entity_id: fd.get("entity_id"),
      caption: fd.get("caption") ?? undefined,
      client_uuid: fd.get("client_uuid") ?? undefined,
      set_profile: fd.get("set_profile") ?? undefined,
    });
    const res = await storeAttachment(ctx, { entityType: v.entity_type, entityId: v.entity_id, file, caption: v.caption, clientUuid: v.client_uuid });
    if (v.set_profile && v.entity_type === "animal" && can(ctx.role, "animals:write") && res.path.endsWith(".pdf") === false) {
      const { error } = await ctx.supabase.from("animals").update({ photo_path: res.path }).eq("org_id", ctx.org.id).eq("id", v.entity_id);
      if (error) throw error;
    }
    if (v.entity_type === "animal") revalidatePath(`/animals/${v.entity_id}`);
    return NextResponse.json({ id: res.id, duplicate: res.duplicate });
  } catch (e) {
    return jsonError(e);
  }
}
