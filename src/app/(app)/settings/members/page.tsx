import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar } from "@/components/ui/avatar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, isRole, ROLE_DESCRIPTIONS, ROLE_LABELS, ROLE_RANK, ROLES, type Role } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { InviteMemberDialog, MemberStatusButton, RemoveMemberButton, RevokeInvitationButton, RoleSelect } from "@/modules/settings/members";

export const metadata: Metadata = { title: "Empleados y permisos" };

interface MemberRow {
  user_id: string;
  status: "active" | "disabled";
  created_at: string;
  roles: { key: string };
}

export default async function MembersPage() {
  const ctx = await requireTenant();
  const { supabase, tenant, role, user, access, subscription } = ctx;
  const canManage = can(role, "members:manage");

  const [{ data: members, error }, invitationsRes] = await Promise.all([
    supabase.from("tenant_members").select("user_id, status, created_at, roles!inner(key)").eq("tenant_id", tenant.id).order("created_at"),
    canManage
      ? supabase
          .from("invitations")
          .select("id, email, expires_at, created_at, roles!inner(key)")
          .eq("tenant_id", tenant.id)
          .is("accepted_at", null)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as { id: string; email: string; expires_at: string; created_at: string; roles: { key: string } }[] }),
  ]);
  if (error) throw error;
  const rows = (members ?? []) as unknown as MemberRow[];
  const ids = rows.map((m) => m.user_id);
  const { data: profiles } = ids.length ? await supabase.from("profiles").select("id, email, full_name").in("id", ids) : { data: [] };
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  const invitations = (invitationsRes.data ?? []) as unknown as { id: string; email: string; expires_at: string; roles: { key: string } }[];
  const now = new Date().toISOString();

  const maxUsers = subscription?.limits.max_users ?? null;
  const used = rows.filter((m) => m.status === "active").length + invitations.filter((i) => i.expires_at > now).length;
  const inviteDisabled =
    access !== "full"
      ? "Tu suscripción no está vigente."
      : maxUsers !== null && used >= maxUsers
        ? `Tu plan admite hasta ${maxUsers} usuarios (incluye invitaciones pendientes).`
        : undefined;

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Empleados</CardTitle>
            <CardDescription>
              {rows.length} persona{rows.length === 1 ? "" : "s"} con acceso
              {maxUsers !== null ? ` · plan ${subscription?.planName}: hasta ${maxUsers} usuarios` : ""}.
            </CardDescription>
          </div>
          {canManage ? <InviteMemberDialog disabledReason={inviteDisabled} /> : null}
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Persona</TableHead>
                <TableHead>Rol</TableHead>
                <TableHead className="hidden sm:table-cell">Desde</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((m) => {
                const p = byId.get(m.user_id);
                const name = p?.full_name || p?.email || "Usuario";
                const isMe = m.user_id === user.id;
                const memberRole: Role = isRole(m.roles.key) ? m.roles.key : "technician";
                // Solo se gestiona a quien no tiene más rango que uno (lo vuelve a controlar la base).
                const manageable = canManage && !isMe && ROLE_RANK[memberRole] <= ROLE_RANK[role];
                return (
                  <TableRow key={m.user_id} className={m.status === "disabled" ? "opacity-60" : undefined}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Avatar name={name} className="size-8" />
                        <div className="min-w-0">
                          <p className="truncate font-medium">
                            {name} {isMe ? <span className="text-xs font-normal text-muted-foreground">(vos)</span> : null}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">{p?.email}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        {manageable && m.status === "active" ? (
                          <RoleSelect userId={m.user_id} role={memberRole} name={name} canAssignOwner={role === "owner"} />
                        ) : (
                          <Badge variant={memberRole === "owner" ? "default" : "secondary"}>{ROLE_LABELS[memberRole]}</Badge>
                        )}
                        {m.status === "disabled" ? <Badge variant="outline">Desactivado</Badge> : null}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDate(m.created_at)}</TableCell>
                    <TableCell>
                      {manageable ? (
                        <div className="flex justify-end">
                          <MemberStatusButton userId={m.user_id} name={name} status={m.status} />
                          <RemoveMemberButton userId={m.user_id} name={name} />
                        </div>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Invitaciones pendientes</CardTitle>
              <CardDescription>Enlaces generados que todavía no fueron aceptados.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {invitations.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">No hay invitaciones pendientes.</p>
            ) : (
              <ul className="divide-y divide-border">
                {invitations.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate">{i.email}</p>
                      <p className="text-xs text-muted-foreground">
                        {isRole(i.roles.key) ? ROLE_LABELS[i.roles.key] : i.roles.key} ·{" "}
                        {i.expires_at < now ? <span className="text-destructive">vencida</span> : `vence ${formatDate(i.expires_at)}`}
                      </p>
                    </div>
                    <RevokeInvitationButton id={i.id} email={i.email} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Permisos por rol</CardTitle>
            <CardDescription>Se aplican en el servidor y en la base de datos: ocultar un botón nunca es la única protección.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-5">
          {ROLES.map((r) => (
            <div key={r} className="rounded-lg border border-border p-3">
              <p className="font-medium">{ROLE_LABELS[r]}</p>
              <p className="mt-1 text-muted-foreground">{ROLE_DESCRIPTIONS[r]}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
