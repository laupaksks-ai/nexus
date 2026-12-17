"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Lock, MinusCircle, PlusCircle, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatMoney, parseAmount } from "@/lib/format";
import { closeCashAction, cashMovementAction, openCashAction } from "@/modules/cash/actions";
import { cn } from "@/lib/utils";

// --- Apertura ------------------------------------------------------------------------
export function OpenCashForm({ registers, suggested }: { registers: { id: string; name: string }[]; suggested: number | null }) {
  const router = useRouter();
  const open = useServerAction(openCashAction, { onSuccess: () => router.refresh() });
  return (
    <form action={(fd) => void open.run(fd)} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" noValidate>
      {registers.length > 1 ? (
        <FormField label="Caja" htmlFor="register_id">
          <NativeSelect id="register_id" name="register_id">
            {registers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      ) : (
        <input type="hidden" name="register_id" value={registers[0]?.id ?? ""} />
      )}
      <FormField
        label="Efectivo inicial (cambio)"
        htmlFor="opening_amount"
        error={open.fieldErrors.opening_amount}
        hint={suggested !== null ? `El último cierre contó ${formatMoney(suggested)}.` : "Lo que hay en el cajón al empezar."}
      >
        <Input id="opening_amount" name="opening_amount" inputMode="decimal" defaultValue={suggested !== null ? String(suggested).replace(".", ",") : ""} placeholder="0,00" autoFocus />
      </FormField>
      <FormField label="Observación" htmlFor="notes" className={registers.length > 1 ? "sm:col-span-3" : ""}>
        <Input id="notes" name="notes" maxLength={500} placeholder="Opcional" />
      </FormField>
      <SubmitButton pending={open.pending} className={registers.length > 1 ? "" : "sm:col-start-3"}>
        <Unlock /> Abrir caja
      </SubmitButton>
    </form>
  );
}

// --- Movimientos manuales ----------------------------------------------------------------
const MOVEMENTS = {
  income: { title: "Ingreso de dinero", hint: "Entra efectivo y se registra como ingreso en finanzas.", icon: PlusCircle, label: "Ingreso" },
  expense: { title: "Gasto pagado con la caja", hint: "Sale efectivo y se registra como gasto en finanzas.", icon: MinusCircle, label: "Gasto" },
  withdrawal: { title: "Retiro de efectivo", hint: "Sale efectivo del cajón (por ejemplo, para depositar). No es un gasto.", icon: ArrowUpFromLine, label: "Retiro" },
  deposit: { title: "Refuerzo de cambio", hint: "Entra efectivo al cajón para tener cambio. No es un ingreso.", icon: ArrowDownToLine, label: "Refuerzo" },
} as const;

export function CashMovementDialog({
  sessionId,
  type,
  categories,
}: {
  sessionId: string;
  type: keyof typeof MOVEMENTS;
  categories: { id: string; name: string; kind: "income" | "expense" }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const meta = MOVEMENTS[type];
  const save = useServerAction(cashMovementAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  const cats = categories.filter((c) => c.kind === type);
  const Icon = meta.icon;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Icon /> {meta.label}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{meta.title}</DialogTitle>
          <DialogDescription>{meta.hint}</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void save.run(fd)} className="grid gap-4" noValidate>
          <input type="hidden" name="session_id" value={sessionId} />
          <input type="hidden" name="type" value={type} />
          <FormField label="Importe" htmlFor={`amount-${type}`} error={save.fieldErrors.amount}>
            <Input id={`amount-${type}`} name="amount" inputMode="decimal" placeholder="0,00" autoFocus />
          </FormField>
          {cats.length ? (
            <FormField label="Categoría" htmlFor={`cat-${type}`}>
              <NativeSelect id={`cat-${type}`} name="category_id" defaultValue="">
                <option value="">{type === "income" ? "Otros ingresos" : "Otros gastos"}</option>
                {cats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          ) : null}
          <FormField label="Detalle" htmlFor={`desc-${type}`} error={save.fieldErrors.description}>
            <Input id={`desc-${type}`} name="description" maxLength={300} placeholder={type === "expense" ? "Ej.: Artículos de limpieza" : type === "withdrawal" ? "Ej.: Depósito en banco" : "Detalle"} />
          </FormField>
          <DialogFooter>
            <SubmitButton pending={save.pending}>Registrar</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- Cierre y arqueo -----------------------------------------------------------------------
const BILLS = [20000, 10000, 2000, 1000, 500, 200, 100, 50, 20, 10];

export function CloseCashDialog({ sessionId, expected, tolerance }: { sessionId: string; expected: number; tolerance: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"bills" | "total">("bills");
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [coins, setCoins] = useState("");
  const [total, setTotal] = useState("");
  const close = useServerAction(closeCashAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });

  const counted = useMemo(() => {
    if (mode === "total") return parseAmount(total);
    let sum = 0;
    for (const b of BILLS) sum += b * (Number.parseInt(counts[b] ?? "", 10) || 0);
    return sum + (parseAmount(coins) ?? 0);
  }, [mode, total, counts, coins]);
  const diff = counted === null ? null : Math.round((counted - expected) * 100) / 100;
  const needsNote = diff !== null && diff !== 0 && Math.abs(diff) > tolerance;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Lock /> Cerrar caja
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Arqueo y cierre de caja</DialogTitle>
          <DialogDescription>Contá el efectivo del cajón. El sistema compara con lo esperado y registra la diferencia.</DialogDescription>
        </DialogHeader>
        <div className="flex gap-1 rounded-lg bg-secondary p-1 text-sm" role="tablist">
          {(["bills", "total"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={cn("flex-1 rounded-md px-3 py-1.5", mode === m ? "bg-background shadow-xs" : "text-muted-foreground")}
            >
              {m === "bills" ? "Contar billetes" : "Ingresar total"}
            </button>
          ))}
        </div>
        <form action={(fd) => void close.run(fd)} className="grid gap-4" noValidate>
          <input type="hidden" name="session_id" value={sessionId} />
          <input type="hidden" name="counted" value={counted === null ? "" : String(counted).replace(".", ",")} />
          {mode === "bills" ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {BILLS.map((b) => (
                <label key={b} className="flex items-center gap-2 rounded-lg border border-border px-2 py-1.5 text-sm">
                  <span className="w-16 shrink-0 tabular text-muted-foreground">{formatMoney(b, { compact: true })}</span>
                  <Input
                    inputMode="numeric"
                    aria-label={`Billetes de ${b}`}
                    value={counts[b] ?? ""}
                    onChange={(e) => setCounts((c) => ({ ...c, [b]: e.target.value.replace(/\D/g, "") }))}
                    className="h-8"
                    placeholder="0"
                  />
                </label>
              ))}
              <label className="flex items-center gap-2 rounded-lg border border-border px-2 py-1.5 text-sm">
                <span className="w-16 shrink-0 text-muted-foreground">Monedas</span>
                <Input inputMode="decimal" aria-label="Total en monedas" value={coins} onChange={(e) => setCoins(e.target.value)} className="h-8" placeholder="$ 0" />
              </label>
            </div>
          ) : (
            <FormField label="Efectivo contado" htmlFor="counted-total" error={close.fieldErrors.counted}>
              <Input id="counted-total" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="0,00" autoFocus />
            </FormField>
          )}

          <dl className="grid grid-cols-3 gap-2 rounded-xl border border-border p-3 text-center">
            <div>
              <dt className="text-xs text-muted-foreground">Esperado</dt>
              <dd className="font-semibold tabular">{formatMoney(expected)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Contado</dt>
              <dd className="font-semibold tabular">{counted === null ? "—" : formatMoney(counted)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Diferencia</dt>
              <dd className={cn("font-semibold tabular", diff !== null && diff > 0 && "text-success", diff !== null && diff < 0 && "text-destructive")}>
                {diff === null ? "—" : diff === 0 ? "Sin diferencia" : `${diff > 0 ? "Sobran" : "Faltan"} ${formatMoney(Math.abs(diff))}`}
              </dd>
            </div>
          </dl>

          <FormField label={needsNote ? "Observación (obligatoria por la diferencia)" : "Observación"} htmlFor="close-notes" error={close.fieldErrors.notes}>
            <Textarea id="close-notes" name="notes" maxLength={1000} rows={2} placeholder={needsNote ? "Explicá el motivo de la diferencia" : "Opcional"} />
          </FormField>
          <DialogFooter>
            <SubmitButton pending={close.pending} disabled={counted === null}>
              <Lock /> Confirmar cierre
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
