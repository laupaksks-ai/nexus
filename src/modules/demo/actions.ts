"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { ACTIVE_ORG_COOKIE, requireUser } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";

/** Creates a SEPARATE organization flagged as demo, filled with fictitious data. */
export async function createDemoOrganizationAction(): Promise<ActionResult<{ orgId: string }>> {
  try {
    const { supabase } = await requireUser();
    const { data, error } = await supabase.rpc("create_demo_organization");
    if (error) {
      if (error.message.includes("demo_exists")) return { ok: false, error: "Ya tenés una organización de demostración." };
      throw error;
    }
    (await cookies()).set(ACTIVE_ORG_COOKIE, data as string, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
    revalidatePath("/", "layout");
    return { ok: true, data: { orgId: data as string }, message: "Organización de demostración creada con datos ficticios." };
  } catch (e) {
    return fail(e);
  }
}
