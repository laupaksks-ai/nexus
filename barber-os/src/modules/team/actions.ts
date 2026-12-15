"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { ACTIVE_TENANT_COOKIE, authorize, requireUser } from "@/lib/auth/session";
import { assignableRoles, isRole } from "@/lib/auth/permissions";
import { publicEnv } from "@/lib/env";
import { fail, ForbiddenError, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { invitationSchema, uuidSchema } from "@/lib/validation/schemas";

/**
 * Crea una invitación y devuelve el enlace para compartir. El envío por correo
 * depende del proveedor de e-mail transaccional (pendiente de configuración):
 * hasta entonces, el enlace se copia y se envía por el canal que se prefiera.
 */
export async function inviteMemberAction(formData: FormData): Promise<ActionResult<{ link: string }>> {
  try {
    const ctx = await authorize("members:manage");
    const input = invitationSchema.parse(formObject(formData));
    if (!assignableRoles(ctx.role).includes(input.role)) throw new ForbiddenError("No podés invitar con ese rol.");
    const { data, error } = await ctx.supabase.rpc("create_invitation", { p_tenant: ctx.tenant.id, p_email: input.email, p_role: input.role });
    if (error) throw error;
    revalidatePath("/settings/team");
    return { ok: true, data: { link: `${publicEnv().NEXT_PUBLIC_APP_URL}/invite/${data as string}` }, message: "Invitación creada." };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeInvitationAction(invitationId: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("members:manage");
    const { error } = await ctx.supabase.rpc("revoke_invitation", { p_invitation: uuidSchema.parse(invitationId) });
    if (error) throw error;
    revalidatePath("/settings/team");
    return { ok: true, data: undefined, message: "Invitación revocada." };
  } catch (e) {
    return fail(e);
  }
}

export async function setMemberRoleAction(membershipId: string, role: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("members:manage");
    if (!isRole(role) || !assignableRoles(ctx.role).includes(role)) throw new ForbiddenError("No podés asignar ese rol.");
    const { error } = await ctx.supabase.rpc("set_member_role", { p_membership: uuidSchema.parse(membershipId), p_role: role });
    if (error) throw error;
    revalidatePath("/settings/team");
    return { ok: true, data: undefined, message: "Rol actualizado." };
  } catch (e) {
    return fail(e);
  }
}

export async function removeMemberAction(membershipId: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("members:manage");
    const { error } = await ctx.supabase.rpc("remove_member", { p_membership: uuidSchema.parse(membershipId) });
    if (error) throw error;
    revalidatePath("/settings/team");
    return { ok: true, data: undefined, message: "La persona ya no forma parte del equipo." };
  } catch (e) {
    return fail(e);
  }
}

export async function acceptInvitationAction(token: string): Promise<ActionResult<{ tenantId: string }>> {
  try {
    if (!/^[a-f0-9]{48}$/.test(token)) return { ok: false, error: "La invitación no es válida." };
    const { supabase } = await requireUser();
    const { data, error } = await supabase.rpc("accept_invitation", { p_token: token });
    if (error) throw error;
    (await cookies()).set(ACTIVE_TENANT_COOKIE, data as string, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
    revalidatePath("/", "layout");
    return { ok: true, data: { tenantId: data as string }, message: "¡Bienvenido al equipo!" };
  } catch (e) {
    return fail(e);
  }
}
