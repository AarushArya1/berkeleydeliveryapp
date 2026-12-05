"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { currentUserId } from "@/lib/auth";
import { admin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { DORMS, RUNNER_BUDGET, type PayMethod } from "@/lib/config";
import { dollarsToCents, normalizePhone } from "@/lib/format";
import * as orders from "@/lib/orders";
import * as battle from "@/lib/battle";
import { sendPush } from "@/lib/notify";
import { normalizeVenmo, normalizeZelle } from "@/lib/pay";
import type { ActionResult } from "@/lib/types";

// Every action re-reads the session itself; nothing trusts the client.

async function requireUser() {
  const id = await currentUserId();
  if (!id) redirect("/login");
  return id;
}

function done<T extends ActionResult<unknown>>(result: T): T {
  if (result.ok) refresh();
  return result;
}

// ---------------------------------------------------------------------------
// Sign-up
// ---------------------------------------------------------------------------

/** Venmo / Zelle: at least one, so runners can be paid back (and requesters can pay). */
function parsePayAccounts(input: { venmo: string; zelle: string }) {
  const venmo = input.venmo.trim() ? normalizeVenmo(input.venmo) : null;
  const zelle = input.zelle.trim() ? normalizeZelle(input.zelle) : null;
  if (input.venmo.trim() && !venmo) return { error: "That doesn't look like a Venmo username" } as const;
  if (input.zelle.trim() && !zelle) return { error: "Enter the phone number or email your Zelle uses" } as const;
  if (!venmo && !zelle) return { error: "Add your Venmo or Zelle" } as const;
  return { venmo_username: venmo, zelle_contact: zelle } as const;
}

export async function saveProfile(input: {
  fullName: string;
  dorm: string;
  phone: string;
  venmo: string;
  zelle: string;
  smsConsent: boolean;
}): Promise<ActionResult> {
  const userId = await requireUser();
  const fullName = input.fullName.trim().replace(/\s+/g, " ");
  if (fullName.length < 2 || fullName.length > 60) return { ok: false, error: "Enter your name" };
  if (!DORMS.includes(input.dorm)) return { ok: false, error: "Pick your dorm" };
  const phone = normalizePhone(input.phone);
  if (!phone) return { ok: false, error: "Enter a 10-digit US phone number" };
  const pay = parsePayAccounts(input);
  if ("error" in pay) return { ok: false, error: pay.error! };
  if (!input.smsConsent) return { ok: false, error: "Agree to order texts to continue" };
  const { error } = await admin()
    .from("profiles")
    .update({ full_name: fullName, dorm: input.dorm, phone, ...pay, sms_consent_at: new Date().toISOString() })
    .eq("id", userId);
  if (error) return { ok: false, error: "Couldn't save. Try again." };
  return done({ ok: true });
}

export async function savePayAccounts(input: { venmo: string; zelle: string }): Promise<ActionResult> {
  const userId = await requireUser();
  const pay = parsePayAccounts(input);
  if ("error" in pay) return { ok: false, error: pay.error! };
  const { error } = await admin().from("profiles").update(pay).eq("id", userId);
  if (error) return { ok: false, error: "Couldn't save. Try again." };
  return done({ ok: true });
}

/**
 * Last sign-up step. Returns their member number (1st, 2nd... to finish signing
 * up) for the founding-member welcome. No refresh: the sign-up page would
 * redirect to the home list before the welcome shows; the client goes there itself.
 */
export async function acceptTerms(): Promise<ActionResult<{ memberNumber: number | null }>> {
  const userId = await requireUser();
  const db = admin();
  // Only the first tap sets the time, so a double tap can't change their number.
  await db.from("profiles").update({ tos_accepted_at: new Date().toISOString() }).eq("id", userId).is("tos_accepted_at", null);
  // Sign-up finished: a Floor Battle member's +10 for joining counts now.
  await battle.awardRegistration(userId).catch((e) => console.error("battle registration award failed", e));
  const { data: me } = await db.from("profiles").select("tos_accepted_at").eq("id", userId).single();
  const { count } = me?.tos_accepted_at
    ? await db.from("profiles").select("id", { count: "exact", head: true }).not("tos_accepted_at", "is", null).lte("tos_accepted_at", me.tos_accepted_at)
    : { count: null };
  return { ok: true, data: { memberNumber: count ?? null } };
}

/** "Are you in the Floor Battle?": a floor id, or null for no. Plus an optional invite code at sign-up. */
export async function joinFloorBattle(input: { floorId: string | null; refCode?: string }): Promise<ActionResult> {
  const userId = await requireUser();
  return done(await battle.joinBattle(userId, input.floorId, input.refCode ?? ""));
}

export async function markHomeScreenDone(): Promise<ActionResult> {
  const userId = await requireUser();
  await admin().from("profiles").update({ home_screen_at: new Date().toISOString() }).eq("id", userId);
  return done({ ok: true });
}

export async function savePushSubscription(sub: { endpoint?: string; keys?: Record<string, string> }): Promise<ActionResult> {
  // Also called in the background on every app open, so never redirect a signed-out visitor.
  const userId = await currentUserId();
  if (!userId) return { ok: false, error: "Not signed in" };
  if (!sub?.endpoint?.startsWith("https://") || !sub.keys?.p256dh || !sub.keys?.auth) return { ok: false, error: "Invalid subscription" };

  await admin()
    .from("push_subscriptions")
    .upsert({ user_id: userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth }, { onConflict: "endpoint" });
  return { ok: true };
}

/** Profile: send a test notification to every device this account turned notifications on for. */
export async function sendTestPush(): Promise<ActionResult<{ devices: number; delivered: number }>> {
  const userId = await requireUser();
  const r = await sendPush(userId, { title: "Dart test notification", body: "Notifications are working on this device.", url: "/profile" });
  if (!r.configured) return { ok: false, error: "Push isn't set up on the server (VAPID keys missing)." };
  if (r.devices === 0) return { ok: false, error: "No device is registered yet. Tap \"Turn on notifications\" first." };
  if (r.delivered === 0) return { ok: false, error: "Couldn't reach your device. Turn notifications off and on again for Dart, then retry." };
  return { ok: true, data: { devices: r.devices, delivered: r.delivered } };
}

export async function acceptRunnerTerms(): Promise<ActionResult> {
  const userId = await requireUser();
  await admin().from("profiles").update({ runner_terms_accepted_at: new Date().toISOString() }).eq("id", userId);
  return done({ ok: true });
}

function validBudget(cents: number) {
  return Number.isInteger(cents) && cents >= RUNNER_BUDGET.minCents && cents <= RUNNER_BUDGET.maxCents && cents % RUNNER_BUDGET.stepCents === 0;
}

/** The most the runner will pay up front for one order. They only see orders at or under it. */
export async function setRunnerBudget(budgetCents: number): Promise<ActionResult> {
  const userId = await requireUser();
  if (!validBudget(budgetCents)) return { ok: false, error: "Pick a budget" };
  const { error } = await admin().from("profiles").update({ runner_budget_cents: budgetCents }).eq("id", userId);
  if (error) return { ok: false, error: "Couldn't save. Try again." };
  return done({ ok: true });
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export async function postRequest(input: orders.NewRequestInput): Promise<ActionResult> {
  const userId = await requireUser();
  const result = await orders.createRequest(userId, input);
  if (!result.ok) return result;
  redirect(`/orders/${result.data!.id}?posted=1`);
}

export async function claim(requestId: string, etaMinutes: number, storeId?: string) {
  const userId = await requireUser();
  return done(await orders.claimRequest(userId, requestId, etaMinutes, storeId));
}

export async function releaseClaim(requestId: string) {
  const userId = await requireUser();
  const result = await orders.releaseClaim(userId, requestId);
  if (!result.ok) return result;
  redirect("/run");
}

export async function markPurchased(formData: FormData) {
  const userId = await requireUser();
  const items = formData.get("itemsPhoto");
  return done(
    await orders.markPurchased(
      userId,
      String(formData.get("requestId")),
      formData.get("receipt"),
      items instanceof File && items.size > 0 ? items : null,
      dollarsToCents(String(formData.get("total") ?? "")),
    ),
  );
}

export async function confirmReceipt(requestId: string) {
  const userId = await requireUser();
  return done(await orders.confirmReceipt(userId, requestId));
}

export async function enterCode(requestId: string, code: string) {
  const userId = await requireUser();
  return done(await orders.completeWithCode(userId, requestId, code));
}

export async function submitDropoff(formData: FormData) {
  const userId = await requireUser();
  const lat = Number(formData.get("lat"));
  const lng = Number(formData.get("lng"));
  const coords = formData.get("lat") && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  return done(await orders.submitDropoff(userId, String(formData.get("requestId")), formData.get("photo"), coords));
}

export async function reportPaid(requestId: string, method: PayMethod) {
  const userId = await requireUser();
  return done(await orders.reportPaid(userId, requestId, method));
}

export async function confirmPaid(requestId: string) {
  const userId = await requireUser();
  return done(await orders.confirmPaid(userId, requestId));
}

export async function reportUnpaid(requestId: string, details: string) {
  const userId = await requireUser();
  return done(await orders.reportUnpaid(userId, requestId, details));
}

export async function cancelRequest(requestId: string) {
  const userId = await requireUser();
  return done(await orders.cancelRequest(userId, requestId));
}

export async function openDispute(requestId: string, reason: string, details: string) {
  const userId = await requireUser();
  return done(await orders.openDispute(userId, requestId, reason, details));
}

export async function rate(requestId: string, stars: number, comment: string) {
  const userId = await requireUser();
  return done(await orders.rateCounterpart(userId, requestId, stars, comment));
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export async function resolveDispute(
  disputeId: string,
  input: { outcome: "settled" | "cancel"; banRequester: boolean; suspendRunner: boolean; note: string },
) {
  const userId = await requireUser();
  return done(await orders.resolveDispute(userId, disputeId, input));
}

export async function setUserStatus(targetId: string, status: "active" | "suspended" | "banned") {
  const userId = await requireUser();
  return done(await orders.setUserStatus(userId, targetId, status));
}

export async function runMaintenanceNow(): Promise<ActionResult> {
  const userId = await requireUser();
  const { data } = await admin().from("profiles").select("is_admin").eq("id", userId).single();
  if (!data?.is_admin) return { ok: false, error: "Admins only" };
  await orders.runMaintenance({ force: true });
  return done({ ok: true });
}

/** Dart team: move someone to another Floor Battle floor, or take them out (voids their points). */
export async function setBattleFloor(targetId: string, floorId: string | null): Promise<ActionResult> {
  const userId = await requireUser();
  return done(await battle.setBattleFloor(userId, targetId, floorId));
}
