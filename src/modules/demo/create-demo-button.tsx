"use client";

import { useRouter } from "next/navigation";
import { FlaskConical, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useServerAction } from "@/hooks/use-server-action";
import { createDemoOrganizationAction } from "@/modules/demo/actions";

export function CreateDemoButton() {
  const router = useRouter();
  const { run, pending } = useServerAction(createDemoOrganizationAction, {
    onSuccess: () => {
      router.push("/dashboard");
      router.refresh();
    },
  });
  return (
    <Button variant="outline" disabled={pending} onClick={() => void run()}>
      {pending ? <Loader2 className="animate-spin" /> : <FlaskConical />}
      {pending ? "Generando datos ficticios…" : "Explorar con datos ficticios"}
    </Button>
  );
}
