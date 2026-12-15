"use client";

import { useRouter } from "next/navigation";
import { CalendarClock, Check, CircleDollarSign, MoreHorizontal, UserX, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useServerAction } from "@/hooks/use-server-action";
import { STATUS_LABELS } from "@/lib/appointments";
import { dateIn, timeIn } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { setAppointmentStatusAction, updateWaitlistAction } from "@/modules/agenda/actions";
import { CancelDialog, ChargeDialog, RescheduleDialog, type EmployeeOption } from "@/modules/agenda/appointment-dialogs";
import type { AgendaAppointment } from "@/server/agenda";

const STATUS_VARIANT = { pending: "warning", confirmed: "info", completed: "success", cancelled: "secondary", no_show: "destructive" } as const;
const SOURCE_LABELS: Record<string, string> = { online: "Online", staff: "Mostrador", walk_in: "Walk-in", whatsapp: "WhatsApp", ai: "IA" };

export function AppointmentCard({
  a,
  employees,
  timeZone,
  currency,
  canManage,
  canCharge,
}: {
  a: AgendaAppointment;
  employees: EmployeeOption[];
  timeZone: string;
  currency: string;
  canManage: boolean;
  canCharge: boolean;
}) {
  const router = useRouter();
  const { run, pending } = useServerAction(setAppointmentStatusAction, { onSuccess: () => router.refresh() });
  const employee = employees.find((e) => e.id === a.employee_id);
  const active = a.status === "pending" || a.status === "confirmed";
  const balance = Math.max(a.price - a.paid, 0);
  return (
    <article
      className={cn("relative rounded-lg border border-border bg-card/70 p-3 pl-4", !active && a.status !== "completed" && "opacity-60")}
      aria-label={`${timeIn(a.starts_at, timeZone)} ${a.customer?.full_name ?? ""}`}
    >
      <span className="absolute inset-y-2 left-1.5 w-1 rounded-full" style={{ backgroundColor: employee?.color ?? "#a1a1aa" }} aria-hidden />
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold tabular-nums">
            {timeIn(a.starts_at, timeZone)}–{timeIn(a.ends_at, timeZone)}
            <span className="ml-2 font-normal text-muted-foreground">{employee?.name}</span>
          </p>
          <p className="truncate font-medium">{a.customer?.full_name ?? "Cliente"}</p>
          <p className="truncate text-xs text-muted-foreground">
            {a.service} · {formatMoney(a.price, currency)} · {SOURCE_LABELS[a.source] ?? a.source}
          </p>
          {a.notes ? <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">“{a.notes}”</p> : null}
          {a.status === "cancelled" && a.cancel_reason ? <p className="mt-1 text-xs text-muted-foreground">Motivo: {a.cancel_reason}</p> : null}
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge variant={STATUS_VARIANT[a.status]}>{STATUS_LABELS[a.status]}</Badge>
            {a.paid > 0 ? <Badge variant="success">Cobrado {formatMoney(a.paid, currency)}</Badge> : null}
          </div>
        </div>
        {canManage && (active || a.status === "no_show" || (canCharge && a.status === "completed" && balance > 0)) ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Acciones del turno" disabled={pending}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {a.status === "pending" ? (
                <DropdownMenuItem onSelect={() => void run(a.id, "confirmed")}>
                  <Check /> Confirmar
                </DropdownMenuItem>
              ) : null}
              {a.status === "confirmed" ? (
                <DropdownMenuItem onSelect={() => void run(a.id, "completed")}>
                  <Check /> Completar sin cobro
                </DropdownMenuItem>
              ) : null}
              {a.status === "confirmed" ? (
                <DropdownMenuItem onSelect={() => void run(a.id, "no_show")}>
                  <UserX /> No asistió
                </DropdownMenuItem>
              ) : null}
              {a.status === "no_show" ? (
                <DropdownMenuItem onSelect={() => void run(a.id, "confirmed")}>
                  <Check /> Deshacer ausencia
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {canManage && (active || (a.status === "completed" && balance > 0)) ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {canCharge && balance > 0 ? (
            <ChargeDialog
              appointmentId={a.id}
              amount={balance}
              currency={currency}
              trigger={
                <Button size="sm" variant="secondary">
                  <CircleDollarSign /> Cobrar
                </Button>
              }
            />
          ) : null}
          {active ? (
            <RescheduleDialog
              appointmentId={a.id}
              serviceId={a.service_id}
              employeeId={a.employee_id}
              date={dateIn(a.starts_at, timeZone)}
              time={timeIn(a.starts_at, timeZone)}
              employees={employees}
              trigger={
                <Button size="sm" variant="ghost">
                  <CalendarClock /> Reprogramar
                </Button>
              }
            />
          ) : null}
          {active ? (
            <CancelDialog
              appointmentId={a.id}
              trigger={
                <Button size="sm" variant="ghost">
                  <XCircle /> Cancelar
                </Button>
              }
            />
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export function WaitlistActions({ id }: { id: string }) {
  const router = useRouter();
  const { run, pending } = useServerAction(updateWaitlistAction, { onSuccess: () => router.refresh() });
  return (
    <div className="flex gap-1">
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => void run(id, "contacted")}>
        Contactado
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => void run(id, "booked")}>
        Agendado
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => void run(id, "cancelled")}>
        Descartar
      </Button>
    </div>
  );
}
