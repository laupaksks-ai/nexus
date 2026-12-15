"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatMoney } from "@/lib/format";
import { changeRepairStatusAction } from "./actions";
import { REPAIR_STATUSES, STATUS_LABELS, transitionAllowed, type RepairStatus } from "./status";

export function StatusControl({
  orderId,
  status,
  balance,
  hasFinalPrice,
  hasQuote,
  canDeliverWithDebt,
}: {
  orderId: string;
  status: RepairStatus;
  balance: number;
  hasFinalPrice: boolean;
  hasQuote: boolean;
  canDeliverWithDebt: boolean;
}) {
  const router = useRouter();
  const next = REPAIR_STATUSES.filter((s) => transitionAllowed(status, s));
  const [target, setTarget] = useState<RepairStatus | "">(next[0] ?? "");
  const { run, pending } = useServerAction(changeRepairStatusAction.bind(null, orderId));
  if (next.length === 0) return null;

  const delivering = target === "delivered";
  const needsQuote = (target === "quote_sent" || target === "awaiting_approval") && !hasQuote;
  const blocked = (delivering && !hasFinalPrice) || needsQuote || (delivering && balance > 0 && !canDeliverWithDebt);

  return (
    <form
      className="grid gap-2"
      action={async (fd) => {
        const r = await run(fd);
        if (r.ok) router.refresh();
      }}
    >
      <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
        <NativeSelect name="status" value={target} onChange={(e) => setTarget(e.target.value as RepairStatus)} aria-label="Nuevo estado">
          {next.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
        <Input name="note" maxLength={500} placeholder="Nota para el historial (opcional)" aria-label="Nota" />
        <SubmitButton pending={pending} disabled={blocked}>
          {delivering ? "Entregar" : "Cambiar estado"}
        </SubmitButton>
      </div>
      {needsQuote ? <Hint>Cargá el presupuesto en “Datos de la orden” antes de enviarlo.</Hint> : null}
      {delivering && !hasFinalPrice ? <Hint>Cargá el importe final en “Datos de la orden” antes de entregar.</Hint> : null}
      {delivering && hasFinalPrice && balance > 0 ? (
        canDeliverWithDebt ? (
          <label className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
            <input type="checkbox" name="allow_debt" required className="mt-0.5 size-4 accent-[var(--primary)]" />
            <span>
              Saldo pendiente de <strong>{formatMoney(balance)}</strong>. Autorizo entregar con deuda (queda registrado a tu nombre).
            </span>
          </label>
        ) : (
          <Hint>
            Saldo pendiente de {formatMoney(balance)}: registrá el pago antes de entregar. Solo un propietario o administrador puede autorizar la entrega con deuda.
          </Hint>
        )
      ) : null}
    </form>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-sm text-warning">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
