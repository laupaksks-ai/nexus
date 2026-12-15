"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { ACTIVE_TENANT_COOKIE, authorize, getTenantContext, requireUser } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { tenantCreateSchema, tenantUpdateSchema, uuidSchema } from "@/lib/validation/schemas";

const COOKIE_OPTS = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 };

async function activate(tenantId: string) {
  (await cookies()).set(ACTIVE_TENANT_COOKIE, tenantId, COOKIE_OPTS);
}

export async function createTenantAction(formData: FormData): Promise<ActionResult<{ tenantId: string }>> {
  try {
    const input = tenantCreateSchema.parse(formObject(formData));
    const { supabase } = await requireUser();
    const { data, error } = await supabase.rpc("create_tenant", {
      p_name: input.name,
      p_slug: input.slug,
      p_phone: input.phone ?? null,
      p_address: input.address ?? null,
      p_city: input.city ?? null,
      p_timezone: input.timezone,
      p_owner_is_barber: input.ownerIsBarber,
    });
    if (error) {
      if (error.message.includes("slug_taken")) return { ok: false, error: "Ese enlace ya está en uso.", fieldErrors: { slug: ["Ya está en uso. Probá con otro."] } };
      throw error;
    }
    await activate(data as string);
    revalidatePath("/", "layout");
    return { ok: true, data: { tenantId: data as string }, message: "¡Barbería creada! Tu prueba gratuita ya está activa." };
  } catch (e) {
    return fail(e);
  }
}

export async function createDemoTenantAction(): Promise<ActionResult<{ tenantId: string }>> {
  try {
    const { supabase } = await requireUser();
    const { data, error } = await supabase.rpc("create_demo_tenant");
    if (error) throw error;
    await activate(data as string);
    revalidatePath("/", "layout");
    return { ok: true, data: { tenantId: data as string }, message: "Barbería de demostración creada con datos ficticios." };
  } catch (e) {
    return fail(e);
  }
}

export async function switchTenantAction(tenantId: string): Promise<ActionResult> {
  try {
    const id = uuidSchema.parse(tenantId);
    const ctx = await getTenantContext();
    if (!ctx || !ctx.memberships.some((m) => m.tenant.id === id)) {
      return { ok: false, error: "No pertenecés a esa barbería." };
    }
    await activate(id);
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function updateTenantAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("tenant:update");
    const input = tenantUpdateSchema.parse(formObject(formData));
    const { data, error } = await ctx.supabase
      .from("tenants")
      .update({
        name: input.name,
        slug: input.slug,
        phone: input.phone ?? null,
        email: input.email ?? null,
        address: input.address ?? null,
        city: input.city ?? null,
        timezone: input.timezone,
      })
      .eq("id", ctx.tenant.id)
      .select("id");
    if (error) {
      if (error.code === "23505") return { ok: false, error: "Ese enlace ya está en uso.", fieldErrors: { slug: ["Ya está en uso."] } };
      throw error;
    }
    if (!data?.length) return { ok: false, error: "No tenés permisos para editar esta barbería." };
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "Datos de la barbería actualizados." };
  } catch (e) {
    return fail(e);
  }
}
