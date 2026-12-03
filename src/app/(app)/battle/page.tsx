import { Suspense } from "react";
import clsx from "clsx";
import { Crown, Flame, Pizza, ShieldCheck, Trophy, UserPlus, Zap } from "lucide-react";
import { ArenaCard, CountUp, Countdown, FloorPicker, InviteCard, JoinCelebration, LiveBadge, LiveRefresh } from "@/components/floor-battle";
import { Card, PageSkeleton, SectionTitle } from "@/components/ui";
import { getMember } from "@/lib/auth";
import { battleStandings, floorMembers, invitedCount, myBattlePoints, type BuildingStanding } from "@/lib/battle";
import { BATTLE_POINTS, FLOOR_BATTLE, battleFloor, battlePhase, type BattlePointKind } from "@/lib/config";
import { appUrl } from "@/lib/notify";

export const metadata = { title: "Leaderboard · Dart" };

const KIND_LABEL: Record<BattlePointKind, string> = {
  registration: "New recruit",
  first_order: "First order",
  repeat_order: "Order",
  first_delivery: "First delivery",
  repeat_delivery: "Delivery",
  referral: "Friend brought in",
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
  const [{ buildings, activity, now }, mine, invited, members] = await Promise.all([
    battleStandings(),
    myBattlePoints(userId),
    invitedCount(userId),
    floorMembers(),
  ]);
  const phase = battlePhase();
  const myFloor = battleFloor(profile.battle_floor);
  // Your building first.
  const ordered = myFloor ? [...buildings].sort((a, b) => Number(b.id === myFloor.building.id) - Number(a.id === myFloor.building.id)) : buildings;
  const myBuilding = myFloor ? ordered[0] : null;
  const me = myBuilding?.floors.find((f) => f.id === myFloor?.id) ?? null;
  const status =
    phase === "upcoming" && FLOOR_BATTLE.startsAt ? (
      <Countdown to={FLOOR_BATTLE.startsAt} label="Kicks off in" />
    ) : phase === "live" && FLOOR_BATTLE.endsAt ? (
      <Countdown to={FLOOR_BATTLE.endsAt} label="Battle ends in" />
    ) : phase === "over" ? (
      <p className="rounded-2xl bg-white/[0.07] px-4 py-3 text-sm font-bold ring-1 ring-white/10">The battle is over. Final standings below.</p>
    ) : (
      <p className="rounded-2xl bg-white/[0.07] px-4 py-3 text-sm font-bold ring-1 ring-white/10">
        <Flame className="-mt-0.5 mr-1 inline size-4 text-lime-300" />
        Live now. Points hit the board the moment an order completes.
      </p>
    );

  return (
    <div className="px-4 pt-5">
      <LiveRefresh />
      <JoinCelebration />

      {myFloor || phase === "over" ? (
        <ArenaCard>
          <div className="px-5 pb-5 pt-5">
            <div className="flex items-center justify-between">
              {phase === "live" ? <LiveBadge /> : phase === "upcoming" ? <LiveBadge label="Coming soon" /> : <LiveBadge label="Final" />}
              <span className="flex items-center gap-1 text-xs font-bold text-lime-200">
                <Pizza className="size-4" /> Top floor wins a {FLOOR_BATTLE.prize}
              </span>
            </div>
            <h1 className="mt-4 flex items-center gap-2 text-[2.1rem] font-black leading-none tracking-tight">
              <Trophy className="size-8 text-lime-300" strokeWidth={2.4} /> {FLOOR_BATTLE.name}
            </h1>
            <p className="mt-2 text-white/65">
              {FLOOR_BATTLE.buildings.map((b) => b.name).join(" · ")}: floor vs. floor. Every order and delivery scores.
            </p>
            <div className="mt-5">{status}</div>
            {me && myBuilding ? <YourFloor me={me} building={myBuilding} myPoints={mine.total} over={phase === "over"} /> : null}
          </div>
        </ArenaCard>
      ) : (
        <>
          <h1 className="sr-only">{FLOOR_BATTLE.name} leaderboard</h1>
          <FloorPicker members={members}>{status}</FloorPicker>
        </>
      )}

      {/* Boards */}
      {ordered.map((b) => (
        <section key={b.id} className="mt-7">
          <SectionTitle action={<span className="text-xs font-bold text-muted">Updates live</span>}>{b.name}</SectionTitle>
          <Board building={b} myFloorId={myFloor?.id ?? null} />
        </section>
      ))}

      {myFloor && profile.ref_code && phase !== "over" ? (
        <div className="mt-6">
          <InviteCard code={profile.ref_code} link={`${appUrl()}/?ref=${profile.ref_code}`} floorName={myFloor.name} invited={invited} />
        </div>
      ) : null}

      <SectionTitle>Live feed</SectionTitle>
      <Card className="divide-y divide-line">
        {activity.length === 0 ? (
          <p className="p-4 text-sm text-muted">No points yet. The first order on the board takes the lead.</p>
        ) : (
          activity.map((a, i) => {
            const f = battleFloor(a.floor);
            return (
              <div key={i} className="flex items-center gap-3 px-4 py-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-lime-100 font-black text-lime-900">{f?.short ?? "?"}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{f?.name ?? a.floor}</p>
                  <p className="text-xs text-muted">
                    {KIND_LABEL[a.kind]} · <Ago iso={a.at} now={now} />
                  </p>
                </div>
                <span className="flex items-center gap-0.5 font-black text-action">
                  <Zap className="size-3.5 fill-action" />+{a.points}
                </span>
              </div>
            );
          })
        )}
      </Card>

      <SectionTitle>How to score</SectionTitle>
      <div className="grid grid-cols-2 gap-2.5">
        {(
          [
            ["first_delivery", "First delivery", "Run an order for someone"],
            ["first_order", "First order", "Get something delivered"],
            ["referral", "Bring a friend", "Their first order or delivery"],
            ["repeat_delivery", "Every delivery after", "Keep running"],
            ["repeat_order", "Every order after", "Keep ordering"],
            ["registration", "Join the battle", "Pick your floor"],
          ] as const
        ).map(([k, t, d]) => (
          <Card key={k} className="p-3.5">
            <p className="text-2xl font-black text-action">+{BATTLE_POINTS[k]}</p>
            <p className="mt-0.5 text-sm font-bold leading-tight">{t}</p>
            <p className="text-xs text-muted">{d}</p>
          </Card>
        ))}
      </div>

      {mine.rows.length ? (
        <>
          <SectionTitle>Your points</SectionTitle>
          <Card className="divide-y divide-line">
            {mine.rows.slice(0, 10).map((r) => (
              <div key={r.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <span className="font-semibold">
                  {KIND_LABEL[r.kind]} <span className="font-normal text-muted">· <Ago iso={r.created_at} now={now} /></span>
                </span>
                <span className="font-black text-action">+{r.points}</span>
              </div>
            ))}
          </Card>
        </>
      ) : null}

      <div className="mt-6 flex gap-3 rounded-2xl bg-lime-50 p-4 text-xs leading-relaxed text-lime-900">
        <ShieldCheck className="size-5 shrink-0" />
        <p>
          <b>Fair play.</b> Only completed orders count, and refunded or cancelled ones come off the board. The same two people score together on up to{" "}
          {FLOOR_BATTLE.maxScoringOrdersPerPair} orders. One account per person: the Dart team removes anyone gaming it. Floors with the same score share a
          place. Points are shown per floor, never per person.
        </p>
      </div>
    </div>
  );
}

function YourFloor({
  me,
  building,
  myPoints,
  over,
}: {
  me: BuildingStanding["floors"][number];
  building: BuildingStanding;
  myPoints: number;
  over: boolean;
}) {
  const leader = building.floors[0];
  const next = building.floors.filter((f) => f.score > me.score).at(-1); // the floor just above you
  const second = building.floors.find((f) => f.id !== me.id);
  const allZero = leader.score === 0;
  const tiedTop = me.rank === 1 && building.floors.filter((f) => f.rank === 1).length > 1;
  const line = allZero
    ? "Everyone's at 0. The first order puts your floor on top."
    : me.rank === 1
      ? tiedTop
        ? over
          ? "Tied for first."
          : "Tied for first. One order breaks it."
        : over
          ? `Champions. Won by ${me.score - (second?.score ?? 0)} points.`
          : `You're in first, ${me.score - (second?.score ?? 0)} ahead. Hold the line.`
      : over
        ? `Finished #${me.rank}.`
        : `${(next?.score ?? leader.score) - me.score} behind ${next ? battleFloor(next.id)?.label : leader.label}. ${deliveriesToPass((next?.score ?? leader.score) - me.score)}`;

  return (
    <div className="mt-4 rounded-3xl bg-white/[0.07] p-4 ring-1 ring-white/10">
      <div className="flex items-center gap-4">
        <div className="relative flex size-16 shrink-0 items-center justify-center rounded-2xl bg-lime-300 text-3xl font-black text-ink">
          {me.short}
          {me.rank === 1 && !allZero ? <Crown className="absolute -right-2 -top-3 size-6 rotate-12 fill-[#ffd34d] text-[#c99a00]" /> : null}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-white/50">Your floor</p>
          <p className="truncate text-xl font-black">{battleFloor(me.id)?.name}</p>
          <p className="text-sm text-white/60">
            {me.members} repping · you scored <b className="text-white">{myPoints}</b>
          </p>
        </div>
        <div className="text-right">
          <p className="text-4xl font-black leading-none text-lime-300">#{me.rank}</p>
          <p className="mt-1 text-xs font-bold text-white/50">
            <CountUp value={me.score} /> pts
          </p>
        </div>
      </div>
      <p className="mt-3 border-t border-white/10 pt-3 text-sm font-bold text-white/85">{line}</p>
    </div>
  );
}

function deliveriesToPass(gap: number) {
  const n = Math.ceil((gap + 1) / BATTLE_POINTS.repeat_delivery);
  return `${n} ${n === 1 ? "delivery" : "deliveries"} and you pass them.`;
}

function Board({ building, myFloorId }: { building: BuildingStanding; myFloorId: string | null }) {
  const top = Math.max(1, building.floors[0]?.score ?? 0);
  const anyPoints = building.floors.some((f) => f.score > 0);
  return (
    <Card className="overflow-hidden p-1.5">
      {building.floors.map((f, i) => {
        const mine = f.id === myFloorId;
        const lead = f.rank === 1 && anyPoints;
        return (
          <div
            key={f.id}
            className={clsx(
              "relative flex items-center gap-3 rounded-2xl px-3 py-3",
              mine && "bg-action-soft ring-2 ring-action",
              !mine && lead && "bg-lime-50",
            )}
          >
            <span
              className={clsx(
                "w-6 text-center text-sm font-black",
                !anyPoints ? "text-muted" : f.rank === 1 ? "text-[#c99a00]" : f.rank === 2 ? "text-[#8a94a0]" : f.rank === 3 ? "text-[#b4733a]" : "text-muted",
              )}
            >
              {anyPoints ? f.rank : "–"}
            </span>
            <span
              className={clsx(
                "relative flex size-11 shrink-0 items-center justify-center rounded-xl text-xl font-black",
                lead ? "bg-ink text-lime-300" : mine ? "bg-action text-white" : "bg-lime-100 text-lime-900",
              )}
            >
              {f.short}
              {lead ? <Crown className="absolute -right-2 -top-2.5 size-5 rotate-12 fill-[#ffd34d] text-[#c99a00]" /> : null}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate font-extrabold">{f.label}</p>
                {mine ? <span className="rounded-full bg-action px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">You</span> : null}
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-lime-100">
                <div
                  className={clsx("animate-grow-x h-full rounded-full", lead ? "bg-gradient-to-r from-lime-400 to-lime-500" : mine ? "bg-action" : "bg-lime-300")}
                  style={{ width: `${f.score ? Math.max(6, (f.score / top) * 100) : 0}%`, animationDelay: `${i * 70}ms` }}
                />
              </div>
              <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-muted">
                {f.members ? (
                  <>
                    <UserPlus className="size-3" /> {f.members} repping
                  </>
                ) : (
                  "No one yet"
                )}
              </p>
            </div>
            <p className="w-16 text-right text-xl font-black">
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
