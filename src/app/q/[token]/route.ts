import { NextResponse, type NextRequest } from "next/server";
import { ACTIVE_ORG_COOKIE, requireUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { uuid } from "@/lib/validation/schemas";

/**
 * Destino de los códigos QR de las etiquetas. El código no contiene datos del
 * animal: solo un token aleatorio. Únicamente los miembros de la organización
 * dueña del animal llegan a la ficha (las personas sin sesión pasan por el
 * inicio de sesión; las de otras organizaciones ven un aviso sin datos).
 */
export async function GET(req: NextRequest, { params }: RouteContext<"/q/[token]">) {
  const { token } = await params;
  const back = new URL("/scan", req.url);
  if (!uuid.safeParse(token).success) {
    back.searchParams.set("error", "invalid");
    return NextResponse.redirect(back);
  }
  await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.rpc("resolve_qr", { p_token: token });
  const row = (data as { animal_id: string; org_id: string }[] | null)?.[0];
  if (!row) {
    back.searchParams.set("error", "denied");
    return NextResponse.redirect(back);
  }
  const res = NextResponse.redirect(new URL(`/animals/${row.animal_id}`, req.url));
  if (req.cookies.get(ACTIVE_ORG_COOKIE)?.value !== row.org_id) {
    res.cookies.set(ACTIVE_ORG_COOKIE, row.org_id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  }
  return res;
}
