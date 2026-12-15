"use client";

import { useRouter } from "next/navigation";
import { PlugZap, RefreshCw, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { connectWhatsAppAction, disconnectWhatsAppAction, recheckWhatsAppAction } from "./actions";

export function WhatsAppConnectForm({ hasAccount, disabled }: { hasAccount: boolean; disabled: boolean }) {
  const router = useRouter();
  const connect = useServerAction(connectWhatsAppAction);
  return (
    <form
      noValidate
      className="grid gap-4"
      action={async (fd) => {
        if ((await connect.run(fd)).ok) router.refresh();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Identificador del número (Phone number ID)" htmlFor="phone_number_id" error={connect.fieldErrors.phone_number_id}>
          <Input id="phone_number_id" name="phone_number_id" inputMode="numeric" autoComplete="off" required disabled={disabled} />
        </FormField>
        <FormField label="Cuenta de WhatsApp Business (opcional)" htmlFor="business_account_id" error={connect.fieldErrors.business_account_id} hint="WABA ID; sirve de referencia.">
          <Input id="business_account_id" name="business_account_id" inputMode="numeric" autoComplete="off" disabled={disabled} />
        </FormField>
      </div>
      <FormField
        label="Token de acceso permanente"
        htmlFor="access_token"
        error={connect.fieldErrors.access_token}
        hint="Token de un usuario del sistema con permiso whatsapp_business_messaging. Se guarda cifrado y no se vuelve a mostrar."
      >
        <Input id="access_token" name="access_token" type="password" autoComplete="off" required disabled={disabled} />
      </FormField>
      <div>
        <SubmitButton pending={connect.pending} disabled={disabled}>
          <PlugZap /> {hasAccount ? "Reemplazar y verificar" : "Verificar y conectar"}
        </SubmitButton>
      </div>
    </form>
  );
}

export function WhatsAppAccountActions({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const recheck = useServerAction(recheckWhatsAppAction);
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={disabled || recheck.pending} onClick={async () => (await recheck.run()).ok && router.refresh()}>
        <RefreshCw className={recheck.pending ? "animate-spin" : undefined} /> Verificar de nuevo
      </Button>
      <ConfirmAction
        trigger={
          <Button variant="outline" disabled={disabled}>
            <Unplug /> Desconectar
          </Button>
        }
        title="¿Desconectar WhatsApp?"
        description="Se borra el token guardado y se cancelan los mensajes en cola. Las automatizaciones dejan de enviar hasta que vuelvas a conectar."
        confirmLabel="Desconectar"
        action={disconnectWhatsAppAction}
        onDone={() => router.refresh()}
      />
    </div>
  );
}
