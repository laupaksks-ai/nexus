import "server-only";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";

/** Datos ya formateados del comprobante (sin consultas acá). */
export interface ReceiptModel {
  business: { name: string; legalName: string | null; taxId: string | null; address: string | null; phone: string | null; email: string | null };
  orderNumber: string;
  statusLabel: string;
  receivedAt: string;
  estimatedDelivery: string | null;
  deliveredAt: string | null;
  customer: { name: string; phone: string | null; document: string | null };
  device: { label: string; color: string | null; imeiMasked: string; serial: string | null };
  reportedIssue: string;
  intakeCondition: string | null;
  accessories: string | null;
  diagnosis: string | null;
  workPerformed: string | null;
  parts: { description: string; quantity: string; amount: string }[];
  quoted: string | null;
  final: string | null;
  paid: string;
  balance: string | null;
  warranty: string | null;
  terms: string | null;
  acceptedAt: string | null;
  signaturePng: Uint8Array | null;
  generatedAt: string;
  isDemo: boolean;
}

const C = { ink: "#111111", muted: "#5f5f5f", line: "#dddddd", soft: "#f6f4f4", brand: "#b3141c", dark: "#120d0d" };

const s = StyleSheet.create({
  page: { paddingTop: 96, paddingBottom: 56, paddingHorizontal: 40, fontFamily: "Helvetica", fontSize: 9.5, color: C.ink, lineHeight: 1.4 },
  header: { position: "absolute", top: 0, left: 0, right: 0, height: 76, backgroundColor: C.dark, paddingHorizontal: 40, paddingTop: 18, flexDirection: "row", justifyContent: "space-between" },
  bizName: { color: "#ffffff", fontSize: 14, fontFamily: "Helvetica-Bold" },
  bizMeta: { color: "#c9bdbd", fontSize: 7.5, marginTop: 2 },
  orderBox: { alignItems: "flex-end" },
  orderNo: { color: "#ffffff", fontSize: 15, fontFamily: "Helvetica-Bold", letterSpacing: 1 },
  orderSub: { color: "#e2898c", fontSize: 7.5, letterSpacing: 1.2, marginTop: 2 },
  accent: { position: "absolute", top: 76, left: 0, right: 0, height: 3, backgroundColor: C.brand },
  grid: { flexDirection: "row", gap: 10, marginBottom: 10 },
  box: { flex: 1, borderWidth: 1, borderColor: C.line, borderRadius: 4, padding: 8 },
  label: { color: C.muted, fontSize: 7, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 1 },
  strong: { fontFamily: "Helvetica-Bold" },
  sectionTitle: { fontSize: 10.5, fontFamily: "Helvetica-Bold", color: C.brand, borderBottomWidth: 1, borderBottomColor: C.line, paddingBottom: 2, marginBottom: 5, marginTop: 6 },
  tr: { flexDirection: "row", borderBottomWidth: 0.6, borderBottomColor: C.line, paddingVertical: 3 },
  totals: { marginTop: 6, alignSelf: "flex-end", width: 220 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 1.5 },
  terms: { fontSize: 7.5, color: C.muted, backgroundColor: C.soft, padding: 8, borderRadius: 4, marginTop: 4 },
  signRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 26, alignItems: "flex-end" },
  signCell: { width: "42%", alignItems: "center" },
  signLine: { width: "100%", borderTopWidth: 1, borderTopColor: C.ink, paddingTop: 3, alignItems: "center", fontSize: 8 },
  signature: { height: 50, objectFit: "contain", marginBottom: 2 },
  footer: { position: "absolute", top: 808, left: 40, right: 40, fontSize: 7, color: C.muted, flexDirection: "row", justifyContent: "space-between" },
  demo: { position: "absolute", top: 330, left: 70, fontSize: 64, color: "#f0d0d0", transform: "rotate(-30deg)", opacity: 0.5 },
});

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <View style={{ marginBottom: 4 }}>
      <Text style={s.label}>{label}</Text>
      <Text>{value || "—"}</Text>
    </View>
  );
}

function Receipt({ m }: { m: ReceiptModel }) {
  const bizLine = [m.business.legalName, m.business.taxId ? `CUIT ${m.business.taxId}` : null].filter(Boolean).join(" · ");
  const contact = [m.business.address, m.business.phone, m.business.email].filter(Boolean).join(" · ");
  return (
    <Document title={`Orden ${m.orderNumber}`} author={m.business.name} creator="NEXUS REPAIR" producer="NEXUS REPAIR">
      <Page size="A4" style={s.page}>
        {m.isDemo ? <Text style={s.demo}>DEMOSTRACIÓN</Text> : null}
        <View style={s.header} fixed>
          <View>
            <Text style={s.bizName}>{m.business.name}</Text>
            {bizLine ? <Text style={s.bizMeta}>{bizLine}</Text> : null}
            {contact ? <Text style={s.bizMeta}>{contact}</Text> : null}
          </View>
          <View style={s.orderBox}>
            <Text style={s.orderNo}>{m.orderNumber}</Text>
            <Text style={s.orderSub}>{m.deliveredAt ? "COMPROBANTE DE ENTREGA" : "COMPROBANTE DE RECEPCIÓN"}</Text>
            <Text style={s.bizMeta}>Estado: {m.statusLabel}</Text>
          </View>
        </View>
        <View style={s.accent} fixed />

        <View style={s.grid}>
          <View style={s.box}>
            <Field label="Cliente" value={m.customer.name} />
            <Field label="Teléfono" value={m.customer.phone} />
            {m.customer.document ? <Field label="DNI / CUIT" value={m.customer.document} /> : null}
          </View>
          <View style={s.box}>
            <Field label="Equipo" value={[m.device.label, m.device.color].filter(Boolean).join(" · ")} />
            <Field label="IMEI" value={m.device.imeiMasked} />
            {m.device.serial ? <Field label="N.º de serie" value={m.device.serial} /> : null}
          </View>
          <View style={s.box}>
            <Field label="Recibido" value={m.receivedAt} />
            <Field label="Entrega estimada" value={m.estimatedDelivery} />
            {m.deliveredAt ? <Field label="Entregado" value={m.deliveredAt} /> : null}
          </View>
        </View>

        <Text style={s.sectionTitle}>Recepción</Text>
        <Field label="Falla informada" value={m.reportedIssue} />
        <View style={s.grid}>
          <View style={{ flex: 1 }}>
            <Field label="Estado al ingresar" value={m.intakeCondition} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Accesorios" value={m.accessories} />
          </View>
        </View>

        {m.diagnosis || m.workPerformed ? (
          <>
            <Text style={s.sectionTitle}>Servicio</Text>
            {m.diagnosis ? <Field label="Diagnóstico" value={m.diagnosis} /> : null}
            {m.workPerformed ? <Field label="Trabajo realizado" value={m.workPerformed} /> : null}
          </>
        ) : null}

        {m.parts.length ? (
          <>
            <Text style={s.sectionTitle}>Repuestos</Text>
            {m.parts.map((p, i) => (
              <View key={i} style={s.tr} wrap={false}>
                <Text style={{ flex: 1 }}>{p.description}</Text>
                <Text style={{ width: 50, textAlign: "right" }}>{p.quantity}</Text>
                <Text style={{ width: 90, textAlign: "right" }}>{p.amount}</Text>
              </View>
            ))}
          </>
        ) : null}

        <View style={s.totals} wrap={false}>
          {m.quoted ? (
            <View style={s.totalRow}>
              <Text>Presupuesto</Text>
              <Text>{m.quoted}</Text>
            </View>
          ) : null}
          {m.final ? (
            <View style={s.totalRow}>
              <Text style={s.strong}>Total</Text>
              <Text style={s.strong}>{m.final}</Text>
            </View>
          ) : null}
          <View style={s.totalRow}>
            <Text>Pagado</Text>
            <Text>{m.paid}</Text>
          </View>
          {m.balance ? (
            <View style={s.totalRow}>
              <Text style={[s.strong, { color: C.brand }]}>Saldo</Text>
              <Text style={[s.strong, { color: C.brand }]}>{m.balance}</Text>
            </View>
          ) : null}
        </View>

        {m.warranty ? (
          <>
            <Text style={s.sectionTitle}>Garantía</Text>
            <Text>{m.warranty}</Text>
          </>
        ) : null}

        {m.terms ? (
          <View wrap={false}>
            <Text style={s.sectionTitle}>Condiciones</Text>
            <Text style={s.terms}>{m.terms}</Text>
          </View>
        ) : null}

        <View style={s.signRow} wrap={false}>
          <View style={s.signCell}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- Image de react-pdf, no es <img> */}
            {m.signaturePng ? <Image style={s.signature} src={{ data: Buffer.from(m.signaturePng), format: "png" }} /> : null}
            <View style={s.signLine}>
              <Text>Firma del cliente{m.acceptedAt ? ` · aceptó el ${m.acceptedAt}` : ""}</Text>
            </View>
          </View>
          <View style={s.signCell}>
            <View style={s.signLine}>
              <Text>Por {m.business.name}</Text>
            </View>
          </View>
        </View>

        <View style={s.footer} fixed>
          <Text>Emitido el {m.generatedAt} · NEXUS REPAIR</Text>
          <Text render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export function renderReceipt(model: ReceiptModel): Promise<Buffer> {
  return renderToBuffer(<Receipt m={model} />);
}
