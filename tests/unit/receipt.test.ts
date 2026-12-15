import { describe, expect, it } from "vitest";
import { renderReceipt, type ReceiptModel } from "@/modules/repairs/receipt-pdf";

// PNG 1×1 válido (firma mínima)
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));

const base: ReceiptModel = {
  business: { name: "Taller Prueba", legalName: "Prueba SRL", taxId: "30712345678", address: "Av. Colón 100, Córdoba", phone: "351 555-0000", email: null },
  orderNumber: "OT-000001",
  statusLabel: "Recibido",
  receivedAt: "15 dic 2026, 10:00",
  estimatedDelivery: "18 dic 2026",
  deliveredAt: null,
  customer: { name: "Juana Pérez", phone: "351 555-1234", document: null },
  device: { label: "Samsung A52", color: "Negro", imeiMasked: "•••• 0123", serial: null },
  reportedIssue: "No carga",
  intakeCondition: "Pantalla con rayas",
  accessories: "Funda",
  diagnosis: null,
  workPerformed: null,
  parts: [{ description: "Pin de carga", quantity: "1", amount: "$ 8.000" }],
  quoted: "$ 25.000",
  final: null,
  paid: "$ 5.000",
  balance: "$ 20.000",
  warranty: "30 días desde la entrega.",
  terms: "Pasados 90 días sin retirar el equipo se considera abandonado.",
  acceptedAt: null,
  signaturePng: null,
  generatedAt: "15 dic 2026, 10:01",
  isDemo: false,
};

describe("comprobante PDF", () => {
  it("genera un PDF válido sin firma", async () => {
    const pdf = await renderReceipt(base);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(1500);
  });

  it("genera un PDF con firma y marca de demostración", async () => {
    const pdf = await renderReceipt({ ...base, signaturePng: PNG, acceptedAt: "15 dic 2026, 10:02", isDemo: true, deliveredAt: "20 dic 2026" });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});
