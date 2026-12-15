"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import type { BookingSettings } from "@/lib/validation/booking";
import { saveBookingSettingsAction } from "@/modules/booking/settings-actions";

const NOTICE_OPTIONS = [
  { value: 0, label: "Sin mínimo" },
  { value: 30, label: "30 minutos" },
  { value: 60, label: "1 hora" },
  { value: 120, label: "2 horas" },
  { value: 240, label: "4 horas" },
  { value: 720, label: "12 horas" },
  { value: 1440, label: "24 horas" },
  { value: 2880, label: "48 horas" },
];

function NoticeSelect({ id, name, value }: { id: string; name: string; value: number }) {
  const options = NOTICE_OPTIONS.some((o) => o.value === value) ? NOTICE_OPTIONS : [...NOTICE_OPTIONS, { value, label: `${value} minutos` }];
  return (
    <NativeSelect id={id} name={name} defaultValue={String(value)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </NativeSelect>
  );
}

export function BookingSettingsForm({ settings, readOnly }: { settings: BookingSettings; readOnly: boolean }) {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(saveBookingSettingsAction, { onSuccess: () => router.refresh() });
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <fieldset disabled={readOnly} className="grid gap-4 sm:grid-cols-2">
        <FormField label="Intervalo entre horarios" htmlFor="bs-step" error={fieldErrors.slot_step_min} hint="Cada cuánto se ofrece un horario de inicio.">
          <NativeSelect id="bs-step" name="slot_step_min" defaultValue={String(settings.slot_step_min)}>
            {[5, 10, 15, 20, 30, 45, 60].map((v) => (
              <option key={v} value={v}>
                Cada {v} min
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Anticipación mínima para reservar" htmlFor="bs-notice" error={fieldErrors.min_notice_min}>
          <NoticeSelect id="bs-notice" name="min_notice_min" value={settings.min_notice_min} />
        </FormField>
        <FormField label="Reservas hasta (días)" htmlFor="bs-days" error={fieldErrors.max_days_ahead} hint="Ventana máxima hacia adelante.">
          <Input id="bs-days" name="max_days_ahead" type="number" min={1} max={180} defaultValue={settings.max_days_ahead} />
        </FormField>
        <FormField label="Cancelar o reprogramar online hasta" htmlFor="bs-cancel" error={fieldErrors.cancel_notice_min} hint="Antes de esa anticipación, solo por contacto directo.">
          <NoticeSelect id="bs-cancel" name="cancel_notice_min" value={settings.cancel_notice_min} />
        </FormField>
        <FormField label="Turnos activos por teléfono" htmlFor="bs-max" error={fieldErrors.max_active_per_phone} hint="Evita reservas abusivas.">
          <Input id="bs-max" name="max_active_per_phone" type="number" min={1} max={20} defaultValue={settings.max_active_per_phone} />
        </FormField>
        <FormField label="Visitas para considerar VIP" htmlFor="bs-vip" error={fieldErrors.vip_min_visits}>
          <Input id="bs-vip" name="vip_min_visits" type="number" min={2} max={500} defaultValue={settings.vip_min_visits} />
        </FormField>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="auto_confirm" defaultChecked={settings.auto_confirm} className="size-4 accent-zinc-200" />
          Confirmar automáticamente las reservas online (si no, quedan pendientes hasta que las confirmes)
        </label>
      </fieldset>
      {readOnly ? null : (
        <SubmitButton pending={pending} className="justify-self-start">
          Guardar ajustes
        </SubmitButton>
      )}
    </form>
  );
}

export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex gap-2">
      <Input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
      <Button
        type="button"
        variant="outline"
        aria-label="Copiar enlace"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            toast.success("Enlace copiado.");
          } catch {
            toast.error("No se pudo copiar. Seleccioná el enlace y copialo a mano.");
          }
        }}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}
