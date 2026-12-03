import { Suspense } from "react";
import { BottomNav, BottomNavFallback, TopBar, TopBarFallback } from "@/components/app-nav";
import { battleFloor } from "@/lib/config";
import { createClient } from "@/lib/supabase/server";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="min-h-dvh bg-gradient-to-b from-lime-50 via-white to-white">
      <Suspense fallback={<TopBarFallback />}>
        <TopBar />
      </Suspense>
      <main className="mx-auto max-w-md pb-32">{children}</main>
      <Suspense fallback={<BottomNavFallback />}>
        <Nav />
      </Suspense>
    </div>
  );
}

/** The Leaderboard tab is locked for anyone not on a Floor Battle floor. */
async function Nav() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub as string | undefined;
  const { data: p } = userId ? await supabase.from("profiles").select("battle_floor").eq("id", userId).maybeSingle() : { data: null };
  return <BottomNav leaderboardLocked={!battleFloor(p?.battle_floor)} />;
}
