import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { onScreeningHold, type Status } from "@/lib/workflow";

/** Whether the signed-in applicant is on screening hold (see onScreeningHold). Enforced again in the database. */
export async function applicantOnScreeningHold(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const { data } = await supabase.from("applications").select("status").eq("user_id", userId);
  return onScreeningHold((data ?? []).map((a) => a.status as Status));
}
