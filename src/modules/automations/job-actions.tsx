"use client";

import { useRouter } from "next/navigation";
import { RotateCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useServerAction } from "@/hooks/use-server-action";
import { cancelJobAction, retryJobAction } from "./actions";

export function JobActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const retry = useServerAction(retryJobAction);
  const cancel = useServerAction(cancelJobAction);
  if (status === "pending") {
    return (
      <Button variant="ghost" size="sm" disabled={cancel.pending} onClick={async () => (await cancel.run(id)).ok && router.refresh()}>
        <X /> Cancelar
      </Button>
    );
  }
  if (status === "failed" || status === "skipped" || status === "canceled") {
    return (
      <Button variant="ghost" size="sm" disabled={retry.pending} onClick={async () => (await retry.run(id)).ok && router.refresh()}>
        <RotateCw className={retry.pending ? "animate-spin" : undefined} /> Reintentar
      </Button>
    );
  }
  return null;
}
