"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize, authorizeRead } from "@/lib/auth/session";
import { zonedDateToIso } from "@/lib/dates";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { reasonSchema, uuid } from "@/lib/validation/schemas";
import { cancelSchema, MAX_PHOTO_BYTES, newRepairSchema, partSchema, paymentSchema, PHOTO_KINDS, PHOTO_TYPES, repairUpdateSchema, statusChangeSchema } from "./schema";
import { isRepairStatus } from "./status";

const BUCKET = "nexus";

function revalidateOrder(id: string) {
  revalidatePath("/repairs");
  revalidatePath(`/repairs/${id}`);
  revalidatePath("/dashboard");
}

/** Separa "device.brand" → { device: { brand } } (FormData plano). */
function nest(obj: Record<string, string | string[]>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const [head, tail] = k.split(".", 2);
    if (tail) ((out[head!] ??= {}) as Record<string, unknown>)[tail] = v;
    else out[k] = v;
  }
  return out;
}

export async function createRepairOrderAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("repairs:write");
    const input = newRepairSchema.parse(nest(formObject(formData)));
    const { device_id, device, customer_id, estimated_delivery_at, customer_accepted, ...order } = input;
    const { data, error } = await ctx.supabase.rpc("create_repair_order", {
      p_tenant: ctx.tenant.id,
      p_customer: customer_id,
      p_device_id: device_id,
      p_device: device_id ? {} : (device ?? {}),
      p_order: {
        ...order,
        estimated_delivery_at: estimated_delivery_at ? zonedDateToIso(estimated_delivery_at, ctx.tenant.timezone) : null,
        customer_accepted,
      },
    });
    if (error) throw error;
    revalidatePath("/repairs");
    revalidatePath("/dashboard");
    revalidatePath(`/customers/${customer_id}`);
    return { ok: true, data: { id: data }, message: "Orden creada." };
  } catch (e) {
    return fail(e);
  }
}

export async function updateRepairOrderAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("repairs:write");
    const orderId = uuid.parse(id);
    const { data: current } = await ctx.supabase.from("repair_orders").select("status").eq("id", orderId).eq("tenant_id", ctx.tenant.id).maybeSingle();
    if (!current) return { ok: false, error: "La orden no existe o no tenés acceso." };
    if (current.status === "delivered" || current.status === "canceled") {
      // Orden cerrada: solo las notas internas siguen editables.
      const notes = repairUpdateSchema.shape.notes.parse(formData.get("notes"));
      const { error } = await ctx.supabase.from("repair_orders").update({ notes }).eq("id", orderId).eq("tenant_id", ctx.tenant.id);
      if (error) throw error;
      revalidateOrder(orderId);
      return { ok: true, data: undefined, message: "Notas actualizadas." };
    }
    const { estimated_delivery_at, warranty_policy_id, ...input } = repairUpdateSchema.parse(formObject(formData));
    // Los días de garantía salen de la política elegida (ninguna = sin garantía).
    let warranty_days = 0;
    if (warranty_policy_id) {
      const { data: policy } = await ctx.supabase.from("warranty_policies").select("days").eq("id", warranty_policy_id).eq("tenant_id", ctx.tenant.id).maybeSingle();
      if (!policy) return { ok: false, error: "La política de garantía no es válida.", fieldErrors: { warranty_policy_id: ["No válida."] } };
      warranty_days = policy.days;
    }
    const { error, count } = await ctx.supabase
      .from("repair_orders")
      .update(
        {
          ...input,
          warranty_policy_id,
          warranty_days,
          estimated_delivery_at: estimated_delivery_at ? zonedDateToIso(estimated_delivery_at, ctx.tenant.timezone) : null,
        },
        { count: "exact" },
      )
      .eq("id", orderId)
      .eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "La orden no existe o no tenés acceso." };
    revalidateOrder(orderId);
    return { ok: true, data: undefined, message: "Orden actualizada." };
  } catch (e) {
    return fail(e);
  }
}

export async function changeRepairStatusAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("repairs:write");
    const orderId = uuid.parse(id);
    const input = statusChangeSchema.parse(formObject(formData));
    if (!isRepairStatus(input.status)) throw new AppError("Estado inválido.");
    const { error } = await ctx.supabase.rpc("change_repair_status", {
      p_order: orderId,
      p_status: input.status,
      p_note: input.note,
      p_allow_debt: input.allow_debt,
    });
    if (error) throw error;
    revalidateOrder(orderId);
    revalidatePath("/warranties");
    return { ok: true, data: undefined, message: input.status === "delivered" ? "Equipo entregado." : "Estado actualizado." };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelRepairOrderAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("repairs:write");
    const orderId = uuid.parse(id);
    const input = cancelSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("cancel_repair_order", { p_order: orderId, p_reason: input.reason, p_restock: input.restock });
    if (error) throw error;
    revalidateOrder(orderId);
    revalidatePath("/inventory");
    return { ok: true, data: undefined, message: "Orden cancelada." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteRepairOrderAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("repairs:delete");
    const orderId = uuid.parse(id);
    const reason = reasonSchema.parse(formData.get("reason"));
    const { error } = await ctx.supabase.rpc("delete_repair_order", { p_order: orderId, p_reason: reason });
    if (error) throw error;
    revalidatePath("/repairs");
    revalidatePath("/dashboard");
    return { ok: true, data: undefined, message: "Orden eliminada. Quedó registrada en la auditoría." };
  } catch (e) {
    return fail(e);
  }
}

// ── Repuestos ───────────────────────────────────────────────────────────────

export interface ProductOption {
  id: string;
  name: string;
  sku: string | null;
  stock: number;
  sale_price: number;
  compatible: string | null;
}

export async function searchProductOptionsAction(query: string): Promise<ActionResult<ProductOption[]>> {
  try {
    const ctx = await authorizeRead("inventory:read");
    const q = z.string().trim().max(80).parse(query ?? "");
    let req = ctx.supabase
      .from("products")
      .select("id, name, sku, stock, sale_price, compatible_brand, compatible_model")
      .eq("tenant_id", ctx.tenant.id)
      .eq("is_active", true)
      .order("name")
      .limit(10);
    const term = q
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[%_,()]/g, " ")
      .trim();
    if (term) req = req.like("search", `%${term}%`);
    const { data, error } = await req;
    if (error) throw error;
    return {
      ok: true,
      data: (data ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        stock: p.stock,
        sale_price: p.sale_price,
        compatible: [p.compatible_brand, p.compatible_model].filter(Boolean).join(" ") || null,
      })),
    };
  } catch (e) {
    return fail(e);
  }
}

export async function addRepairPartAction(orderId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("repairs:write");
    const id = uuid.parse(orderId);
    const input = partSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("add_repair_part", {
      p_order: id,
      p_product: input.product_id,
      p_quantity: input.quantity,
      p_unit_price: input.unit_price,
      p_description: input.description,
      p_unit_cost: input.product_id ? null : input.unit_cost,
    });
    if (error) throw error;
    revalidateOrder(id);
    revalidatePath("/inventory");
    return { ok: true, data: undefined, message: input.product_id ? "Repuesto agregado y descontado del stock." : "Repuesto externo agregado." };
  } catch (e) {
    return fail(e);
  }
}

export async function removeRepairPartAction(orderId: string, partId: string, restock: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("repairs:write");
    const id = uuid.parse(orderId);
    const { error } = await ctx.supabase.rpc("remove_repair_part", { p_part: uuid.parse(partId), p_restock: restock });
    if (error) throw error;
    revalidateOrder(id);
    revalidatePath("/inventory");
    return { ok: true, data: undefined, message: restock ? "Repuesto quitado y devuelto al stock." : "Repuesto quitado (sin devolver al stock)." };
  } catch (e) {
    return fail(e);
  }
}

// ── Pagos ───────────────────────────────────────────────────────────────────

export async function registerPaymentAction(orderId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("payments:register");
    const id = uuid.parse(orderId);
    const input = paymentSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("register_payment", {
      p_order: id,
      p_amount: input.amount,
      p_method: input.method_id,
      p_reference: input.reference,
      p_notes: input.notes,
      p_idempotency_key: input.idempotency_key,
    });
    if (error) throw error;
    revalidateOrder(id);
    return { ok: true, data: undefined, message: "Pago registrado." };
  } catch (e) {
    return fail(e);
  }
}

export async function voidPaymentAction(orderId: string, paymentId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("payments:void");
    const id = uuid.parse(orderId);
    const reason = reasonSchema.parse(formData.get("reason"));
    const { error } = await ctx.supabase.rpc("void_payment", { p_payment: uuid.parse(paymentId), p_reason: reason });
    if (error) throw error;
    revalidateOrder(id);
    return { ok: true, data: undefined, message: "Pago anulado." };
  } catch (e) {
    return fail(e);
  }
}

// ── Fotos y firma ───────────────────────────────────────────────────────────

function sniffImage(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") return "image/webp";
  return null;
}

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export async function uploadRepairPhotoAction(orderId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("repairs:write");
    const id = uuid.parse(orderId);
    const file = formData.get("file");
    const kind = z.enum(PHOTO_KINDS).catch("other").parse(formData.get("kind"));
    const caption = z.string().trim().max(200).optional().catch(undefined).parse(formData.get("caption") ?? undefined) || null;
    if (!(file instanceof File) || file.size === 0) throw new AppError("Elegí una foto.");
    if (file.size > MAX_PHOTO_BYTES) throw new AppError("La foto es demasiado grande (máximo 3,5 MB después de comprimir).");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffImage(bytes);
    if (!type || !(PHOTO_TYPES as readonly string[]).includes(type)) throw new AppError("Formato no admitido: subí una imagen JPG, PNG o WebP.");

    const { data: order } = await ctx.supabase.from("repair_orders").select("id").eq("id", id).eq("tenant_id", ctx.tenant.id).maybeSingle();
    if (!order) throw new AppError("La orden no existe o no tenés acceso.");

    const path = `${ctx.tenant.id}/repairs/${id}/${randomUUID()}.${EXT[type]}`;
    const up = await ctx.supabase.storage.from(BUCKET).upload(path, bytes, { contentType: type, upsert: false });
    if (up.error) throw new AppError("No se pudo subir la foto. Verificá que el almacenamiento esté configurado (ver README).");
    const { error } = await ctx.supabase
      .from("repair_photos")
      .insert({ tenant_id: ctx.tenant.id, repair_order_id: id, storage_path: path, kind, caption, size_bytes: bytes.byteLength });
    if (error) {
      await ctx.supabase.storage.from(BUCKET).remove([path]);
      throw error;
    }
    revalidatePath(`/repairs/${id}`);
    return { ok: true, data: undefined, message: "Foto agregada." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteRepairPhotoAction(orderId: string, photoId: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("repairs:write");
    const id = uuid.parse(orderId);
    const { data: photo, error } = await ctx.supabase
      .from("repair_photos")
      .delete()
      .eq("id", uuid.parse(photoId))
      .eq("repair_order_id", id)
      .eq("tenant_id", ctx.tenant.id)
      .select("storage_path")
      .maybeSingle();
    if (error) throw error;
    if (!photo) return { ok: false, error: "La foto no existe o no tenés acceso." };
    await ctx.supabase.storage.from(BUCKET).remove([photo.storage_path]);
    revalidatePath(`/repairs/${id}`);
    return { ok: true, data: undefined, message: "Foto eliminada." };
  } catch (e) {
    return fail(e);
  }
}

/** Firma del cliente dibujada en pantalla (PNG en data URL). */
export async function saveSignatureAction(orderId: string, dataUrl: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("repairs:write");
    const id = uuid.parse(orderId);
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ""));
    if (!m || m[1]!.length > 700_000) throw new AppError("La firma no es válida.");
    const bytes = Uint8Array.from(Buffer.from(m[1]!, "base64"));
    if (sniffImage(bytes) !== "image/png") throw new AppError("La firma no es válida.");
    const path = `${ctx.tenant.id}/repairs/${id}/signature-${randomUUID()}.png`;
    const up = await ctx.supabase.storage.from(BUCKET).upload(path, bytes, { contentType: "image/png", upsert: false });
    if (up.error) throw new AppError("No se pudo guardar la firma. Verificá que el almacenamiento esté configurado (ver README).");
    const { error } = await ctx.supabase.rpc("set_repair_signature", { p_order: id, p_path: path });
    if (error) {
      await ctx.supabase.storage.from(BUCKET).remove([path]);
      throw error;
    }
    revalidatePath(`/repairs/${id}`);
    return { ok: true, data: undefined, message: "Firma registrada." };
  } catch (e) {
    return fail(e);
  }
}
