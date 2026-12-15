import { authorizeRead } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { formatDateIn, formatDateTime, formatMoney, formatNumber } from "@/lib/format";
import { uuid } from "@/lib/validation/schemas";
import { maskImei } from "@/modules/customers/schema";
import { renderReceipt } from "@/modules/repairs/receipt-pdf";
import { STATUS_LABELS } from "@/modules/repairs/status";

export const maxDuration = 60;

/** Comprobante PDF de la orden (recepción o entrega). Solo usuarios del negocio con acceso a reparaciones. */
export async function GET(_req: Request, { params }: RouteContext<"/repairs/[id]/receipt">) {
  try {
    const ctx = await authorizeRead("repairs:read");
    const { id } = await params;
    if (!uuid.safeParse(id).success) throw new AppError("No encontrado.", 404);
    const { supabase, tenant } = ctx;

    const { data: o } = await supabase
      .from("repair_orders")
      .select("*, customers(full_name, phone, document_id), devices(brand, model, color, imei, serial_number)")
      .eq("id", id)
      .eq("tenant_id", tenant.id)
      .maybeSingle();
    if (!o) throw new AppError("No encontrado.", 404);

    const [{ data: biz }, { data: parts }, { data: warranty }] = await Promise.all([
      supabase.from("tenants").select("name, legal_name, tax_id, address, city, phone, email, receipt_terms, is_demo").eq("id", tenant.id).single(),
      supabase.from("repair_parts").select("description, quantity, unit_price").eq("repair_order_id", id).is("reverted_at", null).order("created_at"),
      supabase.from("warranties").select("ends_at, conditions, status").eq("repair_order_id", id).maybeSingle(),
    ]);

    let signaturePng: Uint8Array | null = null;
    if (o.intake_signature_path) {
      const dl = await supabase.storage.from("nexus").download(o.intake_signature_path);
      if (dl.data) signaturePng = new Uint8Array(await dl.data.arrayBuffer());
    }

    const tz = tenant.timezone;
    const total = o.final_price ?? o.quoted_price;
    const balance = total === null ? null : Math.max(0, total - o.amount_paid);
    const pdf = await renderReceipt({
      business: {
        name: biz?.name ?? tenant.name,
        legalName: biz?.legal_name ?? null,
        taxId: biz?.tax_id ?? null,
        address: [biz?.address, biz?.city].filter(Boolean).join(", ") || null,
        phone: biz?.phone ?? null,
        email: biz?.email ?? null,
      },
      orderNumber: o.order_number,
      statusLabel: STATUS_LABELS[o.status],
      receivedAt: formatDateTime(o.received_at, tz),
      estimatedDelivery: o.estimated_delivery_at ? formatDateIn(o.estimated_delivery_at, tz) : null,
      deliveredAt: o.delivered_at ? formatDateTime(o.delivered_at, tz) : null,
      customer: { name: o.customers?.full_name ?? "", phone: o.contact_phone ?? o.customers?.phone ?? null, document: o.customers?.document_id ?? null },
      device: { label: `${o.devices?.brand ?? ""} ${o.devices?.model ?? ""}`.trim(), color: o.devices?.color ?? null, imeiMasked: maskImei(o.devices?.imei), serial: o.devices?.serial_number ?? null },
      reportedIssue: o.reported_issue,
      intakeCondition: o.intake_condition,
      accessories: o.accessories,
      diagnosis: o.diagnosis,
      workPerformed: o.work_performed,
      parts: (parts ?? []).map((p) => ({ description: p.description, quantity: formatNumber(p.quantity), amount: formatMoney(p.quantity * p.unit_price) })),
      quoted: o.quoted_price !== null ? formatMoney(o.quoted_price) : null,
      final: o.final_price !== null ? formatMoney(o.final_price) : null,
      paid: formatMoney(o.amount_paid),
      balance: balance ? formatMoney(balance) : null,
      warranty:
        warranty && warranty.status !== "voided"
          ? `Vigente hasta el ${formatDateIn(warranty.ends_at, tz)}.${warranty.conditions ? ` ${warranty.conditions}` : ""}`
          : o.status !== "delivered" && o.warranty_days > 0
            ? `${o.warranty_days} días desde la entrega.`
            : null,
      terms: biz?.receipt_terms ?? null,
      acceptedAt: o.customer_accepted_at ? formatDateTime(o.customer_accepted_at, tz) : null,
      signaturePng,
      generatedAt: formatDateTime(new Date().toISOString(), tz),
      isDemo: Boolean(biz?.is_demo),
    });
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${o.order_number}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    const status = e instanceof AppError ? e.status : 500;
    if (status === 500) console.error("[nexus] receipt", e);
    return new Response(e instanceof AppError ? e.message : "No se pudo generar el comprobante.", { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
