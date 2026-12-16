// Importes en centavos → texto es-AR (igual que business/store.py::money).
const DOLLAR = new Set(["", "ARS", "USD", "CLP", "MXN", "COP", "UYU"]);

export function formatMoney(cents: number | null | undefined, currency = ""): string {
  if (cents === null || cents === undefined) return "—";
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(cents));
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const text = `${whole},${String(abs % 100).padStart(2, "0")}`;
  if (DOLLAR.has(currency)) return `${sign}$ ${text}${currency && currency !== "ARS" ? ` ${currency}` : ""}`;
  return `${sign}${text} ${currency}`;
}

export const REPAIR_LABEL: Record<string, string> = {
  received: "Recibida",
  in_progress: "En reparación",
  ready: "Lista para retirar",
  delivered: "Entregada",
  cancelled: "Cancelada",
};
