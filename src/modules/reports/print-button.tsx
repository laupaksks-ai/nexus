"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Opens the browser print dialog (print stylesheet hides the app chrome → "Guardar como PDF"). */
export function PrintButton() {
  return (
    <Button variant="outline" onClick={() => window.print()}>
      <Printer /> Imprimir / PDF
    </Button>
  );
}
