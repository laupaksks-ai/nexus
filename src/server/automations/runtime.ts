import "server-only";
import { publicEnv } from "@/lib/env";
import { missingMessagingEnv, serverEnv } from "@/lib/env.server";
import { createServiceClient, type ServiceSupabase } from "@/lib/supabase/service";
import { parseEncryptionKey } from "@/server/crypto";
import type { WorkerConfig } from "./worker";

export type MessagingRuntime = { ok: true; service: ServiceSupabase; config: WorkerConfig } | { ok: false; missing: string[] };

/** Lo necesario para enviar mensajes (clave de servicio + clave de cifrado), o qué falta configurar. */
export function messagingRuntime(): MessagingRuntime {
  const env = serverEnv();
  const missing = missingMessagingEnv(env).filter((k) => k !== "CRON_SECRET");
  const service = createServiceClient();
  if (missing.length || !service) return { ok: false, missing };
  return {
    ok: true,
    service,
    config: {
      appUrl: publicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, ""),
      graphVersion: env.WHATSAPP_GRAPH_VERSION,
      encryptionKey: parseEncryptionKey(env.NEXUS_ENCRYPTION_KEY),
    },
  };
}
