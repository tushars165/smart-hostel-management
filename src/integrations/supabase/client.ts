import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** False until .env provides the project URL and anon key. */
export const isSupabaseConfigured = Boolean(url && anonKey);

// Only the public anon key is used in the browser. All authorization is
// enforced by Row Level Security and database functions.
export const supabase = createClient<Database>(url ?? "http://localhost:54321", anonKey ?? "missing-anon-key", {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
