import { createHmac, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { toWhatsAppNumber } from "@/lib/phone";
import type { ServiceSupabase } from "@/lib/supabase/service";
import {
  TEMPLATE_VARIABLES,
  buildTemplateValues,
  bodyUsesPortalLink,
  renderTemplate,
  templateParams,
  unknownVariables,
  type MessageContext,
} from "@/modules/automations/template";
import { runAutomationWorker } from "@/server/automations/worker";
import { decryptSecret, encryptSecret, parseEncryptionKey } from "@/server/crypto";
import {
  buildMessagePayload,
  classifyGraphError,
  parseStatusWebhook,
  sendWhatsAppMessage,
  verifyWebhookSignature,
} from "@/server/integrations/whatsapp";

const ctx: MessageContext = {
  tenant: { name: "Celus Córdoba", phone: "351 555-0000", address: "Av. Colón 1, Córdoba", timezone: "America/Argentina/Cordoba", currency: "ARS" },
  customer: { name: "Lucía Gómez" },
  order: {
    number: "OT-000042",
    status: "ready",
    device: "Samsung A52",
    quoted_price: "45000.00",
    final_price: "45000.00",
    amount_paid: "30000.00",
    estimated_delivery_at: "2026-12-20T21:00:00Z",
  },
  warranty_ends_at: "2027-03-20T15:00:00Z",
};

describe("plantillas", () => {
  it("variables espejo de la base", () => {
    expect(Object.keys(TEMPLATE_VARIABLES)).toEqual([
      "cliente", "negocio", "telefono_negocio", "direccion_negocio", "orden", "equipo", "estado",
      "presupuesto", "total", "saldo", "fecha_estimada", "garantia_hasta", "enlace",
    ]);
  });

  it("render con datos reales, formato es-AR y fechas en la zona del negocio", () => {
    const v = buildTemplateValues(ctx, "https://app.test/portal/abc");
    const text = renderTemplate("Hola {{cliente}}, tu {{ equipo }} está {{estado}}. Saldo {{saldo}}. Entrega {{fecha_estimada}}. {{enlace}}", v);
    expect(text).toBe(
      "Hola Lucía, tu Samsung A52 está Listo para retirar. Saldo $ 15.000. Entrega 20 de diciembre de 2026. https://app.test/portal/abc",
    );
    expect(v.garantia_hasta).toBe("20 de marzo de 2027");
  });

  it("variables desconocidas o sin valor", () => {
    expect(unknownVariables("Hola {{cliente}} {{nombre}} {{nombre}} {{}}")).toEqual(["nombre", ""]);
    expect(renderTemplate("Orden {{orden}}", buildTemplateValues({ ...ctx, order: null }))).toBe("Orden —");
    expect(bodyUsesPortalLink("Mirá {{ enlace }}")).toBe(true);
  });

  it("parámetros para plantillas de Meta: en orden, sin saltos de línea", () => {
    expect(templateParams("{{cliente}} {{orden}} {{cliente}}", { cliente: "Ana\nMaría", orden: "OT-1" })).toEqual(["Ana María", "OT-1", "Ana María"]);
  });
});

describe("cifrado de secretos", () => {
  const key = randomBytes(32);
  it("ida y vuelta, IV distinto cada vez", () => {
    const a = encryptSecret("EAAG-token", key);
    expect(a).toMatch(/^v1\./);
    expect(encryptSecret("EAAG-token", key)).not.toBe(a);
    expect(decryptSecret(a, key)).toBe("EAAG-token");
  });
  it("detecta manipulación o clave equivocada", () => {
    const a = encryptSecret("secreto", key);
    expect(() => decryptSecret(a, randomBytes(32))).toThrow();
    const parts = a.split(".");
    parts[3] = Buffer.from("otro").toString("base64url");
    expect(() => decryptSecret(parts.join("."), key)).toThrow();
  });
  it("valida la longitud de la clave", () => {
    expect(() => parseEncryptionKey(Buffer.alloc(16).toString("base64"))).toThrow(/32 bytes/);
    expect(parseEncryptionKey(key.toString("base64")).length).toBe(32);
  });
});

describe("WhatsApp Cloud API", () => {
  it("número internacional para Argentina", () => {
    expect(toWhatsAppNumber("0351 15 555-7777")).toBe("5493515557777");
    expect(toWhatsAppNumber("555")).toBeNull();
  });

  it("arma mensajes de texto y de plantilla", () => {
    expect(buildMessagePayload({ kind: "text", to: "549351", body: "Hola" })).toMatchObject({ type: "text", text: { body: "Hola" } });
    const t = buildMessagePayload({ kind: "template", to: "549351", name: "orden_lista", language: "es_AR", params: ["Ana"] });
    expect(t).toMatchObject({ type: "template", template: { name: "orden_lista", language: { code: "es_AR" }, components: [{ type: "body", parameters: [{ type: "text", text: "Ana" }] }] } });
  });

  it("clasifica errores: reintentables, definitivos y de credenciales", () => {
    expect(classifyGraphError(401, { error: { code: 190, message: "expired" } })).toMatchObject({ retryable: false, credentialsInvalid: true });
    expect(classifyGraphError(400, { error: { code: 131047 } })).toMatchObject({ retryable: false, credentialsInvalid: false });
    expect(classifyGraphError(429, null)).toMatchObject({ retryable: true });
    expect(classifyGraphError(503, null)).toMatchObject({ retryable: true });
    expect(classifyGraphError(400, { error: { code: 131026 } }).error).toMatch(/no tiene WhatsApp/);
  });

  it("envía con el token en la cabecera y devuelve el id del proveedor", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fake = async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return Response.json({ messages: [{ id: "wamid.OK" }] });
    };
    const r = await sendWhatsAppMessage({ phoneNumberId: "123", accessToken: "tok", graphVersion: "v23.0" }, { kind: "text", to: "549", body: "x" }, fake);
    expect(r).toEqual({ ok: true, messageId: "wamid.OK" });
    expect(calls[0].url).toBe("https://graph.facebook.com/v23.0/123/messages");
    expect(new Headers(calls[0].init?.headers).get("authorization")).toBe("Bearer tok");
  });

  it("error de red = reintentable", async () => {
    const r = await sendWhatsAppMessage({ phoneNumberId: "1", accessToken: "t", graphVersion: "v23.0" }, { kind: "text", to: "5", body: "x" }, async () => {
      throw new Error("ECONNRESET");
    });
    expect(r).toMatchObject({ ok: false, retryable: true });
  });

  it("firma de webhooks (X-Hub-Signature-256)", () => {
    const body = '{"entry":[]}';
    const sig = "sha256=" + createHmac("sha256", "app-secret").update(body).digest("hex");
    expect(verifyWebhookSignature(body, sig, "app-secret")).toBe(true);
    expect(verifyWebhookSignature(body + " ", sig, "app-secret")).toBe(false);
    expect(verifyWebhookSignature(body, sig, "otro")).toBe(false);
    expect(verifyWebhookSignature(body, null, "app-secret")).toBe(false);
    expect(verifyWebhookSignature(body, "sha256=zz", "app-secret")).toBe(false);
  });

  it("lee estados de entrega e ignora el resto", () => {
    const updates = parseStatusWebhook({
      entry: [
        {
          changes: [
            { value: { statuses: [{ id: "wamid.1", status: "delivered", timestamp: "1765800000" }, { id: "wamid.2", status: "failed", errors: [{ code: 131026, title: "Undeliverable" }] }] } },
            { value: { messages: [{ id: "in.1", text: { body: "hola" } }] } },
            { value: { statuses: [{ id: "wamid.3", status: "deleted" }] } },
          ],
        },
      ],
    });
    expect(updates).toEqual([
      { messageId: "wamid.1", status: "delivered", error: null, at: new Date(1765800000 * 1000).toISOString() },
      { messageId: "wamid.2", status: "failed", error: "131026 Undeliverable", at: null },
    ]);
    expect(parseStatusWebhook(null)).toEqual([]);
  });
});

describe("worker de automatizaciones", () => {
  const key = randomBytes(32);

  function fakeService(opts: { access?: string; to?: string | null; credStatus?: string; body?: string; waTemplate?: string | null }) {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const context = {
      job: { id: "j1", tenant_id: "t1", repair_order_id: "o1" },
      tenant: { ...ctx.tenant, access: opts.access ?? "full" },
      customer: ctx.customer,
      to: opts.to === undefined ? "5493515557777" : opts.to,
      order: ctx.order,
      warranty_ends_at: null,
      template: { body: opts.body ?? "Hola {{cliente}}: {{enlace}}", wa_template_name: opts.waTemplate ?? null, wa_language: "es_AR", active: true },
    };
    const handlers: Record<string, (args: Record<string, unknown>) => unknown> = {
      enqueue_scheduled_automations: () => 2,
      claim_automation_jobs: () => [{ id: "j1", tenant_id: "t1" }],
      automation_job_context: () => context,
      whatsapp_credentials: () => [{ phone_number_id: "999", access_token_ciphertext: encryptSecret("TOKEN", key), status: opts.credStatus ?? "connected" }],
      issue_portal_token: () => "tok123",
      set_whatsapp_status: () => null,
      complete_automation_job: (a) => ({ sent: "sent", retry: "pending", failed: "failed", skipped: "skipped" })[a.p_outcome as string],
    };
    const service = {
      rpc: async (fn: string, args: Record<string, unknown> = {}) => {
        calls.push({ fn, args });
        return { data: handlers[fn](args), error: null };
      },
    } as unknown as ServiceSupabase;
    return { service, calls };
  }

  const config = (fetchImpl: (u: string, i?: RequestInit) => Promise<Response>) => ({ appUrl: "https://app.test", graphVersion: "v23.0", encryptionKey: key, fetchImpl });

  it("envía con el enlace del portal y registra el id del proveedor", async () => {
    const sent: string[] = [];
    const { service, calls } = fakeService({});
    const summary = await runAutomationWorker(service, config(async (_u, init) => {
      sent.push(String(init?.body));
      return Response.json({ messages: [{ id: "wamid.A" }] });
    }));
    expect(summary).toEqual({ scheduled: 2, claimed: 1, sent: 1, retried: 0, failed: 0, skipped: 0 });
    expect(JSON.parse(sent[0]).text.body).toBe("Hola Lucía: https://app.test/portal/tok123");
    const done = calls.find((c) => c.fn === "complete_automation_job")!.args;
    expect(done).toMatchObject({ p_outcome: "sent", p_provider_message_id: "wamid.A", p_to: "5493515557777" });
  });

  it("plantilla de Meta: parámetros en orden; sin enlace no crea token", async () => {
    const sent: string[] = [];
    const { service, calls } = fakeService({ body: "{{cliente}} {{orden}}", waTemplate: "orden_lista" });
    await runAutomationWorker(service, config(async (_u, init) => {
      sent.push(String(init?.body));
      return Response.json({ messages: [{ id: "wamid.B" }] });
    }));
    expect(JSON.parse(sent[0]).template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual(["Lucía", "OT-000042"]);
    expect(calls.some((c) => c.fn === "issue_portal_token")).toBe(false);
  });

  it("error temporal → reintento; token vencido → falla y marca la cuenta con error", async () => {
    let r = fakeService({});
    expect((await runAutomationWorker(r.service, config(async () => new Response("x", { status: 503 })))).retried).toBe(1);
    r = fakeService({});
    const s = await runAutomationWorker(r.service, config(async () => Response.json({ error: { code: 190, message: "expired" } }, { status: 401 })));
    expect(s.failed).toBe(1);
    expect(r.calls.find((c) => c.fn === "set_whatsapp_status")?.args).toMatchObject({ p_status: "error" });
  });

  it("no envía si el negocio no tiene acceso, el cliente no es contactable o WhatsApp no está conectado", async () => {
    const never = async (): Promise<Response> => {
      throw new Error("no debería llamar a WhatsApp");
    };
    for (const opts of [{ access: "read_only" }, { to: null }, { credStatus: "pending" }]) {
      const { service } = fakeService(opts);
      expect((await runAutomationWorker(service, config(never))).skipped).toBe(1);
    }
  });
});
