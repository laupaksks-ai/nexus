import { Badge } from "@/components/ui/badge";
import { SEGMENT_DESCRIPTIONS, SEGMENT_LABELS, type CustomerSegment } from "@/lib/analytics/customers";

const VARIANT: Record<CustomerSegment, "success" | "info" | "secondary" | "warning" | "destructive" | "outline"> = {
  frecuente: "success",
  nuevo: "info",
  ocasional: "secondary",
  en_riesgo: "warning",
  inactivo: "destructive",
  sin_compras: "outline",
};

export function SegmentBadge({ segment }: { segment: CustomerSegment }) {
  return (
    <Badge variant={VARIANT[segment]} title={SEGMENT_DESCRIPTIONS[segment]}>
      {SEGMENT_LABELS[segment]}
    </Badge>
  );
}
