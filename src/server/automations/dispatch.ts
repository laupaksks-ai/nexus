import "server-only";
import { after } from "next/server";
import { messagingRuntime } from "./runtime";
import { runAutomationWorker } from "./worker";

/**
 * Después de responder, intenta enviar ya los mensajes de una orden que estén
 * listos (p. ej. el aviso de "listo para retirar"). Es un atajo: si falla o el
 * servidor no tiene las claves, el worker programado los envía igual.
 */
export function dispatchOrderMessages(orderId: string) {
  after(async () => {
    const runtime = messagingRuntime();
    if (!runtime.ok) return;
    try {
      const { data } = await runtime.service
        .from("automation_jobs")
        .select("id")
        .eq("repair_order_id", orderId)
        .eq("status", "pending")
        .lte("run_at", new Date().toISOString())
        .limit(10);
      const ids = (data ?? []).map((j) => j.id);
      if (ids.length) await runAutomationWorker(runtime.service, runtime.config, { jobIds: ids });
    } catch (e) {
      console.error("[automations] envío inmediato", e);
    }
  });
}
