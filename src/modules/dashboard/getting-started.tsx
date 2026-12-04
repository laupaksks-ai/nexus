import Link from "next/link";
import { ArrowRight, FlaskConical, Package, Users, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CreateDemoButton } from "@/modules/demo/create-demo-button";

export function GettingStarted({ canManageProducts, hasDemo }: { canManageProducts: boolean; hasDemo: boolean }) {
  const steps = [
    { href: "/finance?new=1", icon: Wallet, title: "Registrá un ingreso o gasto", text: "Empezá por los movimientos de este mes." },
    ...(canManageProducts
      ? [{ href: "/inventory?new=1", icon: Package, title: "Cargá tus productos", text: "Con costo y precio para calcular márgenes." }]
      : []),
    { href: "/customers?new=1", icon: Users, title: "Agregá tus clientes", text: "Para segmentarlos y detectar recompras." },
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <Card className="px-5">
        <p className="font-medium">Primeros pasos</p>
        <ol className="grid gap-3">
          {steps.map((s, i) => (
            <li key={s.href}>
              <Link href={s.href} className="group flex items-center gap-4 rounded-xl border border-border/70 p-4 transition-all hover:border-primary/40 hover:bg-accent/30">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
                  <s.icon className="size-5" />
                </span>
                <span className="flex-1">
                  <span className="block text-sm font-medium">
                    {i + 1}. {s.title}
                  </span>
                  <span className="block text-xs text-muted-foreground">{s.text}</span>
                </span>
                <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
              </Link>
            </li>
          ))}
        </ol>
      </Card>
      <Card className="relative overflow-hidden px-5">
        <div className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-primary/25 blur-3xl" />
        <FlaskConical className="relative size-6 text-primary" />
        <div className="relative">
          <p className="font-medium">¿Querés explorar primero?</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Creá una empresa de demostración separada, con 12 meses de datos ficticios claramente identificados. Tu empresa real no se modifica.
          </p>
        </div>
        <div className="relative">
          {hasDemo ? (
            <Button variant="outline" disabled>
              Ya tenés una empresa demo (cambiá desde el selector)
            </Button>
          ) : (
            <CreateDemoButton />
          )}
        </div>
      </Card>
    </div>
  );
}
