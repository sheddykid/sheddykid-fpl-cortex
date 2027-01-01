import { createClient } from "@supabase/supabase-js";

export class SupabaseConfigurationError extends Error {
  constructor() {
    super("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable.");
    this.name = "SupabaseConfigurationError";
  }
}

function createDbClient() {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new SupabaseConfigurationError();
  }

  return createClient(url, serviceKey, {
    db: { schema: "fpl_cortex" },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  });
}

let client: ReturnType<typeof createDbClient> | undefined;

export function getDb() {
  if (!client) client = createDbClient();
  return client;
}

export async function checked<T = any>(query: any): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}
