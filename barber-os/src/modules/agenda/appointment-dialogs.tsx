"use client";

import { useRouter } from "next/navigation";
import { useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { Loader2, Search, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useActionData } from "@/hooks/use-action-data";
import { useServerAction } from "@/hooks/use-server-action";
import { formatMoney } from "@/lib/format";
import { PAYMENT_METHODS } from "@/lib/validation/booking";
import { cn } from "@/lib/utils";
import {
  chargeAppointmentAction,
  createAppointmentAction,
  getSlotsAction,
  rescheduleAppointmentAction,
  searchCustomersAction,
  setAppointmentStatusAction,
  type CustomerHit,
  type SlotOption,
} from "@/modules/agenda/actions";

export interface EmployeeOption {
  id: string;
  name: string;
  color: string;
  service_ids: string[];
}
export interface ServiceOption {
  id: string;
  name: string;
  duration_min: number;
  price: number;
}

/** Horarios libres sugeridos por el motor de disponibilidad (la hora también se puede escribir a mano). */
function SlotPicker({ serviceId, employeeId, date, value, onChange }: { serviceId: string; employeeId: string; date: string; value: string; onChange: (t: string) => void }) {
  const key = serviceId && employeeId && date ? `${serviceId}|${employeeId}|${date}` : null;
  const { data: slots, loading } = useActionData<SlotOption[]>(key, () => getSlotsAction(serviceId, employeeId, date));

  if (!serviceId || !employeeId) return <p className="text-xs text-muted-foreground">Elegí servicio y barbero para ver horarios libres.</p>;
  if (loading) return <Loader2 className="size-4 animate-spin text-muted-foreground" />;
  if (!slots?.length) return <p className="text-xs text-muted-foreground">Sin horarios libres según su agenda. Podés escribir la hora a mano si corresponde.</p>;
  return (
    <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
      {slots.map((s) => (
        <button
          key={s.time}
          type="button"
          onClick={() => onChange(s.time)}
          className={cn("pressable rounded-md border border-border px-2 py-1 text-xs tabular-nums hover:bg-accent", value === s.time && "border-silver bg-secondary")}
        >
          {s.time}
        </button>
      ))}
    </div>
  );
}

function CustomerPicker({ error }: { error?: string[] }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<CustomerHit | null>(null);
  const [creating, setCreating] = useState(false);
  const term = useDeferredValue(query.trim());
  const { data } = useActionData<CustomerHit[]>(!selected && !creating && term.length >= 2 ? term : null, () => searchCustomersAction(term));
  const hits = data ?? [];

  if (selected) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm">
        <input type="hidden" name="customer_id" value={selected.id} />
        <span>
          {selected.full_name} <span className="text-xs text-muted-foreground">{selected.phone}</span>
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Cambiar cliente"
          onClick={() => setSelected(null)}
        >
          <X />
        </Button>
      </div>
    );
  }
  if (creating) {
    return (
      <div className="grid gap-2 rounded-lg border border-border p-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <FormField label="Nombre" htmlFor="na-cname" error={error}>
            <Input id="na-cname" name="customer_name" defaultValue={/\d/.test(query) ? "" : query} required maxLength={120} />
          </FormField>
          <FormField label="Teléfono" htmlFor="na-cphone">
            <Input id="na-cphone" name="customer_phone" type="tel" defaultValue={/\d/.test(query) ? query : ""} placeholder="11 2345 6789" required />
          </FormField>
        </div>
        <p className="text-xs text-muted-foreground">Si el teléfono ya existe, se usa esa ficha.</p>
        <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => setCreating(false)}>
          Buscar cliente existente
        </Button>
      </div>
    );
  }
  return (
    <div className="grid gap-1.5">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label="Buscar cliente" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nombre o teléfono" className="pl-8" autoComplete="off" />
      </div>
      {hits.length ? (
        <ul className="max-h-40 overflow-y-auto rounded-lg border border-border">
          {hits.map((h) => (
            <li key={h.id}>
              <button
                type="button"
                className="flex w-full cursor-pointer justify-between px-3 py-2 text-left text-sm hover:bg-accent"
                onClick={() => setSelected(h)}
              >
                <span>{h.full_name}</span>
                <span className="text-xs text-muted-foreground">{h.phone}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error[0]}</p> : null}
      <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => setCreating(true)}>
        <UserPlus /> Cliente nuevo
      </Button>
    </div>
  );
}

export function NewAppointmentDialog({
  trigger,
  services,
  employees,
  date,
  defaultEmployee,
}: {
  trigger: ReactNode;
  services: ServiceOption[];
  employees: EmployeeOption[];
  date: string;
  defaultEmployee?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [serviceId, setServiceId] = useState("");
  const [employeeId, setEmployeeId] = useState(defaultEmployee ?? (employees.length === 1 ? employees[0]!.id : ""));
  const [day, setDay] = useState(date);
  const [time, setTime] = useState("");
  const [formKey, setFormKey] = useState(0);
  const { run, pending, fieldErrors } = useServerAction(createAppointmentAction, {
    onSuccess: () => {
      setOpen(false);
      setFormKey((k) => k + 1);
      setServiceId("");
      setTime("");
      router.refresh();
    },
  });
  const eligible = useMemo(() => (serviceId ? employees.filter((e) => e.service_ids.includes(serviceId)) : employees), [serviceId, employees]);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setDay(date);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Nuevo turno</DialogTitle>
          <DialogDescription>El sistema impide superponer turnos del mismo barbero.</DialogDescription>
        </DialogHeader>
        <form key={formKey} action={(fd) => void run(fd)} className="grid gap-4" noValidate>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">Cliente</span>
            <CustomerPicker error={fieldErrors.customer_name} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Servicio" htmlFor="na-service" error={fieldErrors.service_id}>
              <NativeSelect
                id="na-service"
                name="service_id"
                value={serviceId}
                onChange={(e) => {
                  setServiceId(e.target.value);
                  setTime("");
                  const ok = employees.filter((x) => x.service_ids.includes(e.target.value));
                  if (!ok.some((x) => x.id === employeeId)) setEmployeeId(ok.length === 1 ? ok[0]!.id : "");
                }}
                required
              >
                <option value="">Elegí…</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.duration_min} min · {formatMoney(s.price)}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="Barbero" htmlFor="na-employee" error={fieldErrors.employee_id}>
              <NativeSelect id="na-employee" name="employee_id" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} required>
                <option value="">Elegí…</option>
                {eligible.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="Fecha" htmlFor="na-date" error={fieldErrors.date}>
              <Input id="na-date" name="date" type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
            </FormField>
            <FormField label="Hora" htmlFor="na-time" error={fieldErrors.time}>
              <Input id="na-time" name="time" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
            </FormField>
          </div>
          <SlotPicker serviceId={serviceId} employeeId={employeeId} date={day} value={time} onChange={setTime} />
          <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
            <FormField label="Origen" htmlFor="na-source">
              <NativeSelect id="na-source" name="source" defaultValue="staff">
                <option value="staff">Teléfono / mostrador</option>
                <option value="walk_in">Sin turno (walk-in)</option>
                <option value="whatsapp">WhatsApp</option>
              </NativeSelect>
            </FormField>
            <FormField label="Notas (opcional)" htmlFor="na-notes" error={fieldErrors.notes}>
              <Input id="na-notes" name="notes" maxLength={1000} />
            </FormField>
          </div>
          <SubmitButton pending={pending}>Agendar turno</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RescheduleDialog({
  appointmentId,
  serviceId,
  employeeId,
  date,
  time,
  employees,
  trigger,
}: {
  appointmentId: string;
  serviceId: string;
  employeeId: string;
  date: string;
  time: string;
  employees: EmployeeOption[];
  trigger: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [emp, setEmp] = useState(employeeId);
  const [day, setDay] = useState(date);
  const [t, setT] = useState(time);
  const { run, pending, fieldErrors } = useServerAction(rescheduleAppointmentAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  const eligible = employees.filter((e) => e.service_ids.includes(serviceId) || e.id === employeeId);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reprogramar turno</DialogTitle>
          <DialogDescription>Queda registrado en el historial del turno.</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(appointmentId, fd)} className="grid gap-4" noValidate>
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label="Barbero" htmlFor={`rs-${appointmentId}-e`} error={fieldErrors.employee_id}>
              <NativeSelect id={`rs-${appointmentId}-e`} name="employee_id" value={emp} onChange={(e) => setEmp(e.target.value)}>
                {eligible.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="Fecha" htmlFor={`rs-${appointmentId}-d`} error={fieldErrors.date}>
              <Input id={`rs-${appointmentId}-d`} name="date" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            </FormField>
            <FormField label="Hora" htmlFor={`rs-${appointmentId}-t`} error={fieldErrors.time}>
              <Input id={`rs-${appointmentId}-t`} name="time" type="time" value={t} onChange={(e) => setT(e.target.value)} />
            </FormField>
          </div>
          <SlotPicker serviceId={serviceId} employeeId={emp} date={day} value={t} onChange={setT} />
          <SubmitButton pending={pending}>Reprogramar</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CancelDialog({ appointmentId, trigger }: { appointmentId: string; trigger: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { run, pending } = useServerAction(setAppointmentStatusAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancelar turno</DialogTitle>
          <DialogDescription>El horario queda libre para otra reserva. La cancelación queda registrada.</DialogDescription>
        </DialogHeader>
        <FormField label="Motivo (opcional)" htmlFor={`cx-${appointmentId}`}>
          <Textarea id={`cx-${appointmentId}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} />
        </FormField>
        <Button variant="destructive" disabled={pending} onClick={() => void run(appointmentId, "cancelled", reason)}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          Cancelar turno
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function ChargeDialog({ appointmentId, amount, currency, trigger }: { appointmentId: string; amount: number; currency: string; trigger: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(chargeAppointmentAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar cobro</DialogTitle>
          <DialogDescription>
            Registra un pago recibido en el local (no procesa cobros). El turno queda como completado. Los cobros no se editan: se corrigen con un movimiento inverso.
          </DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(appointmentId, fd)} className="grid gap-4" noValidate>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={`Monto (${currency})`} htmlFor={`ch-${appointmentId}-a`} error={fieldErrors.amount}>
              <Input id={`ch-${appointmentId}-a`} name="amount" type="number" inputMode="decimal" min={0} step="any" defaultValue={amount} required />
            </FormField>
            <FormField label="Propina (opcional)" htmlFor={`ch-${appointmentId}-t`} error={fieldErrors.tip}>
              <Input id={`ch-${appointmentId}-t`} name="tip" type="number" inputMode="decimal" min={0} step="any" defaultValue={0} />
            </FormField>
            <FormField label="Medio de pago" htmlFor={`ch-${appointmentId}-m`} error={fieldErrors.method} className="sm:col-span-2">
              <NativeSelect id={`ch-${appointmentId}-m`} name="method" defaultValue="cash">
                {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="Nota (opcional)" htmlFor={`ch-${appointmentId}-n`} error={fieldErrors.note} className="sm:col-span-2">
              <Input id={`ch-${appointmentId}-n`} name="note" maxLength={300} />
            </FormField>
          </div>
          <SubmitButton pending={pending}>Registrar cobro</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
