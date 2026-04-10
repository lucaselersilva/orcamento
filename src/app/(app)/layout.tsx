import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getCurrentProfile } from "@/lib/queries";

export default async function PrivateLayout({ children }: { children: React.ReactNode }) {
  const session = await getCurrentProfile();

  if (!session?.user) {
    redirect("/login");
  }

  return (
    <AppShell userName={session.profile?.full_name} userEmail={session.user.email}>
      {children}
    </AppShell>
  );
}
