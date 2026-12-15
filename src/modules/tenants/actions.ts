"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ACTIVE_TENANT_COOKIE, authorize, getTenantContext, requireUser } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { inviteSchema, roleChangeSchema, tenantCreateSchema, tenantUpdateSchema } from "@/lib/validation/schemas";

const COOKIE_OPTS = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 };

async function setActiveTenant(tenantId: string) {
  (await cookies()).set(ACTIVE_TENANT_COOKIE, tenantId, COOKIE_OPTS);
}

async function roleId(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], key: string): Promise<string> {
  const { data, error } = await supabase.from("roles").select("id").eq("key", key).is("tenant_id", null).single();
  if (error || !data) throw new AppError("Rol inválido.");
  return data.id as string;
}

/** Alta de un negocio: el usuario queda como propietario y empieza la prueba gratuita. */
export async function createTenantAction(formData: FormData): Promise<ActionResult<{ tenantId: string }>> {
  try {
    const { supabase } = await requireUser();
    const input = tenantCreateSchema.parse({
      name: formData.get("name"),
      slug: formData.get("slug"),
      phone: formData.get("phone"),
      city: formData.get("city"),
      province: formData.get("province"),
    });
    const { data, error } = await supabase.rpc("create_tenant", {
      p_name: input.name,
      p_slug: input.slug,
      p_phone: input.phone ?? undefined,
      p_city: input.city ?? undefined,
      p_province: input.province ?? undefined,
    });
    if (error) {
      if (error.code === "23505") return { ok: false, error: "Ese identificador ya está en uso.", fieldErrors: { slug: ["Ya está en uso."] } };
      throw error;
    }
    await setActiveTenant(data as string);
    revalidatePath("/", "layout");
    return { ok: true, data: { tenantId: data as string }, message: "¡Listo! Tu prueba gratuita ya comenzó." };
  } catch (e) {
    return fail(e);
  }
}

export async function switchTenantAction(tenantId: string): Promise<ActionResult> {
  try {
    const id = z.uuid().parse(tenantId);
    const ctx = await getTenantContext();
    // Solo negocios de los que el usuario es miembro (membresías leídas con RLS).
    if (!ctx || !ctx.memberships.some((m) => m.tenant.id === id)) return { ok: false, error: "No pertenecés a ese negocio." };
    await setActiveTenant(id);
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function updateTenantAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const input = tenantUpdateSchema.parse(Object.fromEntries(formData.entries()));
    const { error, count } = await ctx.supabase.from("tenants").update(input, { count: "exact" }).eq("id", ctx.tenant.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "No se pudieron guardar los cambios." };
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "Datos del negocio actualizados." };
  } catch (e) {
    return fail(e);
  }
}

/** Elimina el negocio y TODOS sus datos. Solo el propietario, confirmando el nombre. */
export async function deleteTenantAction(confirmName: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("billing:manage");
    if (confirmName.trim() !== ctx.tenant.name) return { ok: false, error: "El nombre no coincide." };
    const { error, count } = await ctx.supabase.from("tenants").delete({ count: "exact" }).eq("id", ctx.tenant.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "No se pudo eliminar el negocio." };
    (await cookies()).delete(ACTIVE_TENANT_COOKIE);
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "Negocio eliminado." };
  } catch (e) {
    return fail(e);
  }
}

export async function inviteMemberAction(formData: FormData): Promise<ActionResult<{ inviteUrl: string }>> {
  try {
    const ctx = await authorize("members:manage");
    const input = inviteSchema.parse({ email: formData.get("email"), role: formData.get("role") });
    const { data, error } = await ctx.supabase.rpc("create_invitation", {
      p_tenant: ctx.tenant.id,
      p_email: input.email,
      p_role: await roleId(ctx.supabase, input.role),
    });
    if (error) throw error;
    revalidatePath("/settings/members");
    return {
      ok: true,
      data: { inviteUrl: `${publicEnv().NEXT_PUBLIC_APP_URL}/invite/${data as string}` },
      message: "Invitación creada. Compartí el enlace: solo se muestra una vez y vence en 7 días.",
    };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeInvitationAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("members:manage");
    const { error } = await ctx.supabase.from("invitations").delete().eq("id", z.uuid().parse(id)).eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    revalidatePath("/settings/members");
    return { ok: true, data: undefined, message: "Invitación revocada." };
  } catch (e) {
    return fail(e);
  }
}

export async function changeRoleAction(userId: string, role: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("members:manage");
    const input = roleChangeSchema.parse({ userId, role });
    const { error, count } = await ctx.supabase
      .from("tenant_members")
      .update({ role_id: await roleId(ctx.supabase, input.role) }, { count: "exact" })
      .eq("tenant_id", ctx.tenant.id)
      .eq("user_id", input.userId);
    if (error) throw error;
    if (!count) return { ok: false, error: "No se pudo cambiar el rol." };
    revalidatePath("/settings/members");
    return { ok: true, data: undefined, message: "Rol actualizado." };
  } catch (e) {
    return fail(e);
  }
}

export async function setMemberStatusAction(userId: string, status: "active" | "disabled"): Promise<ActionResult> {
  try {
    const ctx = await authorize("members:manage");
    const id = z.uuid().parse(userId);
    if (id === ctx.user.id) return { ok: false, error: "No podés desactivar tu propio acceso." };
    const { error, count } = await ctx.supabase
      .from("tenant_members")
      .update({ status: z.enum(["active", "disabled"]).parse(status) }, { count: "exact" })
      .eq("tenant_id", ctx.tenant.id)
      .eq("user_id", id);
    if (error) throw error;
    if (!count) return { ok: false, error: "No se pudo actualizar el acceso." };
    revalidatePath("/settings/members");
    return { ok: true, data: undefined, message: status === "active" ? "Acceso reactivado." : "Acceso desactivado." };
  } catch (e) {
    return fail(e);
  }
}

export async function removeMemberAction(userId: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("members:manage");
    const id = z.uuid().parse(userId);
    const { error, count } = await ctx.supabase.from("tenant_members").delete({ count: "exact" }).eq("tenant_id", ctx.tenant.id).eq("user_id", id);
    if (error) throw error;
    if (!count) return { ok: false, error: "No tenés permisos para quitar a este miembro." };
    revalidatePath("/settings/members");
    return { ok: true, data: undefined, message: "Miembro removido." };
  } catch (e) {
    return fail(e);
  }
}

export async function leaveTenantAction(): Promise<ActionResult> {
  try {
    const ctx = await getTenantContext();
    if (!ctx) return { ok: false, error: "No pertenecés a ningún negocio." };
    const { error } = await ctx.supabase.from("tenant_members").delete().eq("tenant_id", ctx.tenant.id).eq("user_id", ctx.user.id);
    if (error) throw error;
    (await cookies()).delete(ACTIVE_TENANT_COOKIE);
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "Saliste del negocio." };
  } catch (e) {
    return fail(e);
  }
}

export async function acceptInvitationAction(token: string): Promise<ActionResult> {
  try {
    const { supabase } = await requireUser();
    const t = z.string().regex(/^[0-9a-f]{64}$/, "Invitación inválida.").parse(token);
    const { data, error } = await supabase.rpc("accept_invitation", { p_token: t });
    if (error) throw error;
    await setActiveTenant(data as string);
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "¡Te sumaste al equipo!" };
  } catch (e) {
    return fail(e);
  }
}
