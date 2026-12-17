import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireOrg } from "@/lib/auth/session";
import { PermissionsMatrix, type PermissionRow } from "@/modules/settings/permissions-matrix";

export const metadata: Metadata = { title: "Permisos" };

export default async function PermissionsPage() {
  const ctx = await requireOrg("members:manage");
  const [{ data: perms, error }, { data: granted }] = await Promise.all([
    ctx.supabase.from("permissions").select("key, label, module").order("sort_order"),
    ctx.supabase.from("role_permissions").select("role, permission").eq("org_id", ctx.org.id),
  ]);
  if (error) throw error;
  const matrix = {
    manager: (granted ?? []).filter((g) => g.role === "manager").map((g) => g.permission),
    employee: (granted ?? []).filter((g) => g.role === "employee").map((g) => g.permission),
  };
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Permisos por rol</CardTitle>
          <CardDescription>
            El Administrador tiene siempre todos los permisos y es el único que administra usuarios y permisos. Los cambios rigen de inmediato, se aplican también en la base
            de datos y quedan registrados en la auditoría.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <PermissionsMatrix permissions={(perms ?? []) as PermissionRow[]} granted={matrix} />
      </CardContent>
    </Card>
  );
}
