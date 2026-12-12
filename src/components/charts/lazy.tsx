"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

/*
 * Los gráficos (recharts) pesan bastante: se cargan aparte, después de que la
 * pantalla ya se ve, para que el panel abra rápido en el celular.
 */
const ChartSkeleton = ({ height }: { height: number }) => <Skeleton className="w-full rounded-lg" style={{ height: height + 28 }} />;

export const ActivityChart = dynamic(() => import("@/components/charts/activity-chart").then((m) => m.ActivityChart), {
  ssr: false,
  loading: () => <ChartSkeleton height={260} />,
});

export const MonthlyChart = dynamic(() => import("@/components/charts/monthly-chart").then((m) => m.MonthlyChart), {
  ssr: false,
  loading: () => <ChartSkeleton height={280} />,
});
