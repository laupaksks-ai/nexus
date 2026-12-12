import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { analysisSchema, buildGeminiBody, geminiSchema, parseGeminiResponse, tagScanSchema } from "@/server/intelligence";

const tag = { candidates: [{ value: "AR 123", kind: "tag", confidence: "high" }], notes: "" };

describe("Gemini", () => {
  it("arma el pedido con instrucciones, imagen, texto y esquema JSON", () => {
    const body = buildGeminiBody({ system: "S", images: [{ media_type: "image/png", data: "AAA" }], text: "T", schema: tagScanSchema, maxTokens: 4000 });
    expect(body.systemInstruction.parts[0].text).toBe("S");
    expect(body.contents[0].parts[0]).toEqual({ inlineData: { mimeType: "image/png", data: "AAA" } });
    expect(body.contents[0].parts[1]).toEqual({ text: "T" });
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseJsonSchema).toBeDefined();
    expect(buildGeminiBody({ system: "S", images: [], text: "T", schema: tagScanSchema, maxTokens: 4000 }, false).generationConfig).not.toHaveProperty("responseJsonSchema");
  });

  it("el esquema no lleva $schema y conserva los campos", () => {
    const s = geminiSchema(analysisSchema);
    expect(s).not.toHaveProperty("$schema");
    expect(Object.keys(s.properties as object)).toContain("urgency");
  });

  it("valida la respuesta y omite los pensamientos", () => {
    const out = parseGeminiResponse(
      { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "pensando", thought: true }, { text: "```json\n" + JSON.stringify(tag) + "\n```" }] } }] },
      tagScanSchema,
      "x",
    );
    expect(out.candidates[0].value).toBe("AR 123");
  });

  it("rechazos, cortes y formato inválido dan errores claros", () => {
    expect(() => parseGeminiResponse({ promptFeedback: { blockReason: "SAFETY" } }, tagScanSchema, "rechazo")).toThrow("rechazo");
    expect(() => parseGeminiResponse({ candidates: [{ finishReason: "SAFETY" }] }, tagScanSchema, "rechazo")).toThrow("rechazo");
    expect(() => parseGeminiResponse({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "{" }] } }] }, tagScanSchema, "x")).toThrow(/incompleta/);
    expect(() => parseGeminiResponse({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"candidates":"no"}' }] } }] }, tagScanSchema, "x")).toThrow(/formato/);
  });
});

describe("Gemini: llamada real con fetch simulado", () => {
  it("usa Gemini sin clave de Claude y reintenta sin esquema si el modelo no lo acepta", async () => {
    const saved = { ...process.env };
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    delete process.env.ANTHROPIC_PROFILE;
    process.env.XDG_CONFIG_HOME = "/nonexistent-vetguard";
    process.env.GEMINI_API_KEY = "test-key";
    const calls: { url: string; body: Record<string, { responseJsonSchema?: unknown }>; key: string }[] = [];
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(init.body as string), key: (init.headers as Record<string, string>)["x-goog-api-key"] });
      if (calls.length === 1) return new Response(JSON.stringify({ error: { message: "Invalid JSON schema" } }), { status: 400 });
      return new Response(JSON.stringify({ modelVersion: "gemini-x", candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(tag) }] } }] }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { aiProvider, scanTagImage } = await import("@/server/intelligence");
      expect(aiProvider()).toBe("gemini");
      const out = await scanTagImage({ media_type: "image/jpeg", data: "AAA" });
      expect(out.candidates[0].value).toBe("AR 123");
      expect(calls).toHaveLength(2);
      expect(calls[0].url).toContain(":generateContent");
      expect(calls[0].key).toBe("test-key");
      expect(calls[0].body.generationConfig.responseJsonSchema).toBeDefined();
      expect(calls[1].body.generationConfig.responseJsonSchema).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
      process.env = saved;
    }
  });

  it("si el modelo está saturado prueba otro modelo, y el error final muestra el detalle de Google", async () => {
    const saved = { ...process.env };
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    delete process.env.ANTHROPIC_PROFILE;
    process.env.XDG_CONFIG_HOME = "/nonexistent-vetguard";
    process.env.GEMINI_API_KEY = "test-key";
    const urls: string[] = [];
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      if (fail && url.includes("flash-latest")) return new Response(JSON.stringify({ error: { message: "The model is overloaded." } }), { status: 503 });
      if (fail) return new Response(JSON.stringify({ modelVersion: "gemini-2.5-flash", candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(tag) }] } }] }), { status: 200 });
      return new Response(JSON.stringify({ error: { message: "Bad thing AIzaSyFAKEFAKEFAKEFAKE123" } }), { status: 500 });
    }));
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
    try {
      const { scanTagImage } = await import("@/server/intelligence");
      const out = await scanTagImage({ media_type: "image/jpeg", data: "AAA" });
      expect(out.candidates[0].value).toBe("AR 123");
      expect(urls.some((u) => u.includes("gemini-2.5-flash:"))).toBe(true);
      fail = false;
      const err = await scanTagImage({ media_type: "image/jpeg", data: "AAA" }).catch((e: Error) => e);
      expect((err as Error).message).toMatch(/Gemini 500: Bad thing \*\*\*/);
      expect((err as Error).message).not.toContain("AIza");
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      process.env = saved;
    }
  }, 30_000);
});
