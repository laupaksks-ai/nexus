"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

/*
 * Los gráficos (recharts) pesan bastante: se cargan aparte, después de que la
 * pantalla ya se ve, para que el dashboard abra rápido en el celular.
 */
const ChartSkeleton = ({ height }: { height: number }) => <Skeleton className="w-full rounded-lg" style={{ height: height + 28 }} />;

export const SalesChart = dynamic(() => import("@/components/charts/sales-chart").then((m) => m.SalesChart), {
  ssr: false,
  loading: () => <ChartSkeleton height={260} />,
});

export const HourlyChart = dynamic(() => import("@/components/charts/sales-chart").then((m) => m.HourlyChart), {
  ssr: false,
  loading: () => <ChartSkeleton height={200} />,
});

export const WeekdayChart = dynamic(() => import("@/components/charts/sales-chart").then((m) => m.WeekdayChart), {
  ssr: false,
  loading: () => <ChartSkeleton height={200} />,
});
