"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Copy, Link2, MessageCircle, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatDateIn } from "@/lib/format";
import { createPortalLinkAction, revokePortalLinkAction } from "./actions";

export interface PortalLinkRow {
  id: string;
  created_at: string;
  expires_at: string;
  view_count: number;
  last_viewed_at: string | null;
  automatic: boolean;
}

export function PortalPanel({
  orderId,
  orderNumber,
  businessName,
  whatsapp,
  links,
  canWrite,
  timeZone,
}: {
  orderId: string;
  orderNumber: string;
  businessName: string;
  whatsapp: string | null;
  links: PortalLinkRow[];
  canWrite: boolean;
  timeZone: string;
}) {
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(null);
  const create = useServerAction(createPortalLinkAction.bind(null, orderId), {
    onSuccess: (d) => {
      setUrl(d.url);
      router.refresh();
    },
  });
  const message = url
    ? `Hola, te compartimos el seguimiento de tu orden ${orderNumber} en ${businessName}: ${url}`
    : "";

  return (
    <div className="grid gap-3 text-sm">
      {url ? (
        <div className="grid gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3">
          <p className="text-xs text-muted-foreground">
            Copialo ahora: por seguridad no se vuelve a mostrar.
          </p>
          <code className="break-all text-xs">{url}</code>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={async () => {
                await navigator.clipboard.writeText(url);
                toast.success("Enlace copiado.");
              }}
            >
              <Copy /> Copiar
            </Button>
            {whatsapp ? (
              <Button asChild size="sm" variant="outline">
                <a
                  href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(message)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle /> Abrir en WhatsApp
                </a>
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setUrl(null)}
            >
              Listo
            </Button>
          </div>
        </div>
      ) : canWrite ? (
        <form
          noValidate
          className="flex items-end gap-2"
          action={async (fd) => {
            await create.run(fd);
          }}
        >
          <label className="grid flex-1 gap-1 text-xs text-muted-foreground">
            Vigencia
            <NativeSelect name="days" defaultValue="30">
              {[7, 30, 60, 90].map((d) => (
                <option key={d} value={d}>
                  {d} días
                </option>
              ))}
            </NativeSelect>
          </label>
          <SubmitButton pending={create.pending} variant="outline">
            <Link2 /> Crear enlace
          </SubmitButton>
        </form>
      ) : null}

      {links.length ? (
        <ul className="grid gap-1.5">
          {links.map((l) => (
            <li
              key={l.id}
              className="flex items-center justify-between gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs"
            >
              <span className="text-muted-foreground">
                {l.automatic ? "Automático" : "Manual"} · vence{" "}
                {formatDateIn(l.expires_at, timeZone)} ·{" "}
                {l.view_count === 1 ? "1 visita" : `${l.view_count} visitas`}
              </span>
              {canWrite ? (
                <ConfirmAction
                  trigger={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Revocar enlace"
                    >
                      <X />
                    </Button>
                  }
                  title="¿Revocar el enlace?"
                  description="El cliente ya no va a poder abrirlo. Podés crear otro cuando quieras."
                  confirmLabel="Revocar"
                  action={() => revokePortalLinkAction(orderId, l.id)}
                  onDone={() => router.refresh()}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          No hay enlaces activos. El cliente ve estado, presupuesto, saldo y
          garantía; nunca el IMEI ni notas internas.
        </p>
      )}
    </div>
  );
}
