import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, Mail, MapPin, Pencil, Phone, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { customerInsights, SEGMENT_DESCRIPTIONS } from "@/lib/analytics/customers";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDate, formatMoney, PAYMENT_METHOD_LABELS } from "@/lib/format";
import { CustomerFormDialog } from "@/modules/customers/customer-form-dialog";
import { CustomerNotes } from "@/modules/customers/notes";
import { SegmentBadge } from "@/modules/customers/segment-badge";
import { DeleteCustomerButton } from "@/modules/customers/delete-customer-button";
import { todayISO } from "@/lib/utils";
import type { Customer, Sale } from "@/types/domain";

export const metadata: Metadata = { title: "Cliente" };

export default async function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireOrg();
  const { supabase, org } = ctx;

  const [{ data: customer }, { data: sales }, { data: notes }] = await Promise.all([
    supabase.from("customers").select("*").eq("id", id).eq("org_id", org.id).maybeSingle(),
    supabase
      .from("sales")
      .select("id, number, sale_date, status, total, cost_total, payment_method, customer_id, sale_items(description, quantity)")
      .eq("org_id", org.id)
      .eq("customer_id", id)
      .order("sale_date", { ascending: false })
      .limit(500),
    supabase.from("customer_notes").select("id, body, created_at, author_id").eq("org_id", org.id).eq("customer_id", id).order("created_at", { ascending: false }),
  ]);
  if (!customer) notFound();
  const authorIds = [...new Set((notes ?? []).map((n) => n.author_id).filter(Boolean))] as string[];
  const { data: authors } = authorIds.length
    ? await supabase.from("profiles").select("id, full_name, email").in("id", authorIds)
    : { data: [] as { id: string; full_name: string | null; email: string | null }[] };
  const authorName = new Map((authors ?? []).map((a) => [a.id, a.full_name ?? a.email ?? "Usuario"]));
  const c = customer as Customer;
  const saleRows = (sales ?? []).map((s) => ({ ...s, total: Number(s.total), cost_total: Number(s.cost_total) })) as (Sale & { sale_items: { description: string; quantity: number }[] })[];
  const [insight] = customerInsights([c], saleRows, todayISO());
  const money = (n: number) => formatMoney(n, org.currency);
  const isAdmin = can(ctx.role, "customers:delete");

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
        <Link href="/customers">
          <ArrowLeft /> Clientes
        </Link>
      </Button>
      <PageHeader
        title={c.name}
        description={[c.company, c.tax_id ? `CUIT/DNI ${c.tax_id}` : null].filter(Boolean).join(" · ") || "Cliente"}
        actions={
          <>
            <CustomerFormDialog
              customer={c}
              trigger={
                <Button variant="outline">
                  <Pencil /> Editar
                </Button>
              }
            />
            {isAdmin ? <DeleteCustomerButton id={c.id} name={c.name} /> : null}
          </>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total comprado" value={money(insight.totalSpent)} accent />
        <StatCard label="Compras" value={String(insight.orders)} hint={insight.avgTicket ? `Ticket prom. ${money(insight.avgTicket)}` : undefined} />
        <StatCard label="Última compra" value={insight.lastPurchase ? formatDate(insight.lastPurchase) : "—"} hint={insight.daysSinceLast !== null ? `hace ${insight.daysSinceLast} días` : undefined} />
        <StatCard label="Frecuencia" value={insight.avgIntervalDays ? `${Math.round(insight.avgIntervalDays)} días` : "—"} hint="intervalo promedio entre compras" />
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_380px]">
        <div className="grid content-start gap-4">
          {insight.repurchase ? (
            <Card className="flex-row items-start gap-3 border-primary/30 px-5">
              <Sparkles className="mt-0.5 size-5 shrink-0 text-primary" />
              <div className="text-sm">
                <p className="font-medium">Probabilidad de recompra: {insight.repurchase.score}/100 · esperada cerca del {formatDate(insight.repurchase.expectedDate)}</p>
                <p className="mt-1 text-muted-foreground">{insight.repurchase.reason}</p>
              </div>
            </Card>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>Historial de compras</CardTitle>
            </CardHeader>
            {saleRows.length === 0 ? (
              <CardContent>
                <p className="text-sm text-muted-foreground">Este cliente todavía no tiene compras registradas.</p>
              </CardContent>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Venta</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead className="hidden md:table-cell">Productos</TableHead>
                    <TableHead className="text-right pr-5">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {saleRows.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="pl-5">
                        <Link href={`/sales?sale=${s.id}`} className="hover:text-primary">
                          #{s.number}
                        </Link>
                        {s.status === "voided" ? <Badge variant="destructive" className="ml-2">Anulada</Badge> : null}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {formatDate(s.sale_date)}
                        {s.payment_method ? ` · ${PAYMENT_METHOD_LABELS[s.payment_method]}` : ""}
                      </TableCell>
                      <TableCell className="hidden max-w-80 truncate text-muted-foreground md:table-cell">
                        {s.sale_items.map((i) => `${Number(i.quantity)}× ${i.description}`).join(", ")}
                      </TableCell>
                      <TableCell className="pr-5 text-right font-medium tabular">{money(s.total)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </div>

        <div className="grid content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Contacto</CardTitle>
              <SegmentBadge segment={insight.segment} />
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              <p className="text-xs text-muted-foreground">{SEGMENT_DESCRIPTIONS[insight.segment]}</p>
              {c.email ? (
                <a href={`mailto:${c.email}`} className="flex items-center gap-2 hover:text-primary">
                  <Mail className="size-4 text-muted-foreground" /> {c.email}
                </a>
              ) : null}
              {c.phone ? (
                <a href={`tel:${c.phone}`} className="flex items-center gap-2 hover:text-primary">
                  <Phone className="size-4 text-muted-foreground" /> {c.phone}
                </a>
              ) : null}
              {c.address ? (
                <p className="flex items-center gap-2">
                  <MapPin className="size-4 text-muted-foreground" /> {c.address}
                </p>
              ) : null}
              {c.tags.length > 0 ? (
                <div className="flex flex-wrap gap-1 pt-1">
                  {c.tags.map((t) => (
                    <Badge key={t} variant="secondary">
                      {t}
                    </Badge>
                  ))}
                </div>
              ) : null}
              <p className="pt-1 text-xs text-muted-foreground">Cliente desde {formatDate(c.created_at)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Notas internas</CardTitle>
            </CardHeader>
            <CardContent>
              <CustomerNotes
                customerId={c.id}
                notes={(notes ?? []).map((n) => ({
                  id: n.id,
                  body: n.body,
                  created_at: n.created_at,
                  author: (n.author_id && authorName.get(n.author_id)) || "Usuario",
                  canDelete: isAdmin || n.author_id === ctx.user.id,
                }))}
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
