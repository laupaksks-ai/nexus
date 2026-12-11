"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { fail, type ActionResult } from "@/lib/errors";
import { safeNext } from "@/lib/safe-redirect";
import { emailSchema, passwordSchema, profileSchema, signInSchema, signUpSchema } from "@/lib/validation/schemas";

/** Links in auth emails always use the configured app URL (never request headers, which are client-controlled). */
async function appUrl() {
  return publicEnv().NEXT_PUBLIC_APP_URL;
}

export async function signInAction(formData: FormData): Promise<ActionResult<{ redirectTo: string }>> {
  try {
    const input = signInSchema.parse({ email: formData.get("email"), password: formData.get("password") });
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithPassword(input);
    if (error) {
      if (error.message.toLowerCase().includes("email not confirmed")) {
        return { ok: false, error: "Confirmá tu correo electrónico antes de ingresar." };
      }
      return { ok: false, error: "Correo o contraseña incorrectos." };
    }
    return { ok: true, data: { redirectTo: safeNext(String(formData.get("next") ?? "")) } };
  } catch (e) {
    return fail(e);
  }
}

export async function signUpAction(formData: FormData): Promise<ActionResult<{ needsConfirmation: boolean }>> {
  try {
    const input = signUpSchema.parse({
      fullName: formData.get("fullName"),
      email: formData.get("email"),
      password: formData.get("password"),
    });
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        data: { full_name: input.fullName },
        emailRedirectTo: `${await appUrl()}/auth/callback?next=/onboarding`,
      },
    });
    if (error) {
      if (error.message.toLowerCase().includes("already")) return { ok: false, error: "Ya existe una cuenta con ese correo." };
      return { ok: false, error: "No pudimos crear la cuenta. Intentá nuevamente." };
    }
    return { ok: true, data: { needsConfirmation: !data.session } };
  } catch (e) {
    return fail(e);
  }
}

export async function forgotPasswordAction(formData: FormData): Promise<ActionResult> {
  try {
    const email = emailSchema.parse(formData.get("email"));
    const supabase = await createClient();
    // Always answer the same way to avoid account enumeration.
    await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${await appUrl()}/auth/callback?next=/auth/reset-password`,
    });
    return { ok: true, data: undefined, message: "Si el correo existe, te enviamos un enlace para restablecer la contraseña." };
  } catch (e) {
    return fail(e);
  }
}

export async function updatePasswordAction(formData: FormData): Promise<ActionResult> {
  try {
    const password = passwordSchema.parse(formData.get("password"));
    const confirm = z.string().parse(formData.get("confirm"));
    if (password !== confirm) return { ok: false, error: "Las contraseñas no coinciden.", fieldErrors: { confirm: ["No coincide."] } };
    const supabase = await createClient();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { ok: false, error: "No se pudo actualizar la contraseña. Solicitá un nuevo enlace." };
    return { ok: true, data: undefined, message: "Contraseña actualizada." };
  } catch (e) {
    return fail(e);
  }
}

export async function updateProfileAction(formData: FormData): Promise<ActionResult> {
  try {
    const { full_name: fullName, professional_id } = profileSchema.parse({
      full_name: formData.get("fullName"),
      professional_id: formData.get("professional_id"),
    });
    const supabase = await createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return { ok: false, error: "Sesión expirada." };
    const { error } = await supabase.from("profiles").update({ full_name: fullName, professional_id: professional_id ?? null }).eq("id", auth.user.id);
    if (error) throw error;
    await supabase.auth.updateUser({ data: { full_name: fullName } });
    return { ok: true, data: undefined, message: "Perfil actualizado." };
  } catch (e) {
    return fail(e);
  }
}

export async function signOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/** Password change from the profile page: re-verifies the current password first. */
export async function changePasswordAction(formData: FormData): Promise<ActionResult> {
  try {
    const current = z.string().min(1, "Ingresá tu contraseña actual.").parse(formData.get("current"));
    const password = passwordSchema.parse(formData.get("password"));
    if (password !== formData.get("confirm")) return { ok: false, error: "Las contraseñas no coinciden.", fieldErrors: { confirm: ["No coincide."] } };
    if (password === current) return { ok: false, error: "La nueva contraseña debe ser distinta.", fieldErrors: { password: ["Debe ser distinta de la actual."] } };
    const supabase = await createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user?.email) return { ok: false, error: "Sesión expirada." };
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: auth.user.email, password: current });
    if (signInError) return { ok: false, error: "La contraseña actual es incorrecta.", fieldErrors: { current: ["Incorrecta."] } };
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { ok: false, error: "No se pudo actualizar la contraseña." };
    return { ok: true, data: undefined, message: "Contraseña actualizada." };
  } catch (e) {
    return fail(e);
  }
}
