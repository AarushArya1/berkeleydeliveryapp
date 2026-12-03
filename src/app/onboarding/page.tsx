import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LogoMark } from "@/components/logo";
import { getViewer, isOnboarded } from "@/lib/auth";
import { formatZelle, hasPayAccount } from "@/lib/pay";
import { floorMembers, usableInviteCode } from "@/lib/battle";
import { OnboardingFlow } from "./flow";

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-lime-50">
          <LogoMark size={56} />
        </div>
      }
    >
      <Onboarding />
    </Suspense>
  );
}

async function Onboarding() {
  const { profile } = await getViewer();
  if (isOnboarded(profile)) redirect("/wishlist");
  // Before the Floor Battle migration runs there's no column: skip that step.
  const battleReady = "battle_answered_at" in profile;
  const askBattle = battleReady && !profile.battle_answered_at;
  return (
    <OnboardingFlow
      email={profile.email}
      battle={askBattle ? { members: await floorMembers(), inviteCode: profile.referred_by ? "" : await usableInviteCode(profile.id, (await cookies()).get("dart_ref")?.value) } : null}
      initial={{
        fullName: profile.full_name ?? "",
        dorm: profile.dorm ?? "",
        phone: profile.phone?.replace(/^\+1/, "") ?? "",
        venmo: profile.venmo_username ?? "",
        zelle: profile.zelle_contact ? formatZelle(profile.zelle_contact) : "",
      }}
      done={{
        profile: Boolean(profile.full_name && profile.dorm && profile.phone && hasPayAccount(profile) && profile.sms_consent_at),
        battle: !askBattle,
        homeScreen: Boolean(profile.home_screen_at),
        terms: Boolean(profile.tos_accepted_at),
      }}
    />
  );
}
