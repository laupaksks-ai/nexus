import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/lib/env.server";
import type { Database } from "@/types/database";

/**
 * Cliente con la clave de servicio (sin RLS). Uso permitido SOLO en el worker de
 * automatizaciones y en webhooks, donde no hay un usuario. Las funciones que
 * usa están concedidas únicamente a service_role. Devuelve null si falta la clave.
 */
export function createServiceClient() {
  const key = serverEnv().SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  return createSupabaseClient<Database>(publicEnv().NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type ServiceSupabase = NonNullable<ReturnType<typeof createServiceClient>>;
