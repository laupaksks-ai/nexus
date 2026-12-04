"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { useServerAction } from "@/hooks/use-server-action";
import { cancelSubscriptionAction, refreshBillingAction, startCheckoutAction } from "@/modules/billing/actions";

export function CheckoutButton({ plan, label, disabled }: { plan: string; label: string; disabled?: boolean }) {
  const { run, pending } = useServerAction(startCheckoutAction, {
    onSuccess: (d) => {
      toast.message("Redirigiendo a Mercado Pago…");
      window.location.assign(d.url);
    },
  });
  return (
    <Button className="w-full" disabled={disabled || pending} onClick={() => void run(plan)}>
      {pending ? <Loader2 className="animate-spin" /> : null}
      {label}
    </Button>
  );
}

export function RefreshBillingButton({ auto = false }: { auto?: boolean }) {
  const router = useRouter();
  const started = useRef(false);
  const { run, pending } = useServerAction(refreshBillingAction, {
    onSuccess: (d) => {
      toast.message(d.outcome === "activated" ? "¡Pago confirmado! Tu plan ya está activo." : "Estado actualizado desde Mercado Pago.");
      router.replace("/settings/billing");
      router.refresh();
    },
  });
  useEffect(() => {
    if (auto && !started.current) {
      started.current = true;
      void run();
    }
  }, [auto, run]);
  return (
    <Button variant="outline" size="sm" disabled={pending} onClick={() => void run()}>
      {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
      Verificar estado del pago
    </Button>
  );
}

export function CancelSubscriptionButton() {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={<Button variant="outline">Cancelar suscripción</Button>}
      title="¿Cancelar la suscripción?"
      description="Se cancela el débito automático en Mercado Pago y la empresa vuelve al plan Free con sus límites. Tus datos no se borran."
      confirmLabel="Cancelar suscripción"
      action={cancelSubscriptionAction}
      onDone={() => router.refresh()}
    />
  );
}
