"use client";

import { Toaster as Sonner } from "sonner";

export function Toaster() {
  return (
    <Sonner
      theme="dark"
      position="bottom-right"
      // En el celular, los avisos aparecen por encima de la barra inferior.
      mobileOffset={{ bottom: "calc(5.25rem + env(safe-area-inset-bottom))", left: 12, right: 12 }}
      gap={10}
      toastOptions={{
        classNames: {
          toast: "!bg-popover !text-popover-foreground !border-border !rounded-xl !shadow-2xl",
          description: "!text-muted-foreground",
        },
      }}
    />
  );
}
