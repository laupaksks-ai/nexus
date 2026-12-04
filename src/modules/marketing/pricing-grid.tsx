import Link from "next/link";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Plan } from "@/types/domain";

const fmt = (v: number | null, unit: string) => (v === null ? `${unit} ilimitados` : `${formatNumber(v)} ${unit}`);

export function PricingGrid({ plans }: { plans: Plan[] }) {
  if (plans.length === 0) {
    return <p className="text-center text-sm text-muted-foreground">No se pudieron cargar los planes en este momento.</p>;
  }
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      {plans.map((p) => {
        const featured = p.id === "pro";
        const bullets = [
          fmt(p.max_users, "usuarios"),
          fmt(p.max_records, "registros"),
          p.max_ai_requests_month === null ? "Consultas de IA ilimitadas" : `${formatNumber(p.max_ai_requests_month)} consultas de IA / mes`,
          p.max_reports_month === null ? "Informes ilimitados" : `${formatNumber(p.max_reports_month)} informes / mes`,
          p.max_organizations === null ? "Empresas ilimitadas" : p.max_organizations === 1 ? "1 empresa" : `Hasta ${p.max_organizations} empresas`,
          ...(p.features?.predictions ? ["Predicciones y liquidez"] : []),
          ...(p.features?.audit_log ? ["Registro de auditoría"] : []),
        ];
        return (
          <div
            key={p.id}
            className={cn(
              "surface relative flex flex-col rounded-2xl border border-border p-6",
              featured && "glow-primary border-primary/50",
            )}
          >
            {featured ? (
              <span className="absolute -top-3 left-6 rounded-full border border-primary/40 bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground">
                Recomendado
              </span>
            ) : null}
            <h3 className="text-lg font-semibold">{p.name}</h3>
            <p className="mt-1 min-h-10 text-sm text-muted-foreground">{p.description}</p>
            <p className="mt-5 text-3xl font-semibold tracking-tight">
              {p.id === "enterprise" ? "A medida" : p.price_monthly_ars === 0 ? "Gratis" : formatMoney(p.price_monthly_ars, "ARS")}
              {p.price_monthly_ars > 0 ? <span className="text-sm font-normal text-muted-foreground"> /mes</span> : null}
            </p>
            <ul className="mt-6 grid gap-2 text-sm">
              {bullets.map((b) => (
                <li key={b} className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                  {b}
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-6">
              {p.id === "enterprise" ? (
                <p className="text-center text-xs text-muted-foreground">Se acuerda con el equipo comercial.</p>
              ) : (
                <Button asChild className="w-full" variant={featured ? "default" : "outline"}>
                  <Link href="/signup">{p.price_monthly_ars === 0 ? "Crear cuenta gratis" : `Empezar y pasar a ${p.name}`}</Link>
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
