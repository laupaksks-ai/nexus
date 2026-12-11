import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorizeFor } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { jsonError } from "@/server/http";
import { logEvent } from "@/server/lookups";
import { ConflictError, createHealthEvent, createIncident, createInspection, createNote, type CreateResult } from "@/server/records";

const bodySchema = z.object({
  org_id: z.uuid(),
  items: z
    .array(
      z.object({
        client_uuid: z.uuid(),
        type: z.enum(["inspection", "note", "incident", "health_event"]),
        payload: z.record(z.string(), z.unknown()),
        force: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(20),
});

const CREATORS = { inspection: createInspection, incident: createIncident, note: createNote, health_event: createHealthEvent } as const;

/**
 * Recibe registros cargados sin conexión. Cada uno se procesa por separado:
 * un error en uno no frena al resto. Es idempotente por client_uuid.
 */
export async function POST(req: NextRequest) {
  try {
    const body = bodySchema.parse(await req.json());
    const ctx = await authorizeFor(body.org_id, "records:create");
    const results = [];
    let created = 0;
    for (const item of body.items) {
      try {
        // El client_uuid del registro manda sobre el del payload.
        const raw = { ...item.payload, client_uuid: item.client_uuid };
        const r: CreateResult = await CREATORS[item.type](ctx, raw, { force: Boolean(item.force) });
        if (!r.duplicate) created += 1;
        results.push({ client_uuid: item.client_uuid, status: r.duplicate ? "duplicate" : "created", id: r.id });
      } catch (e) {
        if (e instanceof ConflictError) results.push({ client_uuid: item.client_uuid, status: "conflict", message: e.message });
        else {
          const message = e instanceof AppError ? e.message : e instanceof z.ZodError ? (e.issues[0]?.message ?? "Datos inválidos.") : "No se pudo guardar el registro.";
          if (!(e instanceof AppError) && !(e instanceof z.ZodError)) console.error("[vetguard] sync item", e);
          results.push({ client_uuid: item.client_uuid, status: "error", message });
        }
      }
    }
    if (created > 0) {
      await logEvent(ctx, "sync.batch", "organization", ctx.org.id, { created, received: body.items.length });
      revalidatePath("/", "layout");
    }
    return NextResponse.json({ results });
  } catch (e) {
    return jsonError(e);
  }
}
