"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { WEEKDAY_LABELS } from "@/lib/dates";
import { COLORS, TIME_OFF_KINDS } from "@/lib/validation/booking";
import { cn } from "@/lib/utils";
import { addTimeOffAction, deleteTimeOffAction, saveEmployeeAction, saveWeeklyScheduleAction, setEmployeeServicesAction } from "@/modules/staff/actions";

export interface EmployeeRow {
  id: string;
  display_name: string;
  phone: string | null;
  email: string | null;
  bio: string | null;
  color: string;
  commission_rate: number;
  user_id: string | null;
  active: boolean;
}

export interface MemberOption {
  user_id: string;
  label: string;
}

export function EmployeeForm({ employee, members, onSaved }: { employee?: EmployeeRow; members: MemberOption[]; onSaved?: (id: string) => void }) {
  const router = useRouter();
  const [color, setColor] = useState(employee?.color ?? COLORS[2]);
  const { run, pending, fieldErrors } = useServerAction(saveEmployeeAction, {
    onSuccess: (d) => {
      router.refresh();
      onSaved?.(d.id);
    },
  });
  const id = employee?.id ?? "new";
  return (
    <form action={(fd) => void run(employee?.id ?? null, fd)} className="grid gap-4" noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Nombre visible" htmlFor={`${id}-name`} error={fieldErrors.display_name} hint="Es el que ven los clientes al reservar.">
          <Input id={`${id}-name`} name="display_name" defaultValue={employee?.display_name} required maxLength={80} />
        </FormField>
        <FormField label="Cuenta vinculada" htmlFor={`${id}-user`} error={fieldErrors.user_id} hint="Con cuenta, ve su propia agenda y sus clientes.">
          <NativeSelect id={`${id}-user`} name="user_id" defaultValue={employee?.user_id ?? ""}>
            <option value="">Sin cuenta</option>
            {members.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Teléfono" htmlFor={`${id}-phone`} error={fieldErrors.phone}>
          <Input id={`${id}-phone`} name="phone" type="tel" defaultValue={employee?.phone ?? ""} placeholder="11 2345 6789" />
        </FormField>
        <FormField label="Correo" htmlFor={`${id}-email`} error={fieldErrors.email}>
          <Input id={`${id}-email`} name="email" type="email" defaultValue={employee?.email ?? ""} />
        </FormField>
        <FormField label="Comisión (%)" htmlFor={`${id}-com`} error={fieldErrors.commission_rate} hint="Se usa en la liquidación (fase de finanzas).">
          <Input id={`${id}-com`} name="commission_rate" type="number" inputMode="decimal" min={0} max={100} step="0.5" defaultValue={employee?.commission_rate ?? 0} />
        </FormField>
        <fieldset className="grid gap-1.5">
          <legend className="mb-1.5 text-sm font-medium">Color en la agenda</legend>
          <input type="hidden" name="color" value={color} />
          <div className="flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                className={cn("size-7 cursor-pointer rounded-full border-2 border-transparent", color === c && "border-foreground")}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </fieldset>
      </div>
      <FormField label="Presentación (opcional)" htmlFor={`${id}-bio`} error={fieldErrors.bio}>
        <Textarea id={`${id}-bio`} name="bio" rows={2} maxLength={500} defaultValue={employee?.bio ?? ""} placeholder="Especialista en fades y barba." />
      </FormField>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={employee?.active ?? true} className="size-4 accent-zinc-200" />
        Activo (recibe turnos)
      </label>
      <SubmitButton pending={pending} className="justify-self-start">
        {employee ? "Guardar cambios" : "Agregar barbero"}
      </SubmitButton>
    </form>
  );
}

export function NewEmployeeDialog({ members, trigger }: { members: MemberOption[]; trigger: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Nuevo barbero</DialogTitle>
          <DialogDescription>Podés cargarlo sin cuenta y vincularlo después, cuando acepte la invitación.</DialogDescription>
        </DialogHeader>
        <EmployeeForm
          members={members}
          onSaved={(id) => {
            setOpen(false);
            router.push(`/team/${id}`);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

export function EmployeeServicesForm({ employeeId, services, selected }: { employeeId: string; services: { id: string; name: string; active: boolean }[]; selected: string[] }) {
  const router = useRouter();
  const [ids, setIds] = useState(new Set(selected));
  const { run, pending } = useServerAction(setEmployeeServicesAction, { onSuccess: () => router.refresh() });
  if (services.length === 0) return <p className="text-sm text-muted-foreground">Primero creá servicios en la sección Servicios.</p>;
  return (
    <div className="grid gap-4">
      <ul className="grid gap-2 sm:grid-cols-2">
        {services.map((s) => (
          <li key={s.id}>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-accent/40">
              <input
                type="checkbox"
                className="size-4 accent-zinc-200"
                checked={ids.has(s.id)}
                onChange={(e) => {
                  const next = new Set(ids);
                  if (e.target.checked) next.add(s.id);
                  else next.delete(s.id);
                  setIds(next);
                }}
              />
              <span className="flex-1">{s.name}</span>
              {!s.active ? <span className="text-xs text-muted-foreground">pausado</span> : null}
            </label>
          </li>
        ))}
      </ul>
      <Button className="justify-self-start" disabled={pending} onClick={() => void run(employeeId, [...ids])}>
        Guardar servicios
      </Button>
    </div>
  );
}

interface Block {
  start_time: string;
  end_time: string;
}
type Week = { hours: Block[]; breaks: Block[] }[];

export function WeeklyScheduleForm({
  employeeId,
  hours,
  breaks,
}: {
  employeeId: string;
  hours: { weekday: number; start_time: string; end_time: string }[];
  breaks: { weekday: number; start_time: string; end_time: string }[];
}) {
  const router = useRouter();
  const [week, setWeek] = useState<Week>(() =>
    Array.from({ length: 7 }, (_, d) => ({
      hours: hours.filter((h) => h.weekday === d).map((h) => ({ start_time: h.start_time.slice(0, 5), end_time: h.end_time.slice(0, 5) })),
      breaks: breaks.filter((h) => h.weekday === d).map((h) => ({ start_time: h.start_time.slice(0, 5), end_time: h.end_time.slice(0, 5) })),
    })),
  );
  const { run, pending, fieldErrors } = useServerAction(saveWeeklyScheduleAction, { onSuccess: () => router.refresh() });
  const order = [1, 2, 3, 4, 5, 6, 0];

  function update(day: number, kind: "hours" | "breaks", fn: (blocks: Block[]) => Block[]) {
    setWeek((w) => w.map((d, i) => (i === day ? { ...d, [kind]: fn(d[kind]) } : d)));
  }
  function copyToWeekdays(from: number) {
    setWeek((w) => w.map((d, i) => (i >= 1 && i <= 5 && i !== from ? { hours: [...w[from]!.hours], breaks: [...w[from]!.breaks] } : d)));
  }
  function save() {
    const flat = (kind: "hours" | "breaks") => week.flatMap((d, weekday) => d[kind].map((b) => ({ weekday, ...b })));
    void run(employeeId, { hours: flat("hours"), breaks: flat("breaks") });
  }
  const hasErrors = Object.keys(fieldErrors).length > 0;

  return (
    <div className="grid gap-3">
      {order.map((day) => {
        const d = week[day]!;
        return (
          <div key={day} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[110px_1fr]">
            <div className="flex items-center justify-between sm:block">
              <p className="text-sm font-medium">{WEEKDAY_LABELS[day]}</p>
              <p className="text-xs text-muted-foreground">{d.hours.length ? "" : "No trabaja"}</p>
            </div>
            <div className="grid gap-2">
              {(["hours", "breaks"] as const).map((kind) =>
                d[kind].map((b, i) => (
                  <div key={`${kind}-${i}`} className="flex flex-wrap items-center gap-2">
                    <span className={cn("w-16 text-xs", kind === "breaks" ? "text-warning" : "text-muted-foreground")}>{kind === "hours" ? "Atiende" : "Descanso"}</span>
                    <Input
                      type="time"
                      aria-label="Desde"
                      value={b.start_time}
                      onChange={(e) => update(day, kind, (bs) => bs.map((x, j) => (j === i ? { ...x, start_time: e.target.value } : x)))}
                      className="h-8 w-28"
                    />
                    <span className="text-xs text-muted-foreground">a</span>
                    <Input
                      type="time"
                      aria-label="Hasta"
                      value={b.end_time}
                      onChange={(e) => update(day, kind, (bs) => bs.map((x, j) => (j === i ? { ...x, end_time: e.target.value } : x)))}
                      className="h-8 w-28"
                    />
                    <Button variant="ghost" size="icon-sm" aria-label="Quitar" onClick={() => update(day, kind, (bs) => bs.filter((_, j) => j !== i))}>
                      <Trash2 />
                    </Button>
                  </div>
                )),
              )}
              <div className="flex flex-wrap gap-1">
                <Button variant="ghost" size="sm" onClick={() => update(day, "hours", (bs) => [...bs, { start_time: "10:00", end_time: "20:00" }])}>
                  <Plus /> Horario
                </Button>
                {d.hours.length ? (
                  <Button variant="ghost" size="sm" onClick={() => update(day, "breaks", (bs) => [...bs, { start_time: "14:00", end_time: "15:00" }])}>
                    <Plus /> Descanso
                  </Button>
                ) : null}
                {day >= 1 && day <= 5 && d.hours.length ? (
                  <Button variant="ghost" size="sm" onClick={() => copyToWeekdays(day)}>
                    Copiar a lunes–viernes
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
      {hasErrors ? <p className="text-sm text-destructive">Revisá los horarios: el fin debe ser posterior al inicio.</p> : null}
      <Button className="justify-self-start" disabled={pending} onClick={save}>
        Guardar horario
      </Button>
    </div>
  );
}

export function TimeOffForm({ employeeId, today }: { employeeId: string | null; today: string }) {
  const router = useRouter();
  const [formKey, setFormKey] = useState(0);
  const { run, pending, fieldErrors } = useServerAction(addTimeOffAction, {
    onSuccess: () => {
      setFormKey((k) => k + 1);
      router.refresh();
    },
  });
  const kinds = employeeId ? (["vacation", "block"] as const) : (["closure", "holiday"] as const);
  const p = employeeId ?? "shop";
  return (
    <form key={formKey} action={(fd) => void run(fd)} className="grid gap-3" noValidate>
      <input type="hidden" name="employee_id" value={employeeId ?? ""} />
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Tipo" htmlFor={`${p}-kind`} error={fieldErrors.kind}>
          <NativeSelect id={`${p}-kind`} name="kind">
            {kinds.map((k) => (
              <option key={k} value={k}>
                {TIME_OFF_KINDS[k]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Motivo (opcional)" htmlFor={`${p}-reason`} error={fieldErrors.reason}>
          <Input id={`${p}-reason`} name="reason" maxLength={200} />
        </FormField>
        <div className="grid grid-cols-[1fr_110px] gap-2">
          <FormField label="Desde" htmlFor={`${p}-fd`} error={fieldErrors.from_date}>
            <Input id={`${p}-fd`} name="from_date" type="date" min={today} defaultValue={today} required />
          </FormField>
          <FormField label="Hora" htmlFor={`${p}-ft`} error={fieldErrors.from_time}>
            <Input id={`${p}-ft`} name="from_time" type="time" defaultValue="00:00" />
          </FormField>
        </div>
        <div className="grid grid-cols-[1fr_110px] gap-2">
          <FormField label="Hasta" htmlFor={`${p}-td`} error={fieldErrors.to_date}>
            <Input id={`${p}-td`} name="to_date" type="date" min={today} defaultValue={today} required />
          </FormField>
          <FormField label="Hora" htmlFor={`${p}-tt`} error={fieldErrors.to_time}>
            <Input id={`${p}-tt`} name="to_time" type="time" defaultValue="23:59" />
          </FormField>
        </div>
      </div>
      <SubmitButton pending={pending} className="justify-self-start">
        Agregar bloqueo
      </SubmitButton>
    </form>
  );
}

export function DeleteTimeOffButton({ id }: { id: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label="Eliminar bloqueo">
          <Trash2 />
        </Button>
      }
      title="¿Eliminar el bloqueo?"
      description="Esos horarios vuelven a estar disponibles para reservar."
      confirmLabel="Eliminar"
      action={() => deleteTimeOffAction(id)}
      onDone={() => router.refresh()}
    />
  );
}
