"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize, authorizeRead } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { uuid } from "@/lib/validation/schemas";
import { customerSchema, deviceSchema } from "./schema";

export interface DuplicateCandidate {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  reason: "phone" | "email" | "name";
}

export interface CustomerOption {
  id: string;
  full_name: string;
  phone: string | null;
}

/** Posibles duplicados (mismo teléfono normalizado, correo o nombre muy parecido). */
export async function findDuplicatesAction(input: { full_name: string; phone?: string | null; email?: string | null; excludeId?: string | null }): Promise<ActionResult<DuplicateCandidate[]>> {
  try {
    const ctx = await authorizeRead("customers:read");
    const name = z.string().trim().max(120).parse(input.full_name ?? "");
    const phone = z.string().trim().max(40).nullable().optional().parse(input.phone) ?? null;
    const email = z.string().trim().max(120).nullable().optional().parse(input.email) ?? null;
    const exclude = input.excludeId ? uuid.parse(input.excludeId) : null;
    if (name.length < 3 && !phone && !email) return { ok: true, data: [] };
    const { data, error } = await ctx.supabase.rpc("find_customer_duplicates", {
      p_tenant: ctx.tenant.id,
      p_name: name,
      p_phone: phone,
      p_email: email,
      p_exclude: exclude,
    });
    if (error) throw error;
    return {
      ok: true,
      data: (data ?? []).map((d) => ({ id: d.id!, full_name: d.full_name!, phone: d.phone, email: d.email, reason: (d.reason ?? "name") as DuplicateCandidate["reason"] })),
    };
  } catch (e) {
    return fail(e);
  }
}

/** Búsqueda rápida para selectores (nueva orden, referido). */
export async function searchCustomerOptionsAction(query: string): Promise<ActionResult<CustomerOption[]>> {
  try {
    const ctx = await authorizeRead("customers:read");
    const q = z.string().trim().max(80).parse(query ?? "");
    const { data, error } = await ctx.supabase.rpc("search_customers", { p_tenant: ctx.tenant.id, p_query: q || null, p_limit: 8 });
    if (error) throw error;
    return { ok: true, data: (data ?? []).map((c) => ({ id: c.id!, full_name: c.full_name!, phone: c.phone })) };
  } catch (e) {
    return fail(e);
  }
}

export async function createCustomerAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("customers:write");
    const input = customerSchema.parse(formObject(formData));
    const { data, error } = await ctx.supabase
      .from("customers")
      .insert({ ...input, tenant_id: ctx.tenant.id })
      .select("id")
      .single();
    if (error) throw error;
    revalidatePath("/customers");
    return { ok: true, data: { id: data.id }, message: "Cliente creado." };
  } catch (e) {
    return fail(e);
  }
}

export async function updateCustomerAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("customers:write");
    const customerId = uuid.parse(id);
    const input = customerSchema.parse(formObject(formData));
    if (input.referred_by === customerId) return { ok: false, error: "Un cliente no puede referirse a sí mismo.", fieldErrors: { referred_by: ["No puede ser el mismo cliente."] } };
    const { error, count } = await ctx.supabase.from("customers").update(input, { count: "exact" }).eq("id", customerId).eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "El cliente no existe o no tenés acceso." };
    revalidatePath("/customers");
    revalidatePath(`/customers/${customerId}`);
    return { ok: true, data: undefined, message: "Cliente actualizado." };
  } catch (e) {
    return fail(e);
  }
}

export async function setCustomerArchivedAction(id: string, archived: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("customers:write");
    const customerId = uuid.parse(id);
    const { error, count } = await ctx.supabase
      .from("customers")
      .update({ archived_at: archived ? new Date().toISOString() : null }, { count: "exact" })
      .eq("id", customerId)
      .eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "El cliente no existe o no tenés acceso." };
    revalidatePath("/customers");
    revalidatePath(`/customers/${customerId}`);
    return { ok: true, data: undefined, message: archived ? "Cliente archivado." : "Cliente restaurado." };
  } catch (e) {
    return fail(e);
  }
}

/** Solo clientes sin órdenes: los que tienen historial se archivan (la base lo impide igual). */
export async function deleteCustomerAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("customers:delete");
    const customerId = uuid.parse(id);
    const { error, count } = await ctx.supabase.from("customers").delete({ count: "exact" }).eq("id", customerId).eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "El cliente no existe o no tenés acceso." };
    revalidatePath("/customers");
    return { ok: true, data: undefined, message: "Cliente eliminado." };
  } catch (e) {
    return fail(e);
  }
}

export async function saveDeviceAction(customerId: string, deviceId: string | null, formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("customers:write");
    const cid = uuid.parse(customerId);
    const input = deviceSchema.parse(formObject(formData));
    if (deviceId) {
      const did = uuid.parse(deviceId);
      // El formulario de edición no recibe el IMEI completo: vacío = conservar el actual, salvo que se pida quitarlo.
      const { imei, ...rest } = input;
      const patch = imei || formData.get("clear_imei") === "on" ? { ...rest, imei } : rest;
      const { error, count } = await ctx.supabase.from("devices").update(patch, { count: "exact" }).eq("id", did).eq("customer_id", cid).eq("tenant_id", ctx.tenant.id);
      if (error) throw error;
      if (!count) return { ok: false, error: "El equipo no existe o no tenés acceso." };
      revalidatePath(`/customers/${cid}`);
      return { ok: true, data: { id: did }, message: "Equipo actualizado." };
    }
    const { data, error } = await ctx.supabase
      .from("devices")
      .insert({ ...input, customer_id: cid, tenant_id: ctx.tenant.id })
      .select("id")
      .single();
    if (error) throw error;
    revalidatePath(`/customers/${cid}`);
    return { ok: true, data: { id: data.id }, message: "Equipo agregado." };
  } catch (e) {
    return fail(e);
  }
}

export interface DeviceOption {
  id: string;
  brand: string;
  model: string;
  color: string | null;
  imei_last4: string | null;
}

/** Equipos de un cliente (para elegir al recibir). El IMEI vuelve enmascarado. */
export async function listCustomerDevicesAction(customerId: string): Promise<ActionResult<DeviceOption[]>> {
  try {
    const ctx = await authorizeRead("repairs:read");
    const { data, error } = await ctx.supabase
      .from("devices")
      .select("id, brand, model, color, imei")
      .eq("customer_id", uuid.parse(customerId))
      .eq("tenant_id", ctx.tenant.id)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return { ok: true, data: (data ?? []).map((d) => ({ id: d.id, brand: d.brand, model: d.model, color: d.color, imei_last4: d.imei ? d.imei.slice(-4) : null })) };
  } catch (e) {
    return fail(e);
  }
}
