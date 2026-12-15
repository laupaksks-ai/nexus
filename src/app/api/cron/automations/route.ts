import { timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env.server";
import { messagingRuntime } from "@/server/automations/runtime";
import { runAutomationWorker } from "@/server/automations/worker";

/**
 * Worker de automatizaciones. Lo llama un programador de tareas (Vercel Cron u
 * otro) cada pocos minutos con "Authorization: Bearer <CRON_SECRET>".
 * Ver docs/INTEGRACIONES.md.
 */
export const maxDuration = 120;

function authorized(header: string | null, secret: string): boolean {
  const given = Buffer.from(header ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
  const secret = serverEnv().CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET no está configurado." }, { status: 503 });
  if (!authorized(request.headers.get("authorization"), secret)) return Response.json({ error: "No autorizado" }, { status: 401 });

  const runtime = messagingRuntime();
  if (!runtime.ok) return Response.json({ error: "Faltan variables de entorno", missing: runtime.missing }, { status: 503 });

  try {
    const summary = await runAutomationWorker(runtime.service, runtime.config);
    return Response.json({ ok: true, ...summary });
  } catch (e) {
    console.error("[automations] worker", e);
    return Response.json({ error: "El worker falló; los trabajos tomados se reintentarán." }, { status: 500 });
  }
}
