import "server-only";
import { admin } from "./supabase/admin";
import { BATTLE_POINTS, BATTLE_REMOVED, FLOOR_BATTLE, battleFloor, battlePhase, type BattlePointKind } from "./config";
import type { ActionResult, BattlePoint, DartRequest, Profile } from "./types";

// Floor Battle scoring. Server-only and idempotent:
// - every award has a unique key ("order:<request id>", ...), so retries,
//   double taps and re-runs can never score the same event twice;
// - points only come from a finished sign-up or a completed order, never from
//   anything the client sends;
// - awards that turn out to be bad (refunds, cheating) are voided, not deleted,
//   so the team can always see what happened.
// Scoring problems are logged and never fail the order that triggered them.

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

export function normalizeRefCode(code: string) {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
}

const ORDER_KINDS: BattlePointKind[] = ["first_order", "repeat_order"];
const DELIVERY_KINDS: BattlePointKind[] = ["first_delivery", "repeat_delivery"];

type Award = {
  key: string;
  user_id: string;
  floor: string;
  kind: BattlePointKind;
  request_id?: string | null;
  referred_user_id?: string | null;
};

/** Insert an award unless one with the same key exists. Returns true if it's new. */
async function award(a: Award) {
  const { data, error } = await admin()
    .from("battle_points")
    .upsert({ ...a, points: BATTLE_POINTS[a.kind] }, { onConflict: "key", ignoreDuplicates: true })
    .select("id");
  if (error) throw new Error(error.message);
  return Boolean(data?.length);
}

/** Has this person already earned (non-voided) points of these kinds? */
async function hasEarned(userId: string, kinds: BattlePointKind[]) {
  const { data } = await admin().from("battle_points").select("id").eq("user_id", userId).in("kind", kinds).is("voided_at", null).limit(1);
  return Boolean(data?.length);
}

/** A floor id that can still score (not empty, not "removed", still in the config). */
function scoringFloor(id: string | null | undefined) {
  return battleFloor(id) ? id! : null;
}

/**
 * Two awards racing (two orders completing at the same moment) could both
 * count as someone's "first", or push their invites past the cap. Run after
 * every award: keeps the earliest ones and fixes the rest, so the result is the
 * same whichever request finished last.
 */
async function reconcile(userId: string) {
  const db = admin();
  const { data } = await db
    .from("battle_points")
    .select("id, kind")
    .eq("user_id", userId)
    .in("kind", ["first_order", "first_delivery", "referral"])
    .is("voided_at", null)
    .order("created_at")
    .order("id");
  const rows = data ?? [];
  for (const [first, repeat] of [
    ["first_order", "repeat_order"],
    ["first_delivery", "repeat_delivery"],
  ] as const) {
    for (const extra of rows.filter((r) => r.kind === first).slice(1)) {
      await db.from("battle_points").update({ kind: repeat, points: BATTLE_POINTS[repeat] }).eq("id", extra.id);
    }
  }
  const extraInvites = rows.filter((r) => r.kind === "referral").slice(FLOOR_BATTLE.maxScoringInvites);
  if (extraInvites.length) {
    await db
      .from("battle_points")
      .update({ voided_at: new Date().toISOString(), void_reason: `Over the ${FLOOR_BATTLE.maxScoringInvites}-invite limit` })
      .in("id", extraInvites.map((r) => r.id));
  }
}

/** How many of this person's invites have scored (counts toward the cap). */
export async function scoredInvites(userId: string) {
  const { count } = await admin().from("battle_points").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("kind", "referral").is("voided_at", null);
  return count ?? 0;
}

// ---------------------------------------------------------------------------
// Joining
// ---------------------------------------------------------------------------

/**
 * Answer "are you in the Floor Battle?": a floor id to join, or null for "no".
 * An invite code is only accepted while the person is still signing up (a
 * referral is for bringing in someone new).
 */
export async function joinBattle(userId: string, floorId: string | null, refCode = ""): Promise<ActionResult> {
  const db = admin();
  const { data: p } = await db.from("profiles").select("*").eq("id", userId).single<Profile>();
  if (!p) return fail("Account not found");
  if (p.status === "banned") return fail("Your account is banned");
  const now = new Date().toISOString();

  const code = normalizeRefCode(refCode);
  if (code && !p.tos_accepted_at && !p.referred_by) {
    const { data: inviter } = await db.from("profiles").select("id").eq("ref_code", code).maybeSingle();
    if (!inviter) return fail("That invite code doesn't match anyone. Check it, or leave it blank.");
    if (inviter.id === userId) return fail("That's your own invite code");
    await db.from("profiles").update({ referred_by: inviter.id }).eq("id", userId).is("referred_by", null);
  }

  if (floorId == null) {
    if (!p.battle_answered_at) await db.from("profiles").update({ battle_answered_at: now }).eq("id", userId);
    return { ok: true };
  }

  const floor = battleFloor(floorId);
  if (!floor) return fail("Pick your floor");
  if (p.battle_floor === BATTLE_REMOVED) return fail(`The Dart team took you out of the ${FLOOR_BATTLE.name}. Contact them if that's a mistake.`);
  if (p.battle_floor) {
    return p.battle_floor === floorId ? { ok: true } : fail(`You're already on ${battleFloor(p.battle_floor)?.name ?? "a floor"}. Floors are locked for the whole battle.`);
  }
  if (battlePhase() === "over") return fail(`The ${FLOOR_BATTLE.name} is over`);

  const { data: joined, error } = await db
    .from("profiles")
    .update({ battle_floor: floorId, battle_joined_at: now, battle_answered_at: p.battle_answered_at ?? now })
    .eq("id", userId)
    .is("battle_floor", null)
    .select("id");
  if (error) return fail("Couldn't join. Try again.");
  if (!joined?.length) return fail("You've already picked a floor. Refresh to see it.");
  await awardRegistration(userId).catch((e) => console.error("battle registration award failed", e));
  return { ok: true };
}

/** +10 for a verified (finished) sign-up, once, when the person is in the battle. */
export async function awardRegistration(userId: string) {
  const { data: p } = await admin().from("profiles").select("battle_floor, tos_accepted_at, status").eq("id", userId).maybeSingle();
  const floor = scoringFloor(p?.battle_floor);
  if (!p || !floor || !p.tos_accepted_at || p.status === "banned" || battlePhase() === "over") return false;
  return award({ key: `join:${userId}`, user_id: userId, floor, kind: "registration" });
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

/**
 * A completed order scores for both sides: the requester's floor gets order
 * points, the runner's floor delivery points (first ones are worth more). The
 * first completed order or delivery of someone who was invited also scores for
 * their inviter's floor.
 */
export async function awardForCompletedOrder(req: DartRequest) {
  if (battlePhase() !== "live" || req.status !== "completed") return;
  const runnerId = req.runner_id;
  if (!runnerId || runnerId === req.requester_id) return;
  const db = admin();

  // Friends trading the same order back and forth only score a few times together.
  const { data: pairOrders } = await db.from("requests").select("id").eq("requester_id", req.requester_id).eq("runner_id", runnerId).neq("id", req.id);
  const pairIds = (pairOrders ?? []).map((r) => r.id);
  if (pairIds.length) {
    const { data: scored } = await db.from("battle_points").select("request_id").in("request_id", pairIds).in("kind", [...ORDER_KINDS, ...DELIVERY_KINDS]).is("voided_at", null);
    if (new Set((scored ?? []).map((s) => s.request_id)).size >= FLOOR_BATTLE.maxScoringOrdersPerPair) return;
  }

  const { data: people } = await db.from("profiles").select("id, battle_floor, status, referred_by").in("id", [req.requester_id, runnerId]);
  const byId = new Map((people ?? []).map((p) => [p.id, p]));
  const requester = byId.get(req.requester_id);
  const runner = byId.get(runnerId);

  const requesterFloor = requester?.status !== "banned" ? scoringFloor(requester?.battle_floor) : null;
  if (requester && requesterFloor) {
    const first = !(await hasEarned(requester.id, ORDER_KINDS));
    await award({ key: `order:${req.id}`, user_id: requester.id, floor: requesterFloor, kind: first ? "first_order" : "repeat_order", request_id: req.id });
    await reconcile(requester.id);
  }
  const runnerFloor = runner?.status !== "banned" ? scoringFloor(runner?.battle_floor) : null;
  if (runner && runnerFloor) {
    const first = !(await hasEarned(runner.id, DELIVERY_KINDS));
    await award({ key: `delivery:${req.id}`, user_id: runner.id, floor: runnerFloor, kind: first ? "first_delivery" : "repeat_delivery", request_id: req.id });
    await reconcile(runner.id);
  }

  // Invites: once per invited person, up to the cap per inviter, and not for an
  // order with the inviter themselves.
  for (const [person, other] of [
    [requester, runnerId],
    [runner, req.requester_id],
  ] as const) {
    const inviterId = person?.referred_by;
    if (!person || !inviterId || inviterId === other) continue;
    const { data: inviter } = await db.from("profiles").select("battle_floor, status").eq("id", inviterId).maybeSingle();
    const inviterFloor = inviter && inviter.status !== "banned" ? scoringFloor(inviter.battle_floor) : null;
    if (!inviterFloor || (await scoredInvites(inviterId)) >= FLOOR_BATTLE.maxScoringInvites) continue;
    await award({ key: `referral:${person.id}`, user_id: inviterId, floor: inviterFloor, kind: "referral", request_id: req.id, referred_user_id: person.id });
    await reconcile(inviterId);
  }
}

/** Take back every award an order earned (it was refunded or cancelled). */
export async function voidForRequest(requestId: string, reason: string) {
  await admin().from("battle_points").update({ voided_at: new Date().toISOString(), void_reason: reason }).eq("request_id", requestId).is("voided_at", null);
}

// ---------------------------------------------------------------------------
// Leaderboard
// ---------------------------------------------------------------------------

/** Points earned after the battle ended don't count (none are awarded then anyway). */
function counts(p: { created_at: string }) {
  return !FLOOR_BATTLE.endsAt || Date.parse(p.created_at) < Date.parse(FLOOR_BATTLE.endsAt);
}

export type FloorStanding = { id: string; label: string; short: string; score: number; members: number; rank: number };
export type BuildingStanding = { id: string; name: string; floors: FloorStanding[] };
export type BattleActivity = { floor: string; kind: BattlePointKind; points: number; at: string };

/** Every building's floors, best first. All floors show, starting at 0. */
export async function battleStandings(): Promise<{ buildings: BuildingStanding[]; activity: BattleActivity[]; now: number }> {
  const db = admin();
  const [{ data: points, error }, heads] = await Promise.all([
    db.from("battle_points").select("floor, kind, points, created_at").is("voided_at", null).order("created_at", { ascending: false }),
    floorMembers(),
  ]);
  if (error) console.error("battle standings", error.message);
  const live = (points ?? []).filter(counts);
  const score = new Map<string, number>();
  for (const p of live) score.set(p.floor, (score.get(p.floor) ?? 0) + p.points);

  const buildings = FLOOR_BATTLE.buildings.map((b) => {
    // Ties share a rank; they're listed in floor order.
    const floors = b.floors
      .map((f, i) => ({ ...f, score: score.get(f.id) ?? 0, members: heads[f.id] ?? 0, order: i }))
      .sort((x, y) => y.score - x.score || x.order - y.order)
      .map((f, _i, all) => ({ id: f.id, label: f.label, short: f.short, score: f.score, members: f.members, rank: 1 + all.filter((o) => o.score > f.score).length }));
    return { id: b.id, name: b.name, floors };
  });
  const activity = live.slice(0, 8).map((p) => ({ floor: p.floor, kind: p.kind as BattlePointKind, points: p.points, at: p.created_at }));
  return { buildings, activity, now: Date.now() };
}

/** The signed-in person's own points, newest first. */
export async function myBattlePoints(userId: string) {
  const { data } = await admin().from("battle_points").select("*").eq("user_id", userId).is("voided_at", null).order("created_at", { ascending: false }).returns<BattlePoint[]>();
  const rows = (data ?? []).filter(counts);
  return { total: rows.reduce((s, r) => s + r.points, 0), rows };
}

/** How many people this person invited have signed up. */
export async function invitedCount(userId: string) {
  const { count } = await admin().from("profiles").select("id", { count: "exact", head: true }).eq("referred_by", userId);
  return count ?? 0;
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

/**
 * Dart team: move someone to the right floor (their points move with them), or
 * take them out of the battle (null), which voids all their points.
 */
export async function setBattleFloor(adminId: string, userId: string, floorId: string | null): Promise<ActionResult> {
  const db = admin();
  const { data: a } = await db.from("profiles").select("is_admin").eq("id", adminId).single();
  if (!a?.is_admin) return fail("Admins only");
  if (floorId == null) {
    await db.from("battle_points").update({ voided_at: new Date().toISOString(), void_reason: "Removed from the battle by the Dart team" }).eq("user_id", userId).is("voided_at", null);
    // Marked, not cleared, so they can't just pick a floor again.
    await db.from("profiles").update({ battle_floor: BATTLE_REMOVED, battle_answered_at: new Date().toISOString() }).eq("id", userId);
    return { ok: true };
  }
  if (!battleFloor(floorId)) return fail("Unknown floor");
  await db.from("profiles").update({ battle_floor: floorId, battle_joined_at: new Date().toISOString() }).eq("id", userId);
  await db.from("battle_points").update({ floor: floorId }).eq("user_id", userId).is("voided_at", null);
  return { ok: true };
}

/** How many people rep each floor (shown on the floor picker). */
export async function floorMembers(): Promise<Record<string, number>> {
  // Only people who finished signing up (picking a floor and quitting halfway doesn't count).
  const { data } = await admin().from("profiles").select("battle_floor").not("battle_floor", "is", null).not("tos_accepted_at", "is", null).neq("status", "banned");
  const out: Record<string, number> = {};
  for (const m of data ?? []) if (battleFloor(m.battle_floor)) out[m.battle_floor] = (out[m.battle_floor] ?? 0) + 1;
  return out;
}

/** An invite code from a link, if it's a real code that isn't this person's own (for pre-filling sign-up). */
export async function usableInviteCode(userId: string, raw: string | undefined) {
  const code = normalizeRefCode(raw ?? "");
  if (!code) return "";
  const { data } = await admin().from("profiles").select("id").eq("ref_code", code).maybeSingle();
  return data && data.id !== userId ? code : "";
}
