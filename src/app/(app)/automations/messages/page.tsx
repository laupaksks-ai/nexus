import Link from "next/link";
import type { Metadata } from "next";
import { MessageSquare } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { Pagination } from "@/components/shared/pagination";
import { requireTenant } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { JobActions } from "@/modules/automations/job-actions";
import { DELIVERY_LABELS, EVENT_LABELS, JOB_STATUSES, JOB_STATUS_LABELS, JOB_STATUS_TONES, type JobStatus } from "@/modules/automations/schema";

export const metadata: Metadata = { title: "Mensajes" };
const PAGE_SIZE = 30;

/** Motivos internos guardados por la base, en palabras del usuario. */
const REASONS: Record<string, string> = {
  whatsapp_disconnected: "Se desconectó WhatsApp.",
  canceled_by_user: "Cancelado por un usuario.",
};

export default async function MessagesPage({ searchParams }: PageProps<"/automations/messages">) {
  const ctx = await requireTenant(["automations:manage", "messages:send"]);
  const sp = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const status = JOB_STATUSES.includes(sp.status as JobStatus) ? (sp.status as JobStatus) : "";
  const tz = ctx.tenant.timezone;

  let query = ctx.supabase
    .from("automation_jobs")
    .select(
      "id, status, event, attempts, max_attempts, run_at, last_error, created_at, repair_order_id, customers(full_name), repair_orders(order_number), message_templates(name), message_logs(status, error, sent_at)",
      { count: "exact" },
    )
    .eq("tenant_id", ctx.tenant.id)
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (status) query = query.eq("status", status);
  const { data: rows, count, error } = await query;
  if (error) throw error;
  const canAct = ctx.access === "full";

  return (
    <div className="grid gap-4">
      <FilterForm action="/automations/messages" className="flex flex-wrap gap-2">
        <NativeSelect name="status" defaultValue={status} aria-label="Estado" className="w-52">
          <option value="">Todos los estados</option>
          {JOB_STATUSES.map((s) => (
            <option key={s} value={s}>
              {JOB_STATUS_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
      </FilterForm>

      {(rows ?? []).length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title={status ? "No hay mensajes con ese estado" : "Todavía no se envió ningún mensaje"}
          description="Con WhatsApp conectado, los avisos de las reglas activas y los envíos manuales aparecen acá."
        />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fecha</TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead>Mensaje</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="hidden lg:table-cell">Detalle</TableHead>
                <TableHead className="w-28" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(rows ?? []).map((j) => {
                const log = j.message_logs[0];
                const st = j.status as JobStatus;
                return (
                  <TableRow key={j.id}>
                    <TableCell className="whitespace-nowrap text-sm tabular">
                      {formatDateTime(j.status === "pending" ? j.run_at : j.created_at, tz)}
                      {j.status === "pending" ? <span className="block text-xs text-muted-foreground">programado</span> : null}
                    </TableCell>
                    <TableCell>
                      <span className="block">{j.customers?.full_name ?? "—"}</span>
                      {j.repair_orders && j.repair_order_id ? (
                        <Link href={`/repairs/${j.repair_order_id}`} className="text-xs text-brand underline-offset-4 hover:underline">
                          {j.repair_orders.order_number}
                        </Link>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <span className="block">{j.message_templates?.name ?? "—"}</span>
                      <span className="text-xs text-muted-foreground">{EVENT_LABELS[j.event as keyof typeof EVENT_LABELS] ?? j.event}</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant={log?.status === "failed" ? "destructive" : JOB_STATUS_TONES[st]}>
                        {log ? DELIVERY_LABELS[log.status] ?? log.status : JOB_STATUS_LABELS[st]}
                      </Badge>
                      {j.attempts > 1 ? <span className="block text-xs text-muted-foreground">{j.attempts} intentos</span> : null}
                    </TableCell>
                    <TableCell className="hidden max-w-xs text-xs text-muted-foreground lg:table-cell">
                      {log?.error ?? (j.last_error ? REASONS[j.last_error] ?? j.last_error : "")}
                    </TableCell>
                    <TableCell className="text-right">{canAct ? <JobActions id={j.id} status={j.status} /> : null}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/automations/messages" params={{ status: status || undefined }} />
          </div>
        </Card>
      )}
    </div>
  );
}
