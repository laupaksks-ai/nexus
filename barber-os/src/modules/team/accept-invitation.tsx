"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useServerAction } from "@/hooks/use-server-action";
import { acceptInvitationAction } from "@/modules/team/actions";

export function AcceptInvitation({ token }: { token: string }) {
  const router = useRouter();
  const { run, pending } = useServerAction(acceptInvitationAction, {
    onSuccess: () => {
      router.replace("/dashboard");
      router.refresh();
    },
  });
  return (
    <Button className="w-full" disabled={pending} onClick={() => void run(token)}>
      {pending ? "Aceptando…" : "Aceptar invitación"}
    </Button>
  );
}
