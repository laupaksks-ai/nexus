import type { Metadata } from "next";
import { CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireTenant } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";
import { missingMessagingEnv, serverEnv } from "@/lib/env.server";
import { formatDateTime } from "@/lib/format";
import { WhatsAppAccountActions, WhatsAppConnectForm } from "@/modules/automations/whatsapp-settings";

export const metadata: Metadata = { title: "WhatsApp" };

export default async function WhatsAppSettingsPage() {
  const ctx = await requireTenant("settings:manage");
  const { data: account, error } = await ctx.supabase
    .from("whatsapp_accounts")
    .select("phone_number_id, business_account_id, status, display_phone, verified_name, last_error, last_checked_at")
    .eq("tenant_id", ctx.tenant.id)
    .maybeSingle();
  if (error) throw error;

  const env = serverEnv();
  const missing = missingMessagingEnv(env);
  const webhookReady = Boolean(env.WHATSAPP_APP_SECRET && env.WHATSAPP_VERIFY_TOKEN);
  const readOnly = ctx.access !== "full";
  const webhookUrl = `${publicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/api/webhooks/whatsapp`;

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            WhatsApp Business
            {!account ? (
              <Badge variant="outline">
                <CircleDashed /> No configurado
              </Badge>
            ) : account.status === "connected" ? (
              <Badge variant="success">
                <CircleCheck /> Conectado
              </Badge>
            ) : account.status === "error" ? (
              <Badge variant="destructive">
                <CircleAlert /> Con error
              </Badge>
            ) : (
              <Badge variant="warning">Pendiente de verificación</Badge>
            )}
          </CardTitle>
          <CardDescription>
            Envía los avisos automáticos y manuales desde el número de WhatsApp Business de tu negocio (API oficial de Meta, WhatsApp Cloud API). Sin una cuenta conectada no se
            envía ningún mensaje.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          {missing.length ? (
            <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
              <p className="font-medium text-warning">El servidor todavía no puede enviar mensajes.</p>
              <p className="mt-1 text-muted-foreground">
                Quien administra la instalación tiene que definir: <code className="text-foreground">{missing.join(", ")}</code>. Los pasos están en{" "}
                <code className="text-foreground">docs/INTEGRACIONES.md</code>.
              </p>
            </div>
          ) : null}

          {account ? (
            <dl className="grid gap-3 rounded-lg border border-border p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Número</dt>
                <dd className="font-medium">{account.display_phone ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Nombre verificado</dt>
                <dd className="font-medium">{account.verified_name || "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Phone number ID</dt>
                <dd className="font-mono text-xs">{account.phone_number_id}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Última verificación</dt>
                <dd>{account.last_checked_at ? formatDateTime(account.last_checked_at, ctx.tenant.timezone) : "—"}</dd>
              </div>
              {account.last_error ? (
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground">Último error</dt>
                  <dd className="text-destructive">{account.last_error}</dd>
                </div>
              ) : null}
              <div className="sm:col-span-2">
                <WhatsAppAccountActions disabled={readOnly || missing.length > 0} />
              </div>
            </dl>
          ) : null}

          <div className="grid gap-3">
            <p className="text-sm font-medium">{account ? "Reemplazar credenciales" : "Conectar"}</p>
            <WhatsAppConnectForm hasAccount={Boolean(account)} disabled={readOnly || missing.length > 0} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Estados de entrega (webhook)</CardTitle>
          <CardDescription>
            Para ver si cada mensaje fue entregado o leído, en la app de Meta configurá el webhook de WhatsApp con esta URL y el token de verificación de la instalación, y
            suscribite al campo <code>messages</code>.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <code className="break-all rounded-md border border-border bg-muted/40 px-3 py-2">{webhookUrl}</code>
          <p className={webhookReady ? "text-muted-foreground" : "text-warning"}>
            {webhookReady
              ? "El servidor tiene configurados WHATSAPP_APP_SECRET y WHATSAPP_VERIFY_TOKEN."
              : "Falta configurar WHATSAPP_APP_SECRET y WHATSAPP_VERIFY_TOKEN en el servidor: sin ellos los estados de entrega no se actualizan (los envíos funcionan igual)."}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
