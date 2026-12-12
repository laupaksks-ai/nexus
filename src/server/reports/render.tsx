import "server-only";
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { Block, ReportMeta, ReportModel, Tone } from "@/server/reports/model";

const C = {
  ink: "#0f172a",
  muted: "#64748b",
  line: "#d9e0ea",
  soft: "#f3f6fa",
  brand: "#0b6b55",
  navy: "#0d1b2e",
  danger: "#b42318",
  warning: "#9a5b00",
  success: "#0b6b55",
};
const TONE: Record<Tone, { fg: string; bg: string; border: string }> = {
  default: { fg: C.ink, bg: C.soft, border: C.line },
  muted: { fg: C.muted, bg: C.soft, border: C.line },
  danger: { fg: C.danger, bg: "#fdf0ef", border: "#f2c4bf" },
  warning: { fg: C.warning, bg: "#fdf6e9", border: "#f0d9a8" },
  success: { fg: C.success, bg: "#ecf7f3", border: "#b9e1d3" },
};

const s = StyleSheet.create({
  page: { paddingTop: 92, paddingBottom: 64, paddingHorizontal: 40, fontFamily: "Helvetica", fontSize: 9.5, color: C.ink, lineHeight: 1.4 },
  header: { position: "absolute", top: 0, left: 0, right: 0, height: 72, backgroundColor: C.navy, paddingHorizontal: 40, paddingTop: 18, flexDirection: "row", justifyContent: "space-between" },
  brand: { color: "#ffffff", fontSize: 13, fontFamily: "Helvetica-Bold", letterSpacing: 2 },
  brandSub: { color: "#8fd9c2", fontSize: 7.5, letterSpacing: 1.5, marginTop: 2 },
  headerRight: { alignItems: "flex-end" },
  headerOrg: { color: "#ffffff", fontSize: 9.5, fontFamily: "Helvetica-Bold" },
  headerMeta: { color: "#b8c4d6", fontSize: 7.5, marginTop: 2 },
  accent: { position: "absolute", top: 72, left: 0, right: 0, height: 3, backgroundColor: "#10b981" },
  title: { fontSize: 17, fontFamily: "Helvetica-Bold", lineHeight: 1.25, marginBottom: 4 },
  subtitle: { fontSize: 10, color: C.muted, marginBottom: 10 },
  meta: { flexDirection: "row", flexWrap: "wrap", borderWidth: 1, borderColor: C.line, borderRadius: 4, padding: 8, marginBottom: 14, backgroundColor: C.soft },
  metaItem: { width: "50%", marginBottom: 2 },
  label: { color: C.muted, fontSize: 7.5, textTransform: "uppercase", letterSpacing: 0.6 },
  section: { marginBottom: 12 },
  sectionTitle: { fontSize: 11, fontFamily: "Helvetica-Bold", color: C.brand, borderBottomWidth: 1, borderBottomColor: C.line, paddingBottom: 3, marginBottom: 6 },
  kvRow: { flexDirection: "row", flexWrap: "wrap" },
  kvCell: { marginBottom: 5, paddingRight: 8 },
  value: { fontSize: 9.5 },
  li: { flexDirection: "row", marginBottom: 2 },
  bullet: { width: 10, color: C.brand },
  table: { borderWidth: 1, borderColor: C.line, borderRadius: 3 },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: C.line },
  th: { backgroundColor: C.soft, fontFamily: "Helvetica-Bold", fontSize: 8, padding: 4 },
  td: { fontSize: 8.5, padding: 4 },
  chip: { borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1.5, marginRight: 4, marginBottom: 4, fontSize: 8 },
  notice: { borderWidth: 1, borderRadius: 4, padding: 8, marginBottom: 6 },
  obsBox: { borderWidth: 1, borderColor: C.line, borderRadius: 4, height: 90, padding: 6 },
  obsLine: { borderBottomWidth: 0.6, borderBottomColor: "#e3e8ef", height: 18 },
  signRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 34 },
  signCell: { width: "30%", borderTopWidth: 1, borderTopColor: C.ink, paddingTop: 3, alignItems: "center" },
  footerLine: { position: "absolute", bottom: 38, left: 40, right: 40, borderTopWidth: 1, borderTopColor: C.line },
  footerText: { position: "absolute", top: 808, left: 40, width: 420, fontSize: 7, color: C.muted },
  // Texto dinámico: anclar con "top" (react-pdf omite textos con render anclados con "bottom" dentro del margen). A4 = 842 pt.
  footerPage: { position: "absolute", top: 808, left: 475, width: 80, textAlign: "right", fontSize: 7, color: C.muted },
  demo: { position: "absolute", top: 330, left: 60, fontSize: 60, color: "#f1d4d4", transform: "rotate(-30deg)", opacity: 0.5 },
});

function BlockView({ b }: { b: Block }) {
  switch (b.type) {
    case "kv": {
      const w = `${100 / (b.columns ?? 3)}%`;
      return (
        <View style={s.kvRow}>
          {b.items.map(([k, v], i) => (
            <View key={i} style={[s.kvCell, { width: w }]} wrap={false}>
              <Text style={s.label}>{k}</Text>
              <Text style={s.value}>{v || "—"}</Text>
            </View>
          ))}
        </View>
      );
    }
    case "text":
      return <Text style={{ color: TONE[b.tone ?? "default"].fg, marginBottom: 4 }}>{b.text}</Text>;
    case "list":
      return (
        <View>
          {b.items.map((t, i) => (
            <View key={i} style={s.li} wrap={false}>
              <Text style={s.bullet}>•</Text>
              <Text style={{ flex: 1 }}>{t}</Text>
            </View>
          ))}
        </View>
      );
    case "chips":
      return (
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {b.items.map((t, i) => (
            <Text key={i} style={s.chip}>
              {t}
            </Text>
          ))}
        </View>
      );
    case "notice": {
      const t = TONE[b.tone];
      return (
        <View style={[s.notice, { backgroundColor: t.bg, borderColor: t.border }]} wrap={false}>
          <Text style={{ fontFamily: "Helvetica-Bold", color: t.fg, marginBottom: 2 }}>{b.title}</Text>
          <Text>{b.text}</Text>
        </View>
      );
    }
    case "table": {
      if (!b.rows.length) return <Text style={{ color: C.muted }}>{b.empty ?? "Sin registros."}</Text>;
      const widths = b.widths ?? b.head.map(() => 1);
      const total = widths.reduce((a, x) => a + x, 0);
      const pct = (i: number) => `${(widths[i] / total) * 100}%`;
      return (
        <View style={s.table}>
          <View style={s.tr} fixed>
            {b.head.map((h, i) => (
              <Text key={i} style={[s.th, { width: pct(i) }]}>
                {h}
              </Text>
            ))}
          </View>
          {b.rows.map((r, ri) => (
            <View key={ri} style={[s.tr, ri === b.rows.length - 1 ? { borderBottomWidth: 0 } : {}]} wrap={false}>
              {r.map((c, i) => (
                <Text key={i} style={[s.td, { width: pct(i) }]}>
                  {c || "—"}
                </Text>
              ))}
            </View>
          ))}
        </View>
      );
    }
  }
}

function ReportDocument({ model, meta }: { model: ReportModel; meta: ReportMeta }) {
  return (
    <Document title={`${model.title} — VETGUARD`} author={meta.orgName} creator="VETGUARD" producer="VETGUARD">
      <Page size="A4" style={s.page}>
        <View style={s.header} fixed>
          <View>
            <Text style={s.brand}>VETGUARD</Text>
            <Text style={s.brandSub}>ANIMAL HEALTH INTELLIGENCE</Text>
          </View>
          <View style={s.headerRight}>
            <Text style={s.headerOrg}>{meta.orgName}</Text>
            <Text style={s.headerMeta}>{[meta.orgRegion, `Informe ${meta.code}`].filter(Boolean).join(" · ")}</Text>
          </View>
        </View>
        <View style={s.accent} fixed />
        <Text style={s.footerPage} fixed render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`} />
        {meta.isDemo ? (
          <Text style={s.demo} fixed>
            DATOS FICTICIOS
          </Text>
        ) : null}

        <Text style={s.title}>{model.title}</Text>
        {model.subtitle ? <Text style={s.subtitle}>{model.subtitle}</Text> : null}
        <View style={s.meta}>
          <View style={s.metaItem}>
            <Text style={s.label}>Fecha de emisión</Text>
            <Text>{meta.generatedAt}</Text>
          </View>
          <View style={s.metaItem}>
            <Text style={s.label}>Código de verificación</Text>
            <Text>{meta.code}</Text>
          </View>
          <View style={s.metaItem}>
            <Text style={s.label}>Responsable de la emisión</Text>
            <Text>{meta.generatedBy}</Text>
          </View>
          <View style={s.metaItem}>
            <Text style={s.label}>Matrícula / credencial</Text>
            <Text>{meta.professionalId ?? "—"}</Text>
          </View>
        </View>

        {model.sections.map((sec, i) => (
          <View key={i} style={s.section}>
            <Text style={s.sectionTitle} minPresenceAhead={40}>
              {sec.title}
            </Text>
            {sec.blocks.map((b, j) => (
              <BlockView key={j} b={b} />
            ))}
          </View>
        ))}

        {model.signature !== false ? (
          <View wrap={false} style={{ marginTop: 6 }}>
            <Text style={s.sectionTitle}>Observaciones</Text>
            <View style={s.obsBox}>
              {Array.from({ length: 4 }, (_, i) => (
                <View key={i} style={s.obsLine} />
              ))}
            </View>
            <View style={s.signRow}>
              {["Firma", "Aclaración", "Matrícula / DNI"].map((l) => (
                <View key={l} style={s.signCell}>
                  <Text style={s.label}>{l}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {model.disclaimer ? <Text style={{ marginTop: 14, fontSize: 7.5, color: C.muted }}>{model.disclaimer}</Text> : null}

        <View style={s.footerLine} fixed />
        <Text style={s.footerText} fixed>
          VETGUARD · {meta.orgName} · Emitido el {meta.generatedAt} · Código {meta.code} (registrado en la auditoría)
        </Text>
      </Page>
    </Document>
  );
}

export async function renderReport(model: ReportModel, meta: ReportMeta): Promise<Buffer> {
  return renderToBuffer(<ReportDocument model={model} meta={meta} />);
}
