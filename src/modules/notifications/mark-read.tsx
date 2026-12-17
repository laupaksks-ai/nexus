"use client";

import { useRouter } from "next/navigation";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useServerAction } from "@/hooks/use-server-action";
import { markNotificationsReadAction } from "@/modules/notifications/actions";

export function MarkAllReadButton() {
  const router = useRouter();
  const { run, pending } = useServerAction(markNotificationsReadAction, { onSuccess: () => router.refresh() });
  return (
    <Button variant="outline" disabled={pending} onClick={() => void run(null)}>
      <CheckCheck /> Marcar todo como leído
    </Button>
  );
}
