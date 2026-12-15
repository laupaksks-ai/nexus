"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { useServerAction } from "@/hooks/use-server-action";
import { sendTemplateMessageAction } from "./actions";

export function SendMessageForm({ orderId, templates }: { orderId: string; templates: { id: string; name: string }[] }) {
  const router = useRouter();
  const [template, setTemplate] = useState(templates[0]?.id ?? "");
  const { run, pending } = useServerAction(sendTemplateMessageAction);
  if (!templates.length) return <p className="text-xs text-muted-foreground">No hay plantillas activas.</p>;
  return (
    <div className="flex items-end gap-2">
      <label className="grid flex-1 gap-1 text-xs text-muted-foreground">
        Plantilla
        <NativeSelect value={template} onChange={(e) => setTemplate(e.target.value)}>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </NativeSelect>
      </label>
      <Button disabled={pending || !template} onClick={async () => (await run(orderId, template)).ok && router.refresh()}>
        <Send /> Enviar
      </Button>
    </div>
  );
}
