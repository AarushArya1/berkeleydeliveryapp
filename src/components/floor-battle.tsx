"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { Check, ChevronRight, Copy, Flame, Lock, Pizza, Share2, X } from "lucide-react";
import { Button, Card, ErrorText } from "@/components/ui";
import { joinFloorBattle } from "@/app/actions";
import { BATTLE_POINTS, FLOOR_BATTLE, battleFloor } from "@/lib/config";

// ---------------------------------------------------------------------------
// The dark "arena" card every battle screen sits on.
// ---------------------------------------------------------------------------

export function ArenaCard({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={clsx("relative overflow-hidden rounded-[1.75rem] bg-ink text-white shadow-[0_20px_50px_rgb(22_32_13/0.35)]", className)}>
      <div aria-hidden className="animate-glow pointer-events-none absolute -right-16 -top-20 size-64 rounded-full bg-lime-400/35 blur-3xl" />
      <div aria-hidden className="animate-glow pointer-events-none absolute -bottom-24 -left-20 size-64 rounded-full bg-action/45 blur-3xl [animation-delay:-2s]" />
      <div className="relative">{children}</div>
    </div>
  );
}

export function LiveBadge({ label = "Live" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-[0.14em] text-white ring-1 ring-white/15">
      <span className="live-dot size-1.5 rounded-full bg-[#ff5a5a]" />
      {label}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Picking a floor: the building drawn as a tower, top floor first.
// ---------------------------------------------------------------------------

export function FloorPicker({
  members,
  inviteCode,
  onboarding = false,
  children,
}: {
  /** Extra content under the pitch, e.g. the countdown. */
  children?: React.ReactNode;
  /** How many people already rep each floor. */
  members: Record<string, number>;
  /** Sign-up only: the invite code field, prefilled from an invite link. */
  inviteCode?: string;
  onboarding?: boolean;
}) {
  const buildings = FLOOR_BATTLE.buildings;
  const [b, setB] = useState(0);
  const building = buildings[b];
  const [floor, setFloor] = useState<string | null>(null);
  const [code, setCode] = useState(inviteCode ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const picked = battleFloor(floor);

  const submit = (floorId: string | null) =>
    start(async () => {
      setError(null);
      const r = await joinFloorBattle({ floorId, refCode: code });
      if (!r.ok) setError(r.error);
      else if (floorId) celebrateJoin({ floorId, onboarding });
    });

  return (
    <ArenaCard>
      <div className="px-5 pb-5 pt-5">
        <LiveBadge label={FLOOR_BATTLE.name} />
        <h2 className="mt-3 text-[1.75rem] font-black leading-tight tracking-tight">Which floor are you on?</h2>
        <p className="mt-1 text-[15px] text-white/70">Your orders and deliveries earn points for your floor.</p>
        {children ? <div className="mt-4">{children}</div> : null}

        {buildings.length > 1 ? (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {buildings.map((x, i) => (
              <button
                key={x.id}
                type="button"
                onClick={() => {
                  setB(i);
                  setFloor(null);
                }}
                className={clsx("rounded-full px-3.5 py-1.5 text-sm font-bold transition-colors", i === b ? "bg-white text-ink" : "bg-white/10 text-white/80")}
              >
                {x.name}
              </button>
            ))}
          </div>
        ) : null}

        {/* The building */}
        <div className="mt-5 rounded-t-[1.6rem] border-2 border-b-0 border-white/15 bg-white/[0.03] p-2 pb-3">
          <p className="pb-2 pt-1 text-center text-[11px] font-extrabold uppercase tracking-[0.22em] text-white/50">{building.name}</p>
          <div className="space-y-1.5" role="radiogroup" aria-label={`${building.name} floors`}>
            {[...building.floors].reverse().map((f) => {
              const on = floor === f.id;
              const n = members[f.id] ?? 0;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setFloor(f.id)}
                  className={clsx(
                    "flex h-13 w-full items-center gap-3 rounded-2xl border px-2.5 text-left transition-all duration-200",
                    on
                      ? "scale-[1.02] border-lime-200 bg-lime-300 text-ink shadow-[0_0_32px_rgb(189_231_106/0.5)]"
                      : "border-white/10 bg-white/[0.06] text-white hover:border-white/25 hover:bg-white/10",
                  )}
                >
                  <span className={clsx("flex size-9 items-center justify-center rounded-xl text-lg font-black", on ? "bg-ink text-lime-300" : "bg-white/10")}>{f.short}</span>
                  <span className="flex-1 font-extrabold">{f.label}</span>
                  <span className={clsx("text-xs font-bold", on ? "text-ink/70" : "text-white/50")}>
                    {on ? (
                      <span className="flex items-center gap-1 text-ink">
                        <Check className="size-4" strokeWidth={3} /> Your floor
                      </span>
                    ) : n ? (
                      `${n} joined`
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {onboarding ? (
          <p className="mt-4 flex items-center gap-3 rounded-2xl bg-white/[0.07] px-4 py-3 text-lg font-black leading-snug ring-1 ring-white/10">
            <Pizza className="size-7 shrink-0 text-lime-300" /> The top floor wins a {FLOOR_BATTLE.prize}.
          </p>
        ) : null}

        {onboarding ? (
          <div className="mt-5">
            <label htmlFor="invite" className="mb-1.5 block text-sm font-bold text-white/80">
              Got an invite code? <span className="font-medium text-white/50">(optional)</span>
            </label>
            <input
              id="invite"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="e.g. K7Q4TX"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              maxLength={12}
              className="h-12 w-full rounded-2xl border border-white/15 bg-white/[0.06] px-4 font-bold tracking-[0.2em] text-white outline-none placeholder:font-medium placeholder:tracking-normal placeholder:text-white/35 focus:border-lime-300 focus:ring-4 focus:ring-lime-300/20"
            />
            <p className="mt-1.5 text-xs text-white/50">Your friend&apos;s floor gets points once you finish your first order or delivery.</p>
          </div>
        ) : null}

        {error ? <p role="alert" className="mt-4 rounded-xl bg-[#ff5a5a]/15 px-3.5 py-2.5 text-sm font-semibold text-[#ffb4b4]">{error}</p> : null}

        <button
          type="button"
          disabled={!floor || pending}
          onClick={() => submit(floor)}
          className={clsx(
            "mt-5 flex h-14 w-full items-center justify-center gap-2 rounded-full text-lg font-black transition-all",
            floor ? "bg-lime-300 text-ink shadow-[0_8px_30px_rgb(189_231_106/0.4)] hover:bg-lime-200 active:scale-[0.98]" : "bg-white/10 text-white/40",
          )}
        >
          {pending && floor ? (
            <span className="size-5 animate-spin rounded-full border-2 border-current border-r-transparent" />
          ) : floor ? (
            <Lock className="size-5" strokeWidth={2.6} />
          ) : null}
          {picked ? `Join ${picked.label}` : "Pick your floor"}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => submit(null)}
          className="mt-2 h-11 w-full rounded-full text-sm font-bold text-white/60 transition-colors hover:text-white"
        >
          {buildings.length === 1 ? `I don't live in ${building.name}` : "My building isn't in it"}
        </button>
        <p className="text-center text-[11px] text-white/40">You can&apos;t change floors later.</p>
      </div>
    </ArenaCard>
  );
}

// ---------------------------------------------------------------------------
// "You're in" celebration, shown over whatever page comes next.
// ---------------------------------------------------------------------------

let justJoined: { floorId: string; onboarding: boolean; then?: string } | null = null;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
function celebrateJoin(next: typeof justJoined) {
  justJoined = next;
  listeners.forEach((f) => f());
}

const CONFETTI_COLORS = ["#bde76a", "#6b3cf2", "#ffffff", "#84bd25", "#ffd34d", "#a98bff"];

export function JoinCelebration() {
  const router = useRouter();
  const joined = useSyncExternalStore(subscribe, () => justJoined, () => null);
  const floor = battleFloor(joined?.floorId);
  if (!joined || !floor) return null;
  const close = () => {
    if (joined.then) router.push(joined.then);
    celebrateJoin(null);
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="You joined the Floor Battle" className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-ink/95 px-6 backdrop-blur-sm">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {Array.from({ length: 36 }, (_, i) => (
          <span
            key={i}
            className="confetti-piece absolute -top-6 block rounded-[2px]"
            style={
              {
                left: `${(i * 37) % 100}%`,
                width: i % 3 ? 8 : 6,
                height: i % 3 ? 12 : 6,
                background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
                "--drift": `${((i * 53) % 120) - 60}px`,
                "--spin": `${360 + ((i * 97) % 540)}deg`,
                "--delay": `${(i % 12) * 0.06}s`,
                "--dur": `${1.8 + (i % 5) * 0.25}s`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
      <div aria-hidden className="animate-glow pointer-events-none absolute left-1/2 top-1/3 size-80 -translate-x-1/2 rounded-full bg-lime-400/30 blur-3xl" />

      <div className="relative w-full max-w-sm text-center text-white">
        <div className="animate-pop mx-auto flex size-32 items-center justify-center rounded-[2rem] bg-lime-300 text-6xl font-black text-ink shadow-[0_0_60px_rgb(189_231_106/0.6)]">
          {floor.short}
        </div>
        <p className="animate-rise mt-7 text-xs font-extrabold uppercase tracking-[0.25em] text-lime-300 [animation-delay:0.25s]">You&apos;re in</p>
        <h2 className="animate-rise mt-2 text-4xl font-black leading-tight tracking-tight [animation-delay:0.35s]">
          {floor.building.name}
          <br />
          {floor.label}
        </h2>
        <p className="animate-rise mx-auto mt-3 max-w-xs text-white/70 [animation-delay:0.45s]">
          {joined.onboarding
            ? `Your floor gets +${BATTLE_POINTS.registration} when you finish signing up.`
            : `+${BATTLE_POINTS.registration} for your floor. Your orders and deliveries count from now on.`}
        </p>
        <button
          type="button"
          onClick={close}
          className="animate-rise mt-8 flex h-14 w-full items-center justify-center gap-2 rounded-full bg-lime-300 text-lg font-black text-ink shadow-[0_8px_30px_rgb(189_231_106/0.4)] [animation-delay:0.55s] active:scale-[0.98]"
        >
          Continue
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Countdown, animated scores, live refresh, invites
// ---------------------------------------------------------------------------

function subscribeSeconds(cb: () => void) {
  const t = setInterval(cb, 1000);
  return () => clearInterval(t);
}

export function Countdown({ to, label }: { to: string; label: string }) {
  const now = useSyncExternalStore(subscribeSeconds, () => Math.floor(Date.now() / 1000), () => null);
  const left = now == null ? null : Math.max(0, Math.floor(Date.parse(to) / 1000) - now);
  const parts = [
    ["days", left == null ? null : Math.floor(left / 86400)],
    ["hrs", left == null ? null : Math.floor((left % 86400) / 3600)],
    ["min", left == null ? null : Math.floor((left % 3600) / 60)],
    ["sec", left == null ? null : left % 60],
  ] as const;
  return (
    <div>
      <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-white/50">{label}</p>
      <div className="mt-2 grid grid-cols-4 gap-2" suppressHydrationWarning>
        {parts.map(([unit, v]) => (
          <div key={unit} className="rounded-2xl bg-white/[0.07] py-2.5 text-center ring-1 ring-white/10">
            <p className="text-2xl font-black tabular-nums leading-none">{v == null ? "--" : String(v).padStart(2, "0")}</p>
            <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-white/50">{unit}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A number that counts up to its value, and flashes when it goes up. */
export function CountUp({ value, className }: { value: number; className?: string }) {
  const [shown, setShown] = useState(0);
  const [flash, setFlash] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = reduce ? 1 : Math.min(1, (t - t0) / 900);
      const v = Math.round(start + (value - start) * (1 - Math.pow(1 - k, 3)));
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(tick);
      else if (start > 0 && value > start) setFlash((f) => f + 1);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return (
    <span key={flash} className={clsx("tabular-nums", flash > 0 && "score-flash rounded-md", className)}>
      {shown.toLocaleString()}
    </span>
  );
}

/** Re-fetch the board every few seconds while it's on screen. */
export function LiveRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), seconds * 1000);
    const onFocus = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [router, seconds]);
  return null;
}

export function InviteCard({ code, link, floorName, used }: { code: string; link: string; floorName: string; used: number }) {
  const [copied, setCopied] = useState(false);
  const left = Math.max(0, FLOOR_BATTLE.maxScoringInvites - used);
  const text = `Join me on ${floorName} in the Dart ${FLOOR_BATTLE.name}. Use my invite code ${code} when you sign up:`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${text} ${link}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: `Dart ${FLOOR_BATTLE.name}`, text, url: link });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    copy();
  };

  return (
    <div className="rounded-card border border-line bg-white p-4 shadow-card">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-extrabold">Invite a friend</p>
          <p className="text-sm text-muted">
            {left
              ? `+${BATTLE_POINTS.referral} when they finish their first order or delivery. ${left} of ${FLOOR_BATTLE.maxScoringInvites} left.`
              : `You've used both invites. Orders and deliveries still score.`}
          </p>
        </div>
        <p className="shrink-0 rounded-xl bg-lime-50 px-3 py-2 text-center font-black tracking-[0.2em] text-lime-900">{code}</p>
      </div>
      {left ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={share} className="flex h-11 items-center justify-center gap-2 rounded-full bg-action font-bold text-white active:scale-[0.98]">
            <Share2 className="size-4" /> Share
          </button>
          <button type="button" onClick={copy} className="flex h-11 items-center justify-center gap-2 rounded-full border border-line font-bold active:scale-[0.98]">
            {copied ? <Check className="size-4" strokeWidth={3} /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy link"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** On the home list, for people who signed up before the battle and haven't answered yet. */
export function BattleTeaser() {
  const [pending, start] = useTransition();
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <ArenaCard className="mt-5">
      <Link href="/profile#floor-battle" className="flex items-center gap-3 py-4 pl-4 pr-12">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-lime-300 text-ink">
          <Flame className="size-6" strokeWidth={2.4} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-extrabold uppercase tracking-[0.18em] text-lime-300">{`${FLOOR_BATTLE.name} · ${FLOOR_BATTLE.buildings.map((b) => b.name).join(", ")}`}</span>
          <span className="block font-extrabold leading-snug">Join your floor. The top floor wins a {FLOOR_BATTLE.prize}.</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-white/60" />
      </Link>
      <button
        type="button"
        aria-label="Not for me"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setHidden(true);
            await joinFloorBattle({ floorId: null });
          })
        }
        className="absolute right-2 top-2 flex size-8 items-center justify-center rounded-full text-white/50 hover:bg-white/10 hover:text-white"
      >
        <X className="size-4" />
      </button>
    </ArenaCard>
  );
}

/**
 * Profile: "are you on a competing floor?" for people who aren't in the
 * Floor Battle yet. Joining unlocks the Leaderboard tab.
 */
export function FloorSetting() {
  const buildings = FLOOR_BATTLE.buildings;
  const [b, setB] = useState(0);
  const building = buildings[b];
  const [floor, setFloor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const picked = battleFloor(floor);

  return (
    <Card className="p-4">
      <p className="font-bold">Are you on a competing floor?</p>
      <p className="mt-0.5 text-sm text-muted">
        Floors in {buildings.map((x) => x.name).join(", ")} compete for a {FLOOR_BATTLE.prize}. Pick yours to unlock the Leaderboard.
      </p>
      {buildings.length > 1 ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {buildings.map((x, i) => (
            <button
              key={x.id}
              type="button"
              onClick={() => {
                setB(i);
                setFloor(null);
              }}
              className={clsx("rounded-full px-3 py-1 text-sm font-bold", i === b ? "bg-ink text-white" : "bg-lime-50 text-ink")}
            >
              {x.name}
            </button>
          ))}
        </div>
      ) : null}
      <p className="mb-2 mt-3 text-xs font-bold uppercase tracking-wider text-muted">{building.name}</p>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${building.floors.length}, minmax(0, 1fr))` }} role="radiogroup" aria-label={`${building.name} floors`}>
        {building.floors.map((f) => (
          <button
            key={f.id}
            type="button"
            role="radio"
            aria-checked={floor === f.id}
            aria-label={f.label}
            onClick={() => setFloor(f.id)}
            className={clsx(
              "flex h-11 items-center justify-center rounded-xl border text-lg font-black transition-colors",
              floor === f.id ? "border-action bg-action text-white" : "border-line bg-white text-ink hover:bg-lime-25",
            )}
          >
            {f.short}
          </button>
        ))}
      </div>
      <div className="mt-3 space-y-2">
        <ErrorText>{error}</ErrorText>
        <Button
          full
          disabled={!floor}
          loading={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await joinFloorBattle({ floorId: floor });
              if (!r.ok) setError(r.error);
              else if (floor) celebrateJoin({ floorId: floor, onboarding: false, then: "/battle" });
            })
          }
        >
          {picked ? `Join ${picked.label}` : "Pick your floor"}
        </Button>
        <p className="text-center text-xs text-muted">You can&apos;t change floors later.</p>
      </div>
    </Card>
  );
}
