import type { NextRequest } from "next/server";
import { authorize } from "@/lib/auth/session";
import { toCsv } from "@/lib/csv";
import { todayIn } from "@/lib/dates";
import { HEALTH_STATUS, SEX_LABELS } from "@/lib/labels";
import { exportAnimals, parseAnimalFilters } from "@/server/animals";
import { csvResponse, jsonError } from "@/server/http";
import { logEvent } from "@/server/lookups";

export async function GET(req: NextRequest) {
  try {
    const ctx = await authorize("data:export");
    const filters = parseAnimalFilters(Object.fromEntries(req.nextUrl.searchParams));
    const rows = await exportAnimals(ctx, filters);
    const csv = toCsv(
      ["Identificador", "Nombre", "Especie", "Raza", "Sexo", "Nacimiento", "Fecha estimada", "Pelaje", "Caravana", "Microchip", "Establecimiento", "Ubicación", "Estado sanitario", "Propietario", "Baja"],
      rows.map((a) => [
        a.code,
        a.name,
        a.species?.name,
        a.breed,
        SEX_LABELS[a.sex],
        a.birth_date,
        a.birth_date_estimated ? "sí" : "no",
        a.color,
        a.tag_number,
        a.microchip,
        a.establishments?.name,
        a.location_detail,
        HEALTH_STATUS[a.health_status].label,
        a.owner_name,
        a.archived_at ? a.archived_at.slice(0, 10) : "",
      ]),
    );
    await logEvent(ctx, "data.exported", "animals", null, { rows: rows.length, filters });
    return csvResponse(csv, `vetguard-animales-${todayIn(ctx.org.timezone)}.csv`);
  } catch (e) {
    return jsonError(e);
  }
}
