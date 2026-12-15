import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ROLE_LABELS, ROLE_RANK, assignableRoles, can, isRole, type Role } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { InviteForm, MemberRoleSelect, RemoveMemberButton, RevokeInvitationButton } from "@/modules/team/team-forms";

export const metadata: Metadata = { title: "Equipo" };

export default async function TeamPage() {
  const ctx = await requireTenant();
  const manage = can(ctx.role, "members:manage");
  const roles = assignableRoles(ctx.role);

  const [{ data: members, error }, invitations] = await Promise.all([
    ctx.supabase.from("memberships").select("id, user_id, role, created_at").eq("tenant_id", ctx.tenant.id).order("created_at"),
    manage
      ? ctx.supabase.from("invitations").select("id, email, role, expires_at, created_at").eq("tenant_id", ctx.tenant.id).is("accepted_at", null).order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as { id: string; email: string; role: string; expires_at: string; created_at: string }[] }),
  ]);
  if (error) throw error;
  const ids = (members ?? []).map((m) => m.user_id);
  const { data: profiles } = ids.length ? await ctx.supabase.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  const tz = ctx.tenant.timezone;
  const pending = (invitations.data ?? []).filter((i) => new Date(i.expires_at) > new Date());

  return (
    <div className="grid max-w-4xl gap-6">
      {manage ? (
        <Card>
          <CardHeader>
            <CardTitle>Invitar al equipo</CardTitle>
            <CardDescription>Cada persona entra con su propia cuenta y ve solo lo que su rol permite.</CardDescription>
          </CardHeader>
          <CardContent>
            <InviteForm roles={roles} />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Miembros</CardTitle>
          <CardDescription>{members?.length ?? 0} con acceso a {ctx.tenant.name}.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-border">
            {(members ?? []).map((m) => {
              const p = byId.get(m.user_id);
              const name = p?.full_name ?? p?.email ?? "Usuario";
              const role = isRole(m.role) ? m.role : ("barber" as Role);
              const isSelf = m.user_id === ctx.user.id;
              const editable = manage && !isSelf && (ctx.role === "owner" || ROLE_RANK[role] < ROLE_RANK[ctx.role]);
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <Avatar name={name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {name} {isSelf ? <span className="text-xs font-normal text-muted-foreground">(vos)</span> : null}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {p?.email} · desde {formatDate(m.created_at, tz)}
                    </p>
                  </div>
                  {editable ? (
                    <div className="flex items-center gap-1">
                      <MemberRoleSelect membershipId={m.id} role={role} roles={roles} />
                      <RemoveMemberButton membershipId={m.id} name={name} />
                    </div>
                  ) : (
                    <Badge variant={role === "owner" ? "default" : "secondary"}>{ROLE_LABELS[role]}</Badge>
                  )}
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      {manage && pending.length ? (
        <Card>
          <CardHeader>
            <CardTitle>Invitaciones pendientes</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              {pending.map((i) => (
                <li key={i.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{i.email}</p>
                    <p className="text-xs text-muted-foreground">
                      {isRole(i.role) ? ROLE_LABELS[i.role] : i.role} · vence {formatDate(i.expires_at, tz)}
                    </p>
                  </div>
                  <RevokeInvitationButton invitationId={i.id} email={i.email} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
