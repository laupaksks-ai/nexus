import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { authorizeFor } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { jsonError } from "@/server/http";
import { storeAttachment, type EntityType } from "@/server/attachments";

const fields = z.object({
  org_id: z.uuid(),
  photo_uuid: z.uuid(),
  entity_uuid: z.uuid(),
  entity_type: z.enum(["inspection", "note", "incident", "health_event"]),
});

const TABLE = { inspection: "inspections", incident: "incidents", health_event: "health_events", note: "animal_notes" } as const;

/** Sube una foto tomada sin conexión, una vez que su registro ya llegó al servidor. */
export async function POST(req: NextRequest) {
  try {
    const fd = await req.formData();
    const v = fields.parse({ org_id: fd.get("org_id"), photo_uuid: fd.get("photo_uuid"), entity_uuid: fd.get("entity_uuid"), entity_type: fd.get("entity_type") });
    const file = fd.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Falta el archivo." }, { status: 400 });
    const ctx = await authorizeFor(v.org_id, "records:create");

    const { data, error } = await ctx.supabase.from(TABLE[v.entity_type]).select("id, animal_id").eq("org_id", ctx.org.id).eq("client_uuid", v.entity_uuid).maybeSingle();
    if (error) throw error;
    const row = data as { id: string; animal_id: string | null } | null;
    if (!row) throw new AppError("El registro de esta foto todavía no llegó al servidor.", 409);

    // Las observaciones no tienen adjuntos propios: la foto queda en la ficha del animal.
    let entityType: EntityType;
    let entityId: string;
    if (v.entity_type === "note") {
      if (!row.animal_id) throw new AppError("La observación no tiene animal asociado.");
      entityType = "animal";
      entityId = row.animal_id;
    } else {
      entityType = v.entity_type;
      entityId = row.id;
    }
    const res = await storeAttachment(ctx, { entityType, entityId, file, clientUuid: v.photo_uuid, caption: "Foto cargada sin conexión" });
    return NextResponse.json({ id: res.id, duplicate: res.duplicate });
  } catch (e) {
    return jsonError(e);
  }
}
