"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import { fail, type ActionResult } from "@/lib/errors";
import { safeNext } from "@/lib/safe-redirect";
import { emailSchema, passwordSchema, profileSchema, signInSchema, signUpSchema } from "@/lib/validation/schemas";

/** Los enlaces de los correos usan siempre la URL configurada (nunca cabeceras del pedido). */
function appUrl() {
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
      acceptTerms: formData.get("acceptTerms") ?? undefined,
    });
    const next = safeNext(String(formData.get("next") ?? ""), "/onboarding");
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        data: { full_name: input.fullName, terms_accepted_at: new Date().toISOString() },
        emailRedirectTo: `${appUrl()}/auth/callback?next=${encodeURIComponent(next)}`,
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
    // Misma respuesta siempre, para no revelar qué correos existen.
    await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${appUrl()}/auth/callback?next=/auth/reset-password` });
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
    const input = profileSchema.parse({ fullName: formData.get("fullName"), phone: formData.get("phone") ?? undefined });
    const supabase = await createClient();
    const { data: claims } = await supabase.auth.getClaims();
    const uid = claims?.claims?.sub;
    if (!uid) return { ok: false, error: "Tu sesión expiró. Volvé a iniciar sesión." };
    const { error } = await supabase.from("profiles").update({ full_name: input.fullName, phone: input.phone ?? null }).eq("id", uid);
    if (error) throw error;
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
