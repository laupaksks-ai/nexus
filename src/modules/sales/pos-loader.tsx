"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

/** El punto de venta corre solo en el navegador (carrito local, lector, cámara). */
export const PointOfSaleClient = dynamic(() => import("@/modules/sales/pos").then((m) => m.PointOfSale), {
  ssr: false,
  loading: () => (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
      <Skeleton className="h-[60dvh] rounded-xl" />
      <Skeleton className="h-[60dvh] rounded-xl" />
    </div>
  ),
});
