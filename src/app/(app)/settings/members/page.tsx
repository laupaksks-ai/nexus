import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar } from "@/components/ui/avatar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { InviteMemberDialog, RemoveMemberButton, RevokeInvitationButton, RoleSelect } from "@/modules/settings/members";

export const metadata: Metadata = { title: "Equipo" };

export default async function MembersPage() {
  const ctx = await requireOrg();
  const { supabase, org, role, user } = ctx;
  const canInvite = can(role, "members:manage");
  const canManage = can(role, "members:manage");

  const [{ data: members, error }, invitationsRes] = await Promise.all([
    supabase.from("memberships").select("user_id, role, created_at").eq("org_id", org.id).order("created_at"),
    canInvite
      ? supabase.from("invitations").select("id, email, role, expires_at, created_at").eq("org_id", org.id).is("accepted_at", null).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as { id: string; email: string; role: Role; expires_at: string; created_at: string }[] }),
  ]);
  if (error) throw error;
  const ids = (members ?? []).map((m) => m.user_id);
  const { data: profiles } = ids.length ? await supabase.from("profiles").select("id, email, full_name").in("id", ids) : { data: [] };
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  const invitations = invitationsRes.data ?? [];
  const now = new Date().toISOString();

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Miembros</CardTitle>
            <CardDescription>
              {(members ?? []).length} persona{(members ?? []).length === 1 ? "" : "s"} con acceso a la organización.
            </CardDescription>
          </div>
          {canInvite ? <InviteMemberDialog /> : null}
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Persona</TableHead>
                <TableHead>Rol</TableHead>
                <TableHead className="hidden sm:table-cell">Desde</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(members ?? []).map((m) => {
                const p = byId.get(m.user_id);
                const name = p?.full_name || p?.email || "Usuario";
                const isMe = m.user_id === user.id;
                const memberRole = m.role as Role;
                const removable = !isMe && canManage;
                return (
                  <TableRow key={m.user_id}>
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
                      {canManage && !isMe ? <RoleSelect userId={m.user_id} role={memberRole} name={name} /> : <Badge variant={memberRole === "admin" ? "default" : "secondary"}>{ROLE_LABELS[memberRole]}</Badge>}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{formatDate(m.created_at)}</TableCell>
                    <TableCell>{removable ? <RemoveMemberButton userId={m.user_id} name={name} /> : null}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {canInvite ? (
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
                        {ROLE_LABELS[i.role as Role]} · {i.expires_at < now ? <span className="text-destructive">vencida</span> : `vence ${formatDate(i.expires_at)}`}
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
          <CardTitle>Permisos por rol</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
          {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
            <RoleInfo key={r} title={ROLE_LABELS[r]} text={ROLE_DESCRIPTIONS[r]} />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function RoleInfo({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-muted-foreground">{text}</p>
    </div>
  );
}
