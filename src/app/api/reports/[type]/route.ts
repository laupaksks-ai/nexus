import { createHash, randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { authorize } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { formatDateTime } from "@/lib/format";
import { jsonError } from "@/server/http";
import { logEvent } from "@/server/lookups";
import { REPORTS, type ReportType } from "@/server/reports/loaders";
import { renderReport } from "@/server/reports/render";

export const maxDuration = 60;

/** Genera un informe PDF. Cada emisión queda en la auditoría con su código de verificación. */
export async function GET(req: NextRequest, { params }: RouteContext<"/api/reports/[type]">) {
  try {
    const ctx = await authorize("reports:generate");
    const { type } = await params;
    if (!(type in REPORTS)) throw new AppError("Tipo de informe inexistente.", 404);
    const def = REPORTS[type as ReportType];
    const sp = req.nextUrl.searchParams;
    const model = await def.load(ctx, { id: sp.get("id"), from: sp.get("from"), to: sp.get("to"), establishment: sp.get("establishment") });

    const reportId = randomUUID();
    const digest = createHash("sha256").update(JSON.stringify(model)).digest("hex");
    const code = `${reportId.slice(0, 4)}-${reportId.slice(4, 8)}-${digest.slice(0, 4)}`.toUpperCase();
    const pdf = await renderReport(model, {
      orgName: ctx.org.name,
      orgRegion: ctx.org.region,
      isDemo: ctx.org.is_demo,
      generatedAt: formatDateTime(new Date().toISOString(), ctx.org.timezone),
      generatedBy: ctx.profile?.full_name ?? ctx.user.email,
      professionalId: ctx.profile?.professional_id ?? null,
      code,
    });
    await logEvent(ctx, "report.generated", model.entityId ? type : "report", model.entityId ?? null, {
      report: type,
      code,
      sha256: digest,
      from: sp.get("from"),
      to: sp.get("to"),
      establishment: sp.get("establishment"),
    });
    const filename = `vetguard-${type}-${new Date().toISOString().slice(0, 10)}-${code}.pdf`;
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${sp.get("download") ? "attachment" : "inline"}; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return jsonError(e);
  }
}
