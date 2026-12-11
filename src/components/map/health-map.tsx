"use client";

import dynamic from "next/dynamic";
import type { MapPoint } from "@/components/map/map-types";

const Inner = dynamic(() => import("@/components/map/health-map-inner"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse rounded-xl bg-muted" />,
});

export function HealthMap({ points }: { points: MapPoint[] }) {
  return <Inner points={points} />;
}
