import { AppHeader } from "@/components/shell/AppHeader";
import { requireSession } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { applicantOnScreeningHold } from "@/lib/screening-hold";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession("/portal");
  const onHold = await applicantOnScreeningHold(await createClient(), session.userId);
  return (
    <div className="min-h-screen bg-mist">
      <AppHeader session={session} area="portal" screeningHold={onHold} />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">{children}</main>
    </div>
  );
}
