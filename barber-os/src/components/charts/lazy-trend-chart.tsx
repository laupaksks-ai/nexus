"use client";

import dynamic from "next/dynamic";

/** Recharts se carga aparte para no demorar la primera pintura en celulares. */
export const LazyTrendChart = dynamic(() => import("@/components/charts/trend-chart"), {
  ssr: false,
  loading: () => <div className="shimmer size-full rounded-lg bg-muted/40" />,
});
