"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { useServerAction } from "@/hooks/use-server-action";
import { acceptInvitationAction } from "@/modules/organizations/actions";

export function AcceptInvite({ token }: { token: string }) {
  const router = useRouter();
  const { run, pending } = useServerAction(acceptInvitationAction, {
    onSuccess: () => {
      router.replace("/dashboard");
      router.refresh();
    },
  });
  return (
    <Button className="w-full" disabled={pending} onClick={() => void run(token)}>
      {pending ? <Loader2 className="animate-spin" /> : null}
      Aceptar invitación
    </Button>
  );
}
