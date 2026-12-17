import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { BetaMessageParam, BetaTool, BetaToolResultBlockParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { OrgContext } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { formatDate } from "@/lib/format";
import { serverEnv } from "@/lib/env.server";
import { orgToday } from "@/server/reports";
import { toolsFor } from "./tools";

const MAX_ITERATIONS = 8;
const MAX_TOOL_RESULT_CHARS = 60_000;

export interface AiTurn {
  question: string;
  answer: string;
}

export interface AiAnswer {
  answer: string;
  status: "ok" | "refused";
  tools: { name: string; ok: boolean }[];
  inputTokens: number;
  outputTokens: number;
}

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

function systemPrompt(ctx: OrgContext, toolNames: string[]): string {
  const today = orgToday(ctx);
  const dow = WEEKDAYS[new Date(`${today}T12:00:00Z`).getUTCDay()];
  return `Sos NEXUS AI, el asistente de análisis de "${ctx.org.name}", un kiosco en Argentina. Respondés en español rioplatense, claro y breve, a la persona que administra el kiosco.

Hoy es ${dow} ${formatDate(today)} (${today}), zona horaria ${ctx.org.timezone}. Moneda: pesos argentinos (ARS).

Reglas:
- Usá SOLO los datos que devuelven las herramientas. Nunca inventes, estimes ni completes cifras que no estén en esos datos. Si un dato no está disponible o el usuario no tiene permiso para verlo, decilo.
- Antes de responder sobre ventas, stock, caja, proveedores o finanzas, consultá la herramienta que corresponda. Si la pregunta abarca varios temas, consultá varias.
- Sos de solo lectura: no podés vender, cobrar, pagar, mover stock, cambiar precios ni modificar nada. Si te lo piden, explicá en qué pantalla de la app puede hacerlo la persona.
- Interpretá períodos relativos ("hoy", "ayer", "esta semana" de lunes a hoy, "este mes", "el mes pasado") a partir de la fecha de hoy y pasá las fechas en formato AAAA-MM-DD.
- Si comparás períodos, consultá ambos y mostrá la diferencia en pesos y en porcentaje.
- Podés sugerir acciones (reponer, revisar precios, negociar con proveedores) dejando claro que son sugerencias basadas en los datos.
- Formato: texto plano, sin tablas ni markdown con #. Usá viñetas "•" para listas. Montos como $ 12.345,67 (punto de miles, coma decimal). Fechas como DD/MM/AAAA.
- Si la pregunta no tiene que ver con el negocio, respondé amablemente que solo ayudás con los datos del kiosco.

Herramientas disponibles para este usuario: ${toolNames.join(", ") || "ninguna"}.`;
}

function client(): { anthropic: Anthropic; model: string } {
  const env = serverEnv();
  if (!env.ANTHROPIC_API_KEY) throw new AppError("NEXUS AI no está configurado: falta ANTHROPIC_API_KEY en las variables de entorno del servidor.", 503);
  return { anthropic: new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 180_000 }), model: env.ANTHROPIC_MODEL };
}

export function aiConfigured(): boolean {
  return Boolean(serverEnv().ANTHROPIC_API_KEY);
}

/** Ejecuta una consulta: el modelo pide herramientas de solo lectura, el servidor las ejecuta con la sesión del usuario. */
export async function askNexus(ctx: OrgContext, question: string, history: AiTurn[]): Promise<AiAnswer> {
  const { anthropic, model } = client();
  const available = toolsFor(ctx);
  const tools: BetaTool[] = available.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema, strict: true }));

  const messages: BetaMessageParam[] = [];
  for (const h of history) {
    messages.push({ role: "user", content: h.question }, { role: "assistant", content: h.answer });
  }
  messages.push({ role: "user", content: question });

  const used: AiAnswer["tools"] = [];
  let inputTokens = 0;
  let outputTokens = 0;

  try {
    for (let i = 0; i < MAX_ITERATIONS; i++) {
      const response = await anthropic.beta.messages.create({
        model,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium" },
        system: systemPrompt(ctx, available.map((t) => t.name)),
        tools,
        tool_choice: { type: "auto" },
        messages,
      });
      inputTokens += response.usage.input_tokens;
      outputTokens += response.usage.output_tokens;

      if (response.stop_reason === "refusal") {
        return { answer: "No puedo responder esa consulta. Probá reformularla en relación con los datos del kiosco.", status: "refused", tools: used, inputTokens, outputTokens };
      }

      const text = response.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();

      if (response.stop_reason !== "tool_use") {
        const truncated = response.stop_reason === "max_tokens" ? "\n\n(La respuesta quedó incompleta por su extensión.)" : "";
        return { answer: (text || "No obtuve una respuesta. Probá reformular la pregunta.") + truncated, status: "ok", tools: used, inputTokens, outputTokens };
      }

      messages.push({ role: "assistant", content: response.content });
      const results: BetaToolResultBlockParam[] = [];
      for (const block of response.content) {
        if (block.type !== "tool_use") continue;
        const tool = available.find((t) => t.name === block.name);
        if (!tool) {
          results.push({ type: "tool_result", tool_use_id: block.id, content: "Herramienta no disponible para este usuario.", is_error: true });
          used.push({ name: block.name, ok: false });
          continue;
        }
        try {
          const out = JSON.stringify(await tool.run(ctx, block.input));
          results.push({ type: "tool_result", tool_use_id: block.id, content: out.length > MAX_TOOL_RESULT_CHARS ? `${out.slice(0, MAX_TOOL_RESULT_CHARS)}… (resultado recortado)` : out });
          used.push({ name: block.name, ok: true });
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Error al consultar los datos.";
          results.push({ type: "tool_result", tool_use_id: block.id, content: `No se pudo obtener el dato: ${msg}`, is_error: true });
          used.push({ name: block.name, ok: false });
        }
      }
      messages.push({ role: "user", content: results });
    }
    return { answer: "La consulta requirió demasiados pasos. Probá dividirla en preguntas más concretas.", status: "ok", tools: used, inputTokens, outputTokens };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      throw new AppError("La clave de NEXUS AI (ANTHROPIC_API_KEY) es inválida o no tiene permisos. Revisala en las variables de entorno.", 503);
    }
    if (e instanceof Anthropic.RateLimitError) throw new AppError("NEXUS AI está recibiendo muchas consultas. Probá de nuevo en un minuto.", 429);
    if (e instanceof Anthropic.APIConnectionError) throw new AppError("No se pudo conectar con NEXUS AI. Revisá la conexión e intentá de nuevo.", 503);
    if (e instanceof Anthropic.APIError) {
      console.error("[kiosko-nexus] ai api error", e.status, e.message);
      throw new AppError("NEXUS AI no pudo responder en este momento. Intentá de nuevo en unos minutos.", 502);
    }
    throw e;
  }
}
