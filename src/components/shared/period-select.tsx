"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Loader2 } from "lucide-react";
import { NativeSelect } from "@/components/ui/native-select";
import { PERIOD_LABELS, type PeriodPreset } from "@/lib/analytics/dates";

export function PeriodSelect({ value }: { value: PeriodPreset }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-2">
      {pending ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : null}
      <NativeSelect
        aria-label="Período"
        value={value}
        className="w-48"
        onChange={(e) => {
          const next = new URLSearchParams(params);
          next.set("period", e.target.value);
          start(() => router.push(`${pathname}?${next.toString()}`));
        }}
      >
        {Object.entries(PERIOD_LABELS).map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
