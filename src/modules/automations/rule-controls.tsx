"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { cn } from "@/lib/utils";
import { deleteRuleAction, setRuleEnabledAction, setTemplateActiveAction } from "./actions";

/** Interruptor accesible (role="switch") que guarda al tocarlo. */
export function ToggleSwitch({ checked, label, onChange, disabled }: { checked: boolean; label: string; onChange: (v: boolean) => Promise<void>; disabled?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled || pending}
      onClick={() => start(() => onChange(!checked))}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-primary" : "bg-input",
      )}
    >
      <span className={cn("inline-block size-5 rounded-full bg-background shadow transition-transform", checked ? "translate-x-5" : "translate-x-0.5")} />
    </button>
  );
}

function useToggle(action: (id: string, v: boolean) => Promise<{ ok: boolean; error?: string; message?: string }>) {
  const router = useRouter();
  return (id: string) => async (v: boolean) => {
    const r = await action(id, v);
    if (r.ok) {
      if (r.message) toast.success(r.message);
      router.refresh();
    } else toast.error(r.error);
  };
}

export function RuleToggle({ id, enabled, name, disabled }: { id: string; enabled: boolean; name: string; disabled?: boolean }) {
  const toggle = useToggle(setRuleEnabledAction);
  return <ToggleSwitch checked={enabled} label={`Activar ${name}`} onChange={toggle(id)} disabled={disabled} />;
}

export function TemplateToggle({ id, active, name, disabled }: { id: string; active: boolean; name: string; disabled?: boolean }) {
  const toggle = useToggle(setTemplateActiveAction);
  return <ToggleSwitch checked={active} label={`Activar ${name}`} onChange={toggle(id)} disabled={disabled} />;
}

export function DeleteRuleButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label={`Eliminar ${name}`}>
          <Trash2 />
        </Button>
      }
      title="¿Eliminar la regla?"
      description="Los mensajes ya enviados quedan en el historial."
      confirmLabel="Eliminar"
      action={() => deleteRuleAction(id)}
      onDone={() => router.refresh()}
    />
  );
}
