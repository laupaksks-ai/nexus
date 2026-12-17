"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useServerAction } from "@/hooks/use-server-action";
import { toggleSupplierAction } from "@/modules/catalog/actions";

export function ToggleSupplierButton({ id, active }: { id: string; active: boolean }) {
  const router = useRouter();
  const { run, pending } = useServerAction(toggleSupplierAction, { onSuccess: () => router.refresh() });
  return (
    <Button variant="ghost" size="sm" disabled={pending} onClick={() => void run(id, !active)}>
      {active ? "Desactivar" : "Reactivar"}
    </Button>
  );
}
