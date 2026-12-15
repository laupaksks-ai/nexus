"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, CalendarCheck2, Check, Clock, Loader2, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useActionData } from "@/hooks/use-action-data";
import { useServerAction } from "@/hooks/use-server-action";
import { addDays, todayIn, timeIn, weekdayOf } from "@/lib/dates";
import { formatDate, formatMinutes, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getPublicSlotsAction, joinWaitlistAction, publicBookAction, type BookingConfirmation, type PublicSlot } from "@/modules/booking/public-actions";

export interface PublicPage {
  tenant: { name: string; slug: string; address: string | null; city: string | null; phone: string | null; timezone: string; currency: string; is_demo: boolean };
  settings: { max_days_ahead: number; cancel_notice_min: number };
  services: { id: string; name: string; description: string | null; duration_min: number; price: number; deposit_amount: number }[];
  employees: { id: string; name: string; color: string; bio: string | null; service_ids: string[] }[];
}

const SHORT_DAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

function Step({ n, title, done, children, onEdit, summary }: { n: number; title: string; done: boolean; summary?: string; onEdit?: () => void; children?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card/60 p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border text-xs", done ? "border-silver bg-silver text-black" : "border-border")}>
          {done ? <Check className="size-3.5" /> : n}
        </span>
        <h2 className="flex-1 font-medium">{title}</h2>
        {done && onEdit ? (
          <button type="button" onClick={onEdit} className="cursor-pointer text-xs text-silver hover:underline">
            Cambiar
          </button>
        ) : null}
      </div>
      {done && summary ? <p className="mt-1 pl-9 text-sm text-muted-foreground">{summary}</p> : null}
      {children ? <div className="mt-4">{children}</div> : null}
    </section>
  );
}

export function BookingFlow({ page }: { page: PublicPage }) {
  const { tenant } = page;
  const tz = tenant.timezone;
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [employeeId, setEmployeeId] = useState<string | null | undefined>(undefined); // null = cualquiera
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<PublicSlot | null>(null);
  const [confirmation, setConfirmation] = useState<BookingConfirmation | null>(null);
  const [reload, setReload] = useState(0);

  const service = page.services.find((s) => s.id === serviceId) ?? null;
  const eligible = useMemo(() => page.employees.filter((e) => serviceId && e.service_ids.includes(serviceId)), [page.employees, serviceId]);
  const today = todayIn(tz);
  const days = useMemo(() => Array.from({ length: Math.min(page.settings.max_days_ahead, 21) }, (_, i) => addDays(today, i)), [today, page.settings.max_days_ahead]);
  const lastDay = addDays(today, page.settings.max_days_ahead);

  const slotsKey = serviceId && employeeId !== undefined && date ? `${serviceId}|${employeeId ?? "any"}|${date}|${reload}` : null;
  const { data: slots, error: slotsError, loading: loadingSlots } = useActionData<PublicSlot[]>(slotsKey, () =>
    getPublicSlotsAction(tenant.slug, serviceId!, employeeId ?? null, date!),
  );

  const book = useServerAction(publicBookAction, { onSuccess: (d) => setConfirmation(d) });
  const waitlist = useServerAction(joinWaitlistAction);
  const [waitlistDone, setWaitlistDone] = useState(false);

  if (confirmation) {
    const manage = `/b/${tenant.slug}/turno/${confirmation.token}`;
    return (
      <div className="grid gap-4 rounded-xl border border-silver/30 bg-card/70 p-6 text-center">
        <CalendarCheck2 className="mx-auto size-10 text-silver" />
        <div>
          <h2 className="text-xl font-semibold">{confirmation.status === "confirmed" ? "¡Turno confirmado!" : "Solicitud recibida"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {confirmation.status === "confirmed" ? "Te esperamos." : "La barbería tiene que confirmarlo. Si necesitás, comunicate con ellos."}
          </p>
        </div>
        <dl className="mx-auto grid gap-1 text-sm">
          <dd className="font-medium first-letter:uppercase">{formatDate(confirmation.starts_at, tz, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false })}</dd>
          <dd className="text-muted-foreground">
            {confirmation.service} con {confirmation.employee}
          </dd>
          {tenant.address ? <dd className="text-muted-foreground">{[tenant.address, tenant.city].filter(Boolean).join(", ")}</dd> : null}
        </dl>
        {service && service.deposit_amount > 0 ? (
          <p className="rounded-lg border border-border bg-secondary/50 p-3 text-xs text-muted-foreground">
            Este servicio lleva una seña de {formatMoney(service.deposit_amount, tenant.currency)}. Coordiná el pago directamente con la barbería.
          </p>
        ) : null}
        <div className="grid gap-2 rounded-lg border border-border p-3 text-left text-sm">
          <p className="font-medium">Guardá este enlace para cancelar o reprogramar</p>
          <Link href={manage} className="break-all font-mono text-xs text-silver underline">
            {typeof window === "undefined" ? manage : `${window.location.origin}${manage}`}
          </Link>
        </div>
        <Button variant="outline" onClick={() => window.location.reload()}>
          Reservar otro turno
        </Button>
      </div>
    );
  }

  if (page.services.length === 0) {
    return <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Esta barbería todavía no publicó servicios para reservar online.</p>;
  }

  return (
    <div className="grid gap-3">
      <Step
        n={1}
        title="Elegí el servicio"
        done={Boolean(service)}
        summary={service ? `${service.name} · ${formatMinutes(service.duration_min)} · ${formatMoney(service.price, tenant.currency)}` : undefined}
        onEdit={() => {
          setServiceId(null);
          setEmployeeId(undefined);
          setSlot(null);
        }}
      >
        {service ? null : (
          <ul className="grid gap-2">
            {page.services.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => {
                    setServiceId(s.id);
                    const e = page.employees.filter((x) => x.service_ids.includes(s.id));
                    setEmployeeId(e.length === 1 ? e[0]!.id : undefined);
                    setSlot(null);
                  }}
                  className="pressable flex w-full cursor-pointer items-center gap-3 rounded-lg border border-border px-4 py-3 text-left hover:border-silver/50 hover:bg-accent/40"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{s.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatMinutes(s.duration_min)}
                      {s.description ? ` · ${s.description}` : ""}
                    </p>
                  </div>
                  <span className="font-semibold tabular-nums">{formatMoney(s.price, tenant.currency)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Step>

      {service ? (
        <Step
          n={2}
          title="¿Con quién?"
          done={employeeId !== undefined}
          summary={employeeId === null ? "Cualquier barbero disponible" : eligible.find((e) => e.id === employeeId)?.name}
          onEdit={eligible.length > 1 ? () => (setEmployeeId(undefined), setSlot(null)) : undefined}
        >
          {employeeId !== undefined ? null : (
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setEmployeeId(null)}
                className="pressable flex cursor-pointer items-center gap-3 rounded-lg border border-border px-4 py-3 text-left hover:border-silver/50 hover:bg-accent/40"
              >
                <User className="size-5 text-silver" />
                <span>
                  <span className="block font-medium">Cualquiera</span>
                  <span className="text-xs text-muted-foreground">Más horarios disponibles</span>
                </span>
              </button>
              {eligible.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => setEmployeeId(e.id)}
                  className="pressable flex cursor-pointer items-center gap-3 rounded-lg border border-border px-4 py-3 text-left hover:border-silver/50 hover:bg-accent/40"
                >
                  <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: e.color }} aria-hidden />
                  <span className="min-w-0">
                    <span className="block font-medium">{e.name}</span>
                    {e.bio ? <span className="line-clamp-1 text-xs text-muted-foreground">{e.bio}</span> : null}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Step>
      ) : null}

      {service && employeeId !== undefined ? (
        <Step
          n={3}
          title="Día y horario"
          done={Boolean(slot)}
          summary={slot ? formatDate(slot.starts_at, tz, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false }) : undefined}
          onEdit={() => setSlot(null)}
        >
          {slot ? null : (
            <div className="grid gap-4">
              <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
                {days.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDate(d)}
                    aria-pressed={date === d}
                    className={cn(
                      "pressable flex w-14 shrink-0 cursor-pointer flex-col items-center rounded-lg border border-border py-2 text-xs hover:bg-accent/40",
                      date === d && "border-silver bg-secondary",
                    )}
                  >
                    <span className="text-muted-foreground">{d === today ? "Hoy" : SHORT_DAYS[weekdayOf(d)]}</span>
                    <span className="text-base font-semibold">{Number(d.slice(8))}</span>
                  </button>
                ))}
              </div>
              {page.settings.max_days_ahead > days.length ? (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  Otra fecha:
                  <input
                    type="date"
                    min={today}
                    max={lastDay}
                    value={date ?? ""}
                    onChange={(e) => e.target.value && setDate(e.target.value)}
                    className="h-8 rounded-md border border-input bg-card/60 px-2 [color-scheme:dark]"
                  />
                </label>
              ) : null}
              {!date ? (
                <p className="text-sm text-muted-foreground">Elegí un día para ver los horarios libres.</p>
              ) : loadingSlots ? (
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
              ) : slotsError ? (
                <div className="grid gap-2 text-sm">
                  <p className="text-destructive">{slotsError}</p>
                  <Button variant="outline" size="sm" className="justify-self-start" onClick={() => setReload((r) => r + 1)}>
                    Reintentar
                  </Button>
                </div>
              ) : slots?.length ? (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {slots.map((s) => (
                    <button
                      key={s.starts_at}
                      type="button"
                      onClick={() => setSlot(s)}
                      className="pressable cursor-pointer rounded-md border border-border py-2 text-sm tabular-nums hover:border-silver/60 hover:bg-accent/40"
                    >
                      {timeIn(s.starts_at, tz)}
                    </button>
                  ))}
                </div>
              ) : waitlistDone ? (
                <p className="text-sm text-muted-foreground">Listo: estás en la lista de espera para ese día.</p>
              ) : (
                <div className="grid gap-3">
                  <p className="text-sm text-muted-foreground">No quedan horarios libres ese día. Probá otro día o anotate en la lista de espera.</p>
                  <form
                    action={async (fd) => {
                      const r = await waitlist.run(tenant.slug, fd);
                      if (r.ok) setWaitlistDone(true);
                    }}
                    className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-start"
                    noValidate
                  >
                    <input type="hidden" name="service_id" value={service.id} />
                    <input type="hidden" name="employee_id" value={employeeId ?? ""} />
                    <input type="hidden" name="date" value={date} />
                    <FormField label="Nombre" htmlFor="wl-name" error={waitlist.fieldErrors.name}>
                      <Input id="wl-name" name="name" autoComplete="name" required />
                    </FormField>
                    <FormField label="Teléfono" htmlFor="wl-phone" error={waitlist.fieldErrors.phone}>
                      <Input id="wl-phone" name="phone" type="tel" autoComplete="tel" placeholder="11 2345 6789" required />
                    </FormField>
                    <SubmitButton pending={waitlist.pending} variant="outline" className="sm:mt-6">
                      Avisarme
                    </SubmitButton>
                  </form>
                </div>
              )}
            </div>
          )}
        </Step>
      ) : null}

      {service && slot ? (
        <Step n={4} title="Tus datos" done={false}>
          <form
            action={async (fd) => {
              const r = await book.run(tenant.slug, fd);
              if (!r.ok && /horario|disponible/i.test(r.error)) {
                setSlot(null);
                setReload((x) => x + 1);
              }
            }}
            className="grid gap-3"
            noValidate
          >
            <input type="hidden" name="service_id" value={service.id} />
            <input type="hidden" name="employee_id" value={employeeId ?? ""} />
            <input type="hidden" name="starts_at" value={slot.starts_at} />
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Nombre y apellido" htmlFor="bk-name" error={book.fieldErrors.name}>
                <Input id="bk-name" name="name" autoComplete="name" required maxLength={120} />
              </FormField>
              <FormField label="Teléfono (WhatsApp)" htmlFor="bk-phone" error={book.fieldErrors.phone} hint="Con código de área, sin 0 ni 15.">
                <Input id="bk-phone" name="phone" type="tel" autoComplete="tel" placeholder="11 2345 6789" required />
              </FormField>
              <FormField label="Correo (opcional)" htmlFor="bk-email" error={book.fieldErrors.email}>
                <Input id="bk-email" name="email" type="email" autoComplete="email" />
              </FormField>
              <FormField label="Comentario (opcional)" htmlFor="bk-notes" error={book.fieldErrors.notes}>
                <Textarea id="bk-notes" name="notes" rows={1} maxLength={500} />
              </FormField>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="accept_privacy" className="mt-0.5 size-4 accent-zinc-200" required />
              <span>
                Acepto que {tenant.name} use mis datos para gestionar el turno, según la{" "}
                <Link href="/privacidad" target="_blank" className="underline">
                  política de privacidad
                </Link>
                .
              </span>
            </label>
            {book.fieldErrors.accept_privacy ? <p className="text-xs text-destructive">{book.fieldErrors.accept_privacy[0]}</p> : null}
            <label className="flex items-start gap-2 text-sm text-muted-foreground">
              <input type="checkbox" name="marketing_consent" className="mt-0.5 size-4 accent-zinc-200" />
              Quiero recibir promociones y novedades (opcional, podés darte de baja cuando quieras).
            </label>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="size-3.5" /> Podés cancelar o reprogramar online hasta{" "}
              {page.settings.cancel_notice_min >= 60 ? `${Math.round(page.settings.cancel_notice_min / 60)} h` : `${page.settings.cancel_notice_min} min`} antes.
            </p>
            <SubmitButton pending={book.pending} size="lg">
              Confirmar turno
            </SubmitButton>
            <button type="button" onClick={() => setSlot(null)} className="inline-flex cursor-pointer items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="size-3.5" /> Elegir otro horario
            </button>
          </form>
        </Step>
      ) : null}
    </div>
  );
}
