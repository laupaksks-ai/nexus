"use client";

import { useRouter } from "next/navigation";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useServerAction } from "@/hooks/use-server-action";
import { markNotificationsReadAction } from "./actions";

export function MarkAllReadButton() {
  const router = useRouter();
  const { run, pending } = useServerAction(markNotificationsReadAction);
  return (
    <Button variant="outline" disabled={pending} onClick={async () => (await run()).ok && router.refresh()}>
      <CheckCheck /> Marcar todo como leído
    </Button>
  );
}
