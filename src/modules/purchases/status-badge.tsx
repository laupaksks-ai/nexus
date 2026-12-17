import { Badge } from "@/components/ui/badge";

const STATUS = {
  received: { label: "Recibida", variant: "success" },
  ordered: { label: "Pedido pendiente", variant: "warning" },
  cancelled: { label: "Cancelada", variant: "destructive" },
} as const;

export function PurchaseStatusBadge({ status, className }: { status: keyof typeof STATUS; className?: string }) {
  const s = STATUS[status];
  return (
    <Badge variant={s.variant} className={className}>
      {s.label}
    </Badge>
  );
}
