"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ACTIVE_ORG_COOKIE, authorize, getOrgContext, requireUser } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import {
  businessRulesSchema,
  inviteSchema,
  NOTIFICATION_KINDS,
  organizationSchema,
  organizationUpdateSchema,
  permissionToggleSchema,
  roleChangeSchema,
} from "@/lib/validation/schemas";
import { formObject } from "@/lib/form";

const COOKIE_OPTS = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 };

async function setActiveOrg(orgId: string) {
  (await cookies()).set(ACTIVE_ORG_COOKIE, orgId, COOKIE_OPTS);
}

export async function createOrganizationAction(formData: FormData): Promise<ActionResult<{ orgId: string }>> {
  try {
    const { supabase } = await requireUser();
    const input = organizationSchema.parse({ name: formData.get("name"), slug: formData.get("slug") });
    const { data, error } = await supabase.rpc("create_organization", { p_name: input.name, p_slug: input.slug });
    if (error) {
      if (error.code === "23505") return { ok: false, error: "Ese identificador ya está en uso.", fieldErrors: { slug: ["Ya está en uso."] } };
      throw error;
    }
    await setActiveOrg(data as string);
    revalidatePath("/", "layout");
    return { ok: true, data: { orgId: data as string }, message: "Comercio creado." };
  } catch (e) {
    return fail(e);
  }
}

export async function switchOrganizationAction(orgId: string): Promise<ActionResult> {
  try {
    const id = z.uuid().parse(orgId);
    const ctx = await getOrgContext();
    // Only orgs the user is a member of (memberships read through RLS)
    if (!ctx || !ctx.memberships.some((m) => m.org.id === id)) return { ok: false, error: "No pertenecés a ese comercio." };
    await setActiveOrg(id);
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function updateOrganizationAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const input = organizationUpdateSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.from("organizations").update(input).eq("id", ctx.org.id);
    if (error) throw error;
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "Datos del comercio actualizados." };
  } catch (e) {
    return fail(e);
  }
}

export async function updateBusinessRulesAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const input = businessRulesSchema.parse(formObject(formData));
    const kinds = formData.getAll("notify_kinds").map(String);
    const notify_kinds = NOTIFICATION_KINDS.filter((k) => kinds.includes(k));
    const { error } = await ctx.supabase
      .from("organizations")
      .update({ ...input, notify_kinds })
      .eq("id", ctx.org.id);
    if (error) throw error;
    await ctx.supabase.rpc("refresh_notifications", { p_org: ctx.org.id, p_force: true });
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "Reglas del negocio actualizadas." };
  } catch (e) {
    return fail(e);
  }
}

/** Activa o desactiva un permiso para un rol (solo Administrador). */
export async function togglePermissionAction(role: string, permission: string, enabled: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("members:manage");
    const input = permissionToggleSchema.parse({ role, permission, enabled });
    const q = input.enabled
      ? ctx.supabase.from("role_permissions").upsert({ org_id: ctx.org.id, role: input.role, permission: input.permission }, { ignoreDuplicates: true })
      : ctx.supabase.from("role_permissions").delete().eq("org_id", ctx.org.id).eq("role", input.role).eq("permission", input.permission);
    const { error } = await q;
    if (error) throw error;
    revalidatePath("/settings/permissions");
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteOrganizationAction(confirmName: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("members:manage");
    if (confirmName.trim() !== ctx.org.name) return { ok: false, error: "El nombre no coincide." };
    const { error, count } = await ctx.supabase.from("organizations").delete({ count: "exact" }).eq("id", ctx.org.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "No se pudo eliminar el comercio." };
    (await cookies()).delete(ACTIVE_ORG_COOKIE);
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "Comercio eliminado." };
  } catch (e) {
    return fail(e);
  }
}

export async function inviteMemberAction(formData: FormData): Promise<ActionResult<{ inviteUrl: string }>> {
  try {
    const ctx = await authorize("members:manage");
    const input = inviteSchema.parse({ email: formData.get("email"), role: formData.get("role") });
    const { data, error } = await ctx.supabase
      .from("invitations")
      .insert({ org_id: ctx.org.id, email: input.email, role: input.role, invited_by: ctx.user.id })
      .select("token")
      .single();
    if (error) {
      if (error.code === "23505") return { ok: false, error: "Ya hay una invitación pendiente para ese correo." };
      throw error;
    }
    const base = process.env.NEXT_PUBLIC_APP_URL ?? "";
    revalidatePath("/settings/members");
    return {
      ok: true,
      data: { inviteUrl: `${base}/invite/${data.token}` },
      message: "Invitación creada. Compartí el enlace con la persona invitada.",
    };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeInvitationAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("members:manage");
    const { error } = await ctx.supabase.from("invitations").delete().eq("id", z.uuid().parse(id)).eq("org_id", ctx.org.id);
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
      .from("memberships")
      .update({ role: input.role }, { count: "exact" })
      .eq("org_id", ctx.org.id)
      .eq("user_id", input.userId);
    if (error) throw error;
    if (!count) return { ok: false, error: "No se pudo cambiar el rol." };
    revalidatePath("/settings/members");
    return { ok: true, data: undefined, message: "Rol actualizado." };
  } catch (e) {
    return fail(e);
  }
}

export async function removeMemberAction(userId: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("members:manage");
    const id = z.uuid().parse(userId);
    const { error, count } = await ctx.supabase.from("memberships").delete({ count: "exact" }).eq("org_id", ctx.org.id).eq("user_id", id);
    if (error) throw error;
    if (!count) return { ok: false, error: "No tenés permisos para quitar a este miembro." };
    revalidatePath("/settings/members");
    return { ok: true, data: undefined, message: "Miembro removido." };
  } catch (e) {
    return fail(e);
  }
}

export async function leaveOrganizationAction(): Promise<ActionResult> {
  try {
    const ctx = await getOrgContext();
    if (!ctx) return { ok: false, error: "No pertenecés a ningún comercio." };
    const { error } = await ctx.supabase.from("memberships").delete().eq("org_id", ctx.org.id).eq("user_id", ctx.user.id);
    if (error) throw error;
    (await cookies()).delete(ACTIVE_ORG_COOKIE);
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "Saliste del comercio." };
  } catch (e) {
    return fail(e);
  }
}

export async function acceptInvitationAction(token: string): Promise<ActionResult> {
  try {
    const { supabase } = await requireUser();
    const { data, error } = await supabase.rpc("accept_invitation", { p_token: z.uuid().parse(token) });
    if (error) throw error;
    await setActiveOrg(data as string);
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "¡Te uniste al comercio!" };
  } catch (e) {
    return fail(e);
  }
}
