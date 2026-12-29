import { createClient } from "@supabase/supabase-js";

export function adminSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase server environment variables are missing.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function isAdminPasswordValid(candidate: unknown) {
  const expected = process.env.ADMIN_PASSWORD;
  return typeof candidate === "string" && !!expected && candidate.length === expected.length && candidate === expected;
}
