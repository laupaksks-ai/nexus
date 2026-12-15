"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { useActionData } from "@/hooks/use-action-data";
import { useServerAction } from "@/hooks/use-server-action";
import { addDays, todayIn, timeIn } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { cancelByTokenAction, getPublicSlotsAction, rescheduleByTokenAction, type PublicSlot } from "@/modules/booking/public-actions";

export function ManageAppointment({ token, slug, serviceId, employeeId, timeZone }: { token: string; slug: string; serviceId: string; employeeId: string; timeZone: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "cancel" | "reschedule">("idle");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(addDays(todayIn(timeZone), 1));
  const cancel = useServerAction(cancelByTokenAction, { onSuccess: () => router.refresh() });
  const reschedule = useServerAction(rescheduleByTokenAction, {
    onSuccess: () => {
      setMode("idle");
      router.refresh();
    },
  });

  const { data: slots, loading } = useActionData<PublicSlot[]>(mode === "reschedule" ? date : null, () => getPublicSlotsAction(slug, serviceId, employeeId, date));

  if (mode === "cancel") {
    return (
      <div className="grid gap-3">
        <FormField label="¿Querés contarnos el motivo? (opcional)" htmlFor="cx-reason">
          <Textarea id="cx-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} />
        </FormField>
        <div className="flex flex-wrap gap-2">
          <Button variant="destructive" disabled={cancel.pending} onClick={() => void cancel.run(token, reason)}>
            {cancel.pending ? <Loader2 className="animate-spin" /> : null} Sí, cancelar turno
          </Button>
          <Button variant="ghost" onClick={() => setMode("idle")}>
            Volver
          </Button>
        </div>
      </div>
    );
  }
  if (mode === "reschedule") {
    return (
      <div className="grid gap-3">
        <label className="flex items-center gap-2 text-sm">
          Nuevo día:
          <input
            type="date"
            min={todayIn(timeZone)}
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="h-9 rounded-md border border-input bg-card/60 px-2 [color-scheme:dark]"
          />
        </label>
        <p className="text-xs text-muted-foreground first-letter:uppercase">{formatDate(date, timeZone, { weekday: "long", day: "numeric", month: "long" })}</p>
        {loading ? (
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        ) : slots?.length ? (
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {slots.map((s) => (
              <button
                key={s.starts_at}
                type="button"
                disabled={reschedule.pending}
                onClick={() => void reschedule.run(token, s.starts_at)}
                className={cn("pressable cursor-pointer rounded-md border border-border py-2 text-sm tabular-nums hover:border-silver/60 hover:bg-accent/40 disabled:opacity-50")}
              >
                {timeIn(s.starts_at, timeZone)}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Sin horarios libres ese día con el mismo barbero. Probá otra fecha.</p>
        )}
        <Button variant="ghost" className="justify-self-start" onClick={() => setMode("idle")}>
          Volver
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => setMode("reschedule")}>
        Reprogramar
      </Button>
      <Button variant="ghost" onClick={() => setMode("cancel")}>
        Cancelar turno
      </Button>
    </div>
  );
}
