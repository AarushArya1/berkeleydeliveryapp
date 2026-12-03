import { Suspense } from "react";
import clsx from "clsx";
import { Crown, Lock, Pizza } from "lucide-react";
import { ArenaCard, CountUp, Countdown, InviteCard, LiveBadge, LiveRefresh } from "@/components/floor-battle";
import { ButtonLink, Card, PageSkeleton, SectionTitle } from "@/components/ui";
import { getMember } from "@/lib/auth";
import { battleStandings, myBattlePoints, scoredInvites, type BuildingStanding } from "@/lib/battle";
import { BATTLE_POINTS, BATTLE_REMOVED, FLOOR_BATTLE, battleFloor, battlePhase, type BattlePointKind } from "@/lib/config";
import { shortDate } from "@/lib/format";
import { appUrl } from "@/lib/notify";

export const metadata = { title: "Leaderboard · Dart" };

const KIND_LABEL: Record<BattlePointKind, string> = {
  registration: "Someone joined",
  first_order: "First order",
  repeat_order: "Order",
  first_delivery: "First delivery",
  repeat_delivery: "Delivery",
  referral: "Invited a friend",
};

export default function BattlePage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Battle />
    </Suspense>
  );
}

async function Battle() {
  const { userId, profile } = await getMember();
  const myFloor = battleFloor(profile.battle_floor);
  // Only people on a competing floor see the board.
  if (!myFloor) return <Locked removed={profile.battle_floor === BATTLE_REMOVED} />;

  const [{ buildings, activity, now }, mine, invitesUsed] = await Promise.all([battleStandings(), myBattlePoints(userId), scoredInvites(userId)]);
  const phase = battlePhase();
  // Your building first.
  const ordered = [...buildings].sort((a, b) => Number(b.id === myFloor.building.id) - Number(a.id === myFloor.building.id));
  const me = ordered[0].floors.find((f) => f.id === myFloor.id) ?? null;

  const status =
    phase === "upcoming" && FLOOR_BATTLE.startsAt ? (
      <Countdown to={FLOOR_BATTLE.startsAt} label="Starts in" />
    ) : phase === "live" && FLOOR_BATTLE.endsAt ? (
      <Countdown to={FLOOR_BATTLE.endsAt} label="Ends in" />
    ) : null;

  return (
    <div className="px-4 pt-5">
      <LiveRefresh />

      <ArenaCard>
        <div className="p-5">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-black tracking-tight">{FLOOR_BATTLE.name}</h1>
            <LiveBadge label={phase === "live" ? "Live" : phase === "upcoming" ? "Soon" : "Final"} />
          </div>
          {status ? <div className="mt-4">{status}</div> : null}
          {me ? <YourFloor me={me} building={ordered[0]} myPoints={mine.total} over={phase === "over"} /> : null}
        </div>
      </ArenaCard>

      {ordered.map((b) => (
        <section key={b.id} className="mt-7">
          <SectionTitle>{b.name}</SectionTitle>
          <Board building={b} myFloorId={myFloor.id} />
        </section>
      ))}

      <div className="mt-4 flex items-center gap-4 rounded-card bg-lime-100 p-5">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white text-lime-700">
          <Pizza className="size-8" />
        </span>
        <div>
          <p className="text-xl font-black leading-tight text-lime-900">
            {phase === "over" ? `The top floor won a ${FLOOR_BATTLE.prize}` : `The top floor wins a ${FLOOR_BATTLE.prize}`}
          </p>
          <p className="mt-0.5 text-sm text-lime-900/70">
            {FLOOR_BATTLE.buildings.length > 1 ? "One winner per building. " : ""}
            {FLOOR_BATTLE.endsAt ? `Final scores ${shortDate(FLOOR_BATTLE.endsAt)}.` : "End date coming soon."}
          </p>
        </div>
      </div>

      {profile.ref_code && phase !== "over" ? (
        <div className="mt-4">
          <InviteCard code={profile.ref_code} link={`${appUrl()}/?ref=${profile.ref_code}`} floorName={myFloor.name} used={invitesUsed} />
        </div>
      ) : null}

      <SectionTitle>How to earn points</SectionTitle>
      <Card className="divide-y divide-line text-sm">
        {(
          [
            ["Deliver an order", `+${BATTLE_POINTS.first_delivery} first, +${BATTLE_POINTS.repeat_delivery} after`],
            ["Get an order delivered", `+${BATTLE_POINTS.first_order} first, +${BATTLE_POINTS.repeat_order} after`],
            ["Invite a friend who orders or delivers", `+${BATTLE_POINTS.referral}, up to ${FLOOR_BATTLE.maxScoringInvites}`],
            ["Join your floor", `+${BATTLE_POINTS.registration}`],
          ] as const
        ).map(([what, pts]) => (
          <div key={what} className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="font-semibold">{what}</span>
            <span className="shrink-0 font-bold text-action">{pts}</span>
          </div>
        ))}
      </Card>
      <p className="mt-2 px-1 text-xs leading-relaxed text-muted">
        Only completed orders count, and refunded ones come off. The same two people score together on up to {FLOOR_BATTLE.maxScoringOrdersPerPair} orders.
      </p>

      {activity.length ? (
        <>
          <SectionTitle>Recent</SectionTitle>
          <Card className="divide-y divide-line">
            {activity.slice(0, 5).map((a, i) => (
              <div key={i} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span>
                  <b>{battleFloor(a.floor)?.label ?? a.floor}</b> · {KIND_LABEL[a.kind]} <span className="text-muted">· <Ago iso={a.at} now={now} /></span>
                </span>
                <span className="font-bold text-action">+{a.points}</span>
              </div>
            ))}
          </Card>
        </>
      ) : null}
    </div>
  );
}

/** For anyone not on a competing floor. */
function Locked({ removed }: { removed: boolean }) {
  return (
    <div className="px-4 pt-5">
      <h1 className="sr-only">Leaderboard</h1>
      <Card className="flex flex-col items-center px-6 py-10 text-center">
        <span className="flex size-16 items-center justify-center rounded-2xl bg-ink text-lime-300">
          <Lock className="size-7" strokeWidth={2.4} />
        </span>
        <p className="mt-4 text-xl font-black">Leaderboard is locked</p>
        {removed ? (
          <p className="mt-1.5 max-w-xs text-sm text-muted">The Dart team took you out of the {FLOOR_BATTLE.name}. Contact them if that&apos;s a mistake.</p>
        ) : (
          <>
            <p className="mt-1.5 max-w-xs text-sm text-muted">
              It&apos;s for students on a competing floor in {FLOOR_BATTLE.buildings.map((b) => b.name).join(", ")}. If that&apos;s you, set your floor in your profile.
            </p>
            <ButtonLink href="/profile#floor-battle" className="mt-5">
              Set my floor
            </ButtonLink>
          </>
        )}
      </Card>
      <p className="mt-4 flex items-center justify-center gap-2 text-sm font-semibold text-muted">
        <Pizza className="size-4" /> {`The top floor wins a ${FLOOR_BATTLE.prize}.`}
      </p>
    </div>
  );
}

function YourFloor({ me, building, myPoints, over }: { me: BuildingStanding["floors"][number]; building: BuildingStanding; myPoints: number; over: boolean }) {
  const leader = building.floors[0];
  const above = building.floors.filter((f) => f.score > me.score).at(-1); // the floor just ahead of you
  const second = building.floors.find((f) => f.id !== me.id);
  const tiedTop = me.rank === 1 && building.floors.filter((f) => f.rank === 1).length > 1;
  const line =
    leader.score === 0
      ? "No points yet."
      : me.rank === 1
        ? tiedTop
          ? "Tied for first."
          : over
            ? "Your floor won."
            : `In first, ${me.score - (second?.score ?? 0)} ahead.`
        : over
          ? `Finished #${me.rank}.`
          : `${(above?.score ?? leader.score) - me.score} behind ${battleFloor(above?.id ?? leader.id)?.label}.`;

  return (
    <div className="mt-4 flex items-center gap-4 rounded-2xl bg-white/[0.07] p-4 ring-1 ring-white/10">
      <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-lime-300 text-2xl font-black text-ink">{me.short}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-black">{battleFloor(me.id)?.name}</p>
        <p className="text-sm text-white/70">{line}</p>
        <p className="text-xs text-white/50">You&apos;ve earned {myPoints}</p>
      </div>
      <div className="text-right">
        <p className="text-3xl font-black leading-none text-lime-300">{leader.score === 0 ? "–" : `#${me.rank}`}</p>
        <p className="mt-1 text-xs font-bold text-white/60">
          <CountUp value={me.score} /> pts
        </p>
      </div>
    </div>
  );
}

function Board({ building, myFloorId }: { building: BuildingStanding; myFloorId: string | null }) {
  const top = Math.max(1, building.floors[0]?.score ?? 0);
  const anyPoints = building.floors.some((f) => f.score > 0);
  return (
    <Card className="p-1.5">
      {building.floors.map((f, i) => {
        const mine = f.id === myFloorId;
        const lead = f.rank === 1 && anyPoints;
        return (
          <div key={f.id} className={clsx("flex items-center gap-3 rounded-2xl px-3 py-2.5", mine && "bg-action-soft ring-2 ring-action")}>
            <span className={clsx("w-5 text-center text-sm font-black", lead ? "text-[#c99a00]" : "text-muted")}>{anyPoints ? f.rank : "–"}</span>
            <span
              className={clsx(
                "relative flex size-10 shrink-0 items-center justify-center rounded-xl text-lg font-black",
                lead ? "bg-ink text-lime-300" : mine ? "bg-action text-white" : "bg-lime-100 text-lime-900",
              )}
            >
              {f.short}
              {lead ? <Crown className="absolute -right-2 -top-2.5 size-5 rotate-12 fill-[#ffd34d] text-[#c99a00]" /> : null}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-extrabold">
                {f.label}
                {mine ? <span className="ml-1.5 text-xs font-bold text-action">You</span> : null}
                <span className="ml-1.5 text-xs font-medium text-muted">{f.members ? `${f.members} joined` : ""}</span>
              </p>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-lime-100">
                <div
                  className={clsx("animate-grow-x h-full rounded-full", lead ? "bg-lime-500" : mine ? "bg-action" : "bg-lime-300")}
                  style={{ width: `${f.score ? Math.max(6, (f.score / top) * 100) : 0}%`, animationDelay: `${i * 60}ms` }}
                />
              </div>
            </div>
            <p className="w-14 text-right text-lg font-black">
              <CountUp value={f.score} />
            </p>
          </div>
        );
      })}
    </Card>
  );
}

function Ago({ iso, now }: { iso: string; now: number }) {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  const text = s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
  return <span suppressHydrationWarning>{text}</span>;
}
