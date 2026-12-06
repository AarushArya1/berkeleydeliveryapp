// End-to-end test of the order pipeline against the Supabase project in .env.local:
// wishlist request -> runner claims -> receipt photo -> handoff code -> completed.
//
// It calls the real state machine in src/lib/orders.ts (the same functions the
// server actions call), reads data as each signed-in user through Row Level
// Security, and, if E2E_BASE_URL is set (e.g. a running `next dev`), loads the
// actual pages as each user. Everything it creates is deleted at the end, even
// on failure.
//
// Run: npm run test:e2e   (optionally E2E_BASE_URL=http://localhost:3000)

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import * as orders from "@/lib/orders";
import * as battle from "@/lib/battle";
import { BATTLE_POINTS, FLOOR_BATTLE, MAX_CODE_ATTEMPTS, getStore } from "@/lib/config";
import { signedPhotoUrl } from "@/lib/storage";
import { money } from "@/lib/format";
import { serializeItems } from "@/lib/items";
import { supabasePublicKey, supabaseUrl } from "@/lib/supabase/env";
import type { DartRequest, Profile } from "@/lib/types";
import { isOnboarded } from "@/lib/auth";
// @ts-expect-error resolved by the esbuild alias in run.mjs
import { flushAfter } from "next/server";
import { quote } from "@/lib/fees";

const BASE_URL = process.env.E2E_BASE_URL?.replace(/\/$/, "");
const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
// Built the way the request form builds it: one item per line, quantities first.
const ITEMS = serializeItems([{ name: `E2E test order ${RUN_ID}: paper towels`, qty: 1 }, { name: "Bread", qty: 1 }, { name: "Soda can", qty: 2 }]);

const db = createClient(supabaseUrl(), process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "", {
  auth: { persistSession: false, autoRefreshToken: false },
});

// --- tiny test harness -------------------------------------------------------

let passed = 0;
let failed = 0;
function check(name: string, ok: unknown, detail?: unknown) {
  if (ok) {
    passed++;
    console.log(`  \x1b[32m✓\x1b[0m ${name}`);
  } else {
    failed++;
    console.log(`  \x1b[31m✗ ${name}\x1b[0m${detail !== undefined ? `\n      got: ${JSON.stringify(detail)}` : ""}`);
  }
}
function section(name: string) {
  console.log(`\n\x1b[1m${name}\x1b[0m`);
}
function must<T>(r: { ok: boolean; error?: string } & T, name: string) {
  check(name, r.ok, r.ok ? undefined : r.error);
  if (!r.ok) throw new Error(`stopping: "${name}" failed: ${r.error}`);
  return r;
}

// --- fixtures ----------------------------------------------------------------

// Smallest valid PNG (1x1).
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
  "base64",
);
const photo = (name: string) => new File([PNG], `${name}.png`, { type: "image/png" });

type TestUser = { id: string; email: string; password: string; client: SupabaseClient; cookie: string };
const created: { users: string[]; requests: string[] } = { users: [], requests: [] };

async function makeUser(role: "requester" | "runner", tag: string = role): Promise<TestUser> {
  const email = `dart-e2e-${tag}-${RUN_ID}@berkeley.edu`;
  const password = `e2e-${crypto.randomUUID()}`;
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(`createUser ${role}: ${error?.message}`);
  created.users.push(data.user.id);
  const now = new Date().toISOString();
  // A fully onboarded member. 555-01xx numbers are reserved for fiction; no texts are sent locally anyway.
  const { error: pErr } = await db
    .from("profiles")
    .update({
      full_name: `E2E ${role === "runner" ? "Runner" : "Requester"}`,
      dorm: "Unit 1",
      phone: role === "runner" ? "+15105550101" : "+15105550102",
      venmo_username: `e2e-${role}-${RUN_ID}`,
      sms_consent_at: now,
      tos_accepted_at: now,
      home_screen_at: now,
      ...(role === "runner" ? { runner_terms_accepted_at: now, runner_budget_cents: 3000 } : {}),
    })
    .eq("id", data.user.id);
  if (pErr) throw new Error(`profile ${role}: ${pErr.message}`);

  const client = createClient(supabaseUrl(), supabasePublicKey(), { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: s, error: sErr } = await client.auth.signInWithPassword({ email, password });
  if (sErr || !s.session) throw new Error(`sign in ${role}: ${sErr?.message}`);
  return { id: data.user.id, email, password, client, cookie: await sessionCookie(s.session) };
}

/** The Cookie header the browser would send, built by @supabase/ssr itself. */
async function sessionCookie(session: { access_token: string; refresh_token: string }) {
  const jar = new Map<string, string>();
  const ssr = createServerClient(supabaseUrl(), supabasePublicKey(), {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => list.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
    },
  });
  await ssr.auth.setSession(session);
  return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function page(user: TestUser | null, path: string) {
  const res = await fetch(`${BASE_URL}${path}`, { headers: user ? { cookie: user.cookie } : {}, redirect: "manual" });
  return { status: res.status, location: res.headers.get("location"), html: await res.text() };
}

async function getReq(id: string) {
  const { data } = await db.from("requests").select("*").eq("id", id).single<DartRequest>();
  return data!;
}

// --- the test ----------------------------------------------------------------

async function main() {
  console.log(`Supabase: ${supabaseUrl()}   run id: ${RUN_ID}`);
  console.log(BASE_URL ? `Pages: ${BASE_URL}` : "Pages: skipped (set E2E_BASE_URL to also load the real pages)");

  section("Setup");
  const requester = await makeUser("requester");
  const runner = await makeUser("runner");
  check("created an onboarded requester and runner, signed in as each", requester.cookie && runner.cookie);

  // 1. Wishlist: post a request ----------------------------------------------
  section("1. Requester posts to the wishlist");
  const input = {
    items: ITEMS,
    notes: "Automated test, please ignore",
    store: "target-shattuck",
    zone: "Unit 1",
    spot: "Unit 1 lobby (test)",
    maxPriceCents: 2000,
    durationHours: 1,
    restrictedAck: true,
    payAck: true,
  };
  check("restricted items are rejected", !(await orders.createRequest(requester.id, { ...input, items: "2 beers" })).ok);
  check("over the $30 launch cap is rejected", !(await orders.createRequest(requester.id, { ...input, maxPriceCents: 5000 })).ok);
  // Venmo/Zelle isn't part of sign-up: it's asked for with the first request.
  const saved = await getProfileRow(requester.id);
  await db.from("profiles").update({ venmo_username: null, zelle_contact: null }).eq("id", requester.id);
  check("sign-up counts as finished without Venmo or Zelle", isOnboarded((await getProfileRow(requester.id)) as Profile));
  const noPay = await orders.createRequest(requester.id, input);
  check("but posting a request asks for Venmo or Zelle first", !noPay.ok && /Venmo or Zelle/.test(noPay.error ?? ""), noPay);
  if (BASE_URL) {
    const nf = await page(requester, "/wishlist/new");
    check("the request form asks how they'll pay", nf.status === 200 && nf.html.includes("How will you pay your runner?"), nf.status);
  }
  await db.from("profiles").update({ venmo_username: saved.venmo_username, zelle_contact: saved.zelle_contact }).eq("id", requester.id);
  const posted = must(await orders.createRequest(requester.id, input), "request posted");
  const id = (posted as { data: { id: string } }).data.id;
  created.requests.push(id);
  let req = await getReq(id);
  check("status is open with a runner fee quoted", req.status === "open" && req.runner_fee_cents > 0, req.status);
  check("multi-item list is stored one item per line", req.items === ITEMS && req.items.split("\n").length === 3, req.items);

  const { data: mine } = await requester.client.from("requests").select("id").eq("requester_id", requester.id);
  check("requester sees it on their wishlist (RLS)", mine?.some((r) => r.id === id));
  const { data: feed } = await runner.client.from("requests").select("id").eq("status", "open").gt("expires_at", new Date().toISOString());
  check("runner sees it in the open-orders feed (RLS)", feed?.some((r) => r.id === id));
  const { data: spotForRunner } = await runner.client.from("request_private").select("dropoff_spot").eq("request_id", id);
  check("runner can't see the exact drop-off spot before claiming", (spotForRunner ?? []).length === 0, spotForRunner);
  const anon = createClient(supabaseUrl(), supabasePublicKey(), { auth: { persistSession: false } });
  const { data: anonFeed } = await anon.from("requests").select("id").eq("id", id);
  check("signed-out visitors can't see it", (anonFeed ?? []).length === 0);

  if (BASE_URL) {
    const w = await page(requester, "/wishlist");
    check("/wishlist page shows the request", w.status === 200 && w.html.includes(RUN_ID), w.status);
    const r = await page(runner, "/run");
    check("/run page shows it to the runner", r.status === 200 && r.html.includes(RUN_ID), r.status);
    const n = await page(requester, "/wishlist/new");
    check("/wishlist/new loads the item list with autofill", n.status === 200 && n.html.includes('role="combobox"'), n.status);
  }

  // 2. Runner accepts --------------------------------------------------------
  section("2. Runner claims the order");
  check("requester can't claim their own request", !(await orders.claimRequest(requester.id, id, 25)).ok);
  check("an ETA outside the options is rejected", !(await orders.claimRequest(runner.id, id, 7)).ok);
  must(await orders.claimRequest(runner.id, id, 25), "runner claimed it");
  await flushAfter();
  req = await getReq(id);
  check("status is claimed, runner set, 45-min deadline set", req.status === "claimed" && req.runner_id === runner.id && !!req.deliver_by, req.status);
  check("a second claim fails", !(await orders.claimRequest(runner.id, id, 25)).ok);

  const { data: codeRow } = await db.from("request_codes").select("code").eq("request_id", id).single();
  const code = codeRow?.code as string;
  check("a 4-digit handoff code was generated", /^\d{4}$/.test(code ?? ""), code);
  const { data: codeForReq } = await requester.client.from("request_codes").select("code").eq("request_id", id);
  check("requester can read their handoff code (RLS)", codeForReq?.[0]?.code === code);
  const { data: codeForRunner } = await runner.client.from("request_codes").select("code").eq("request_id", id);
  check("runner can NOT read the handoff code (RLS)", (codeForRunner ?? []).length === 0, codeForRunner);
  const { data: spotNow } = await runner.client.from("request_private").select("dropoff_spot").eq("request_id", id);
  check("runner can see the drop-off spot after claiming", spotNow?.[0]?.dropoff_spot === input.spot, spotNow);

  const { data: claimNotes } = await db.from("notifications").select("channel, body").eq("request_id", id).eq("user_id", requester.id);
  check("requester was notified of the claim (SMS + push logged)", (claimNotes ?? []).some((n) => n.channel === "sms") && (claimNotes ?? []).some((n) => n.channel === "push"), claimNotes);

  if (BASE_URL) {
    const o = await page(requester, `/orders/${id}`);
    check("requester's order page shows the handoff code", o.status === 200 && o.html.includes(code), o.status);
    check("order page lists each item with its quantity", o.html.includes("Soda can") && o.html.includes("Bread"));
    const ro = await page(runner, `/orders/${id}`);
    check("runner's order page loads", ro.status === 200 && ro.html.includes(RUN_ID), ro.status);
  }

  // 3. Receipt image ---------------------------------------------------------
  section("3. Runner buys it and uploads the receipt");
  check("receipt over the requester's max is rejected", !(await orders.markPurchased(runner.id, id, photo("receipt"), null, 2500)).ok);
  check("missing receipt photo is rejected", !(await orders.markPurchased(runner.id, id, null, null, 1840)).ok);
  const textFile = new File(["not an image"], "x.txt", { type: "text/plain" });
  check("a non-image file is rejected", !(await orders.markPurchased(runner.id, id, textFile, null, 1840)).ok);
  check("requester can't mark it purchased", !(await orders.markPurchased(requester.id, id, photo("receipt"), null, 1840)).ok);
  must(await orders.markPurchased(runner.id, id, photo("receipt"), photo("items"), 1840), "receipt uploaded ($18.40)");
  await flushAfter();
  req = await getReq(id);
  check("status is delivering", req.status === "delivering", req.status);
  check("amount owed = receipt + runner fee", req.purchase_cents === 1840 && req.charged_cents === 1840 + req.runner_fee_cents, {
    purchase: req.purchase_cents,
    fee: req.runner_fee_cents,
    charged: req.charged_cents,
  });
  const receiptUrl = await signedPhotoUrl(req.receipt_photo_path);
  const img = receiptUrl ? await fetch(receiptUrl) : null;
  check("receipt photo is stored and downloadable via signed URL", img?.ok && (await img.arrayBuffer()).byteLength === PNG.length, img?.status);
  check("items photo is stored", !!req.items_photo_path);
  const { data: publicTry } = anon.storage.from("proofs").getPublicUrl(req.receipt_photo_path!);
  const pub = await fetch(publicTry.publicUrl);
  check("receipt photo is NOT publicly readable without a signed URL", !pub.ok, pub.status);

  must(await orders.confirmReceipt(requester.id, id), "requester confirmed the receipt");
  check("runner can't confirm the receipt for the requester", !(await orders.confirmReceipt(runner.id, id)).ok);

  if (BASE_URL) {
    const o = await page(requester, `/orders/${id}`);
    check(`requester's order page shows the total owed (${money(req.charged_cents)})`, o.status === 200 && o.html.includes(money(req.charged_cents)), o.status);
  }

  // 4. Handoff ---------------------------------------------------------------
  section("4. Handoff with the 4-digit code");
  const wrong = code === "0000" ? "1111" : "0000";
  const bad = await orders.completeWithCode(runner.id, id, wrong);
  check("a wrong code is rejected with tries left", !bad.ok && /tries? left/.test(bad.error ?? ""), bad);
  const { data: attempts } = await db.from("request_codes").select("attempts").eq("request_id", id).single();
  check("the wrong attempt was counted", attempts?.attempts === 1, attempts);
  check("requester can't complete with the code", !(await orders.completeWithCode(requester.id, id, code)).ok);
  must(await orders.completeWithCode(runner.id, id, ` ${code} `), "runner entered the right code");
  await flushAfter();
  req = await getReq(id);
  check("order is completed via code", req.status === "completed" && req.completion_method === "code" && !!req.completed_at, req.status);
  check("the code can't be reused", !(await orders.completeWithCode(runner.id, id, code)).ok);

  // 5. After ------------------------------------------------------------------
  section("5. Ratings and the finished order");
  must(await orders.rateCounterpart(requester.id, id, 5, "e2e"), "requester rated the runner");
  must(await orders.rateCounterpart(runner.id, id, 5, "e2e"), "runner rated the requester");
  check("rating twice is rejected", !(await orders.rateCounterpart(requester.id, id, 4, "")).ok);
  if (BASE_URL) {
    const o = await page(requester, `/orders/${id}`);
    check("requester's order page loads in the completed state", o.status === 200, o.status);
    const a = await page(requester, "/admin");
    check("a non-admin gets a 404 on /admin", a.status === 404, a.status);
    const anonAdmin = await page(null, "/admin");
    check("a signed-out visitor is sent to /login from /admin", anonAdmin.status >= 300 && anonAdmin.status < 400 && /\/login/.test(anonAdmin.location ?? ""), anonAdmin);
  }

  // Lock-out on too many wrong codes, on a second order --------------------------
  section("6. Too many wrong codes locks the code");
  const second = must(await orders.createRequest(requester.id, { ...input, items: `${ITEMS} (2)` }), "second request posted");
  const id2 = (second as { data: { id: string } }).data.id;
  created.requests.push(id2);
  must(await orders.claimRequest(runner.id, id2, 15), "claimed");
  must(await orders.markPurchased(runner.id, id2, photo("receipt"), null, 1200), "receipt uploaded");
  const { data: c2 } = await db.from("request_codes").select("code").eq("request_id", id2).single();
  const wrong2 = c2!.code === "0000" ? "1111" : "0000";
  for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) await orders.completeWithCode(runner.id, id2, wrong2);
  check(`after ${MAX_CODE_ATTEMPTS} wrong codes even the right one is refused`, !(await orders.completeWithCode(runner.id, id2, c2!.code)).ok);
  check("paying is blocked until the receipt is confirmed", !(await orders.reportPaid(requester.id, id2, "venmo")).ok);
  must(await orders.confirmReceipt(requester.id, id2), "requester confirmed the receipt");
  must(await orders.reportPaid(requester.id, id2, "venmo"), "requester reported paying on Venmo");
  must(await orders.confirmPaid(runner.id, id2), "runner confirmed \"I got paid\" instead");
  await flushAfter();
  check("second order completed via confirmation", (await getReq(id2)).status === "completed");

  // A requester's report doesn't stop the handoff ------------------------------
  section("7. Requester reports a problem mid-order; the handoff still works");
  const rep = must(await orders.createRequest(requester.id, { ...input, items: `${ITEMS} (report)` }), "third request posted");
  const id4 = (rep as { data: { id: string } }).data.id;
  created.requests.push(id4);
  must(await orders.claimRequest(runner.id, id4, 15), "claimed");
  must(await orders.markPurchased(runner.id, id4, photo("receipt"), null, 1500), "receipt uploaded");
  must(await orders.openDispute(requester.id, id4, "Receipt doesn't match", "e2e: total looks off"), "requester reported \"Receipt doesn't match\"");
  await flushAfter();
  let r4 = await getReq(id4);
  check("the order keeps going (still out for delivery, not paused)", r4.status === "delivering", r4.status);
  const { data: rep4 } = await db.from("disputes").select("kind, status, reason, details").eq("request_id", id4);
  check("the report is recorded for the Dart team", rep4?.length === 1 && rep4[0].status === "open" && rep4[0].kind === "requester", rep4);
  const { data: n4 } = await db.from("notifications").select("user_id, channel, body").eq("request_id", id4).ilike("body", "%report%");
  check("the requester is notified", (n4 ?? []).some((n) => n.user_id === requester.id && n.channel === "push"), n4);
  check("the runner is notified (push and text)", ["push", "sms"].every((c) => (n4 ?? []).some((n) => n.user_id === runner.id && n.channel === c)), n4);
  check("reporting twice is refused", !(await orders.openDispute(requester.id, id4, "Other", "")).ok);
  if (BASE_URL) {
    const rv = await page(runner, `/orders/${id4}`);
    check("runner's page shows the report and still has the code box", rv.status === 200 && rv.html.includes("reported a problem") && rv.html.includes("Nothing changes for now"), rv.status);
    const qv = await page(requester, `/orders/${id4}`);
    check("requester's page says the order continues", qv.status === 200 && qv.html.includes("You reported") && qv.html.includes("Your order continues as usual"), qv.status);
    check("requester's page says the receipt is with the Dart team (not \"check your receipt\")", qv.html.includes("Your receipt is with the Dart team") && !qv.html.includes("Check the receipt below"), qv.status);
    check("runner's page says the receipt is with the Dart team (not \"waiting for them to check\")", rv.html.includes("The receipt is with the Dart team") && !rv.html.includes("to check the receipt and confirm"), rv.status);
  }
  must(await orders.reportPaid(requester.id, id4, "venmo"), "requester can tap \"I paid\" without confirming the reported receipt");
  const { data: c4 } = await db.from("request_codes").select("code").eq("request_id", id4).single();
  must(await orders.completeWithCode(runner.id, id4, c4!.code), "runner entered the handoff code anyway");
  await flushAfter();
  r4 = await getReq(id4);
  check("order completed via code", r4.status === "completed" && r4.completion_method === "code", r4.status);
  const { data: rep4b } = await db.from("disputes").select("id, status").eq("request_id", id4).single();
  check("the report stays open for review after completion", rep4b?.status === "open", rep4b);
  await db.from("profiles").update({ is_admin: true }).eq("id", runner.id);
  const resolved = await orders.resolveDispute(runner.id, rep4b!.id, { outcome: "settled", banRequester: false, suspendRunner: false, note: "e2e: checked" });
  await db.from("profiles").update({ is_admin: false }).eq("id", runner.id);
  check("the Dart team can close the report", resolved.ok, resolved);
  check("closing it leaves the order completed", (await getReq(id4)).status === "completed");

  // Orders paused by a report under the old rules get unstuck.
  const old = must(await orders.createRequest(requester.id, { ...input, items: `${ITEMS} (old report)` }), "fourth request posted");
  const id5 = (old as { data: { id: string } }).data.id;
  created.requests.push(id5);
  must(await orders.claimRequest(runner.id, id5, 15), "claimed");
  must(await orders.markPurchased(runner.id, id5, photo("receipt"), null, 1500), "receipt uploaded");
  await db.from("requests").update({ status: "disputed", status_before_dispute: "delivering" }).eq("id", id5);
  await db.from("disputes").insert({ request_id: id5, opened_by: requester.id, kind: "requester", reason: "Receipt doesn't match" });
  await orders.runMaintenance({ force: true });
  await flushAfter();
  check("an order paused by an old-style report goes back to delivering", (await getReq(id5)).status === "delivering", (await getReq(id5)).status);
  const { data: c5 } = await db.from("request_codes").select("code").eq("request_id", id5).single();
  must(await orders.completeWithCode(runner.id, id5, c5!.code), "and the runner can enter the code");

  // Grubhub pickup from campus dining -------------------------------------------
  section("8. Grubhub pickup (campus dining, prepaid)");
  const { error: schemaErr } = await db.from("request_private").select("grubhub_code").limit(1);
  if (schemaErr) {
    check("migration 0007_grubhub_pickup.sql is applied (run it in the Supabase SQL Editor)", false, schemaErr.message);
    return;
  }
  const gh = { ...input, store: "monsoon-kitchens", items: `E2E Grubhub ${RUN_ID}\n2 × Chicken tikka bowl`, maxPriceCents: 2000 };
  check("a Grubhub order without its code is rejected", !(await orders.createRequest(requester.id, gh)).ok);
  const ghPosted = must(await orders.createRequest(requester.id, { ...gh, grubhubCode: " A1B2 " }), "Grubhub order posted with its code");
  const id3 = (ghPosted as { data: { id: string } }).data.id;
  created.requests.push(id3);
  const ghReq = await getReq(id3);
  check("it's prepaid: runner fronts $0, fee is distance only", ghReq.max_price_cents === 0 && ghReq.runner_fee_cents > 0, ghReq.max_price_cents);
  const { data: codeBefore } = await runner.client.from("request_private").select("grubhub_code").eq("request_id", id3);
  check("runner can't see the Grubhub code before claiming (RLS)", (codeBefore ?? []).length === 0, codeBefore);
  if (BASE_URL) {
    const pv = await page(runner, `/orders/${id3}`);
    check("runner's preview shows it's prepaid, without the code", pv.status === 200 && pv.html.includes("Prepaid on Grubhub") && !pv.html.includes("A1B2"), pv.status);
  }
  must(await orders.claimRequest(runner.id, id3, 15), "runner claimed the Grubhub order");
  const { data: codeAfter } = await runner.client.from("request_private").select("grubhub_code").eq("request_id", id3).single();
  check("runner can read the Grubhub code after claiming (RLS)", codeAfter?.grubhub_code === "A1B2", codeAfter);
  if (BASE_URL) {
    const rv = await page(runner, `/orders/${id3}`);
    check("runner's order page shows the code to pick it up", rv.status === 200 && rv.html.includes("A1B2") && rv.html.includes("Pick up the Grubhub order"), rv.status);
  }
  check("picking up needs a photo", !(await orders.markPurchased(runner.id, id3, null, null, 0)).ok);
  must(await orders.markPurchased(runner.id, id3, photo("receipt"), null, 0), "runner picked it up (photo, no total)");
  const picked = await getReq(id3);
  check("requester owes only the runner fee", picked.purchase_cents === 0 && picked.charged_cents === picked.runner_fee_cents, picked);
  check("nothing to check against a receipt: confirmed automatically", !!picked.receipt_confirmed_at);
  if (BASE_URL) {
    const qv = await page(requester, `/orders/${id3}`);
    check("requester's page shows it picked up and the fee to pay", qv.status === 200 && qv.html.includes("Picked up") && qv.html.includes(money(picked.runner_fee_cents)), qv.status);
  }
  const { data: c3 } = await db.from("request_codes").select("code").eq("request_id", id3).single();
  must(await orders.completeWithCode(runner.id, id3, c3!.code), "runner entered the handoff code");
  await flushAfter();
  check("Grubhub order completed", (await getReq(id3)).status === "completed");

  const gw = must(await orders.createRequest(requester.id, { ...gh, store: "gateway-cafe", items: `E2E Gateway ${RUN_ID}\n1 × Sandwich`, grubhubCode: "G7X" }), "a Gateway Cafe Grubhub order can be posted");
  const gwId = (gw as { data: { id: string } }).data.id;
  created.requests.push(gwId);
  const gwReq = await getReq(gwId);
  check("it's prepaid with a distance-based fee", gwReq.max_price_cents === 0 && gwReq.distance_miles === 0.8 && gwReq.runner_fee_cents > 0, gwReq.distance_miles);
  must(await orders.cancelRequest(requester.id, gwId), "and cancelled");
  if (BASE_URL) {
    const nf = await page(requester, "/wishlist/new");
    check("the request form offers Gateway Cafe under campus dining", nf.status === 200 && nf.html.includes("Gateway Cafe"), nf.status);
  }

  await multiStore(requester, runner, input);
  await floorBattle(requester, runner, input);
}

async function getProfileRow(id: string) {
  const { data } = await db.from("profiles").select("*").eq("id", id).single();
  return data!;
}

// --- "Any of these stores" ---------------------------------------------------

async function multiStore(requester: TestUser, runner: TestUser, input: OrderInput) {
  section("8b. Orders that can come from any of several stores");
  const { error: missing } = await db.from("requests").select("store_options").limit(1);
  if (missing) {
    console.log("  (skipped: run supabase/migrations/0009_multi_store.sql first)");
    return;
  }
  const options = ["walgreens-telegraph", "cvs-telegraph", "target-shattuck"];
  check("all three test stores exist", options.every((id) => getStore(id) && !getStore(id)!.grubhub), options);
  check("a shop can't be mixed with campus dining", !(await orders.createRequest(requester.id, { ...input, stores: ["target-shattuck", "monsoon-kitchens"], grubhubCode: "AB12" })).ok);
  check("an unknown store is rejected", !(await orders.createRequest(requester.id, { ...input, stores: ["target-shattuck", "nope"] })).ok);

  const r = must(await orders.createRequest(requester.id, { ...input, store: options[0], stores: options, items: `${input.items} (any store)` }), "posted with three stores");
  const mid = (r as { data: { id: string } }).data.id;
  created.requests.push(mid);
  let m = await getReq(mid);
  const q = quote(input.maxPriceCents, options, input.zone);
  check("all three stores saved, first one as the store", JSON.stringify(m.store_options) === JSON.stringify(options) && m.store === options[0], m.store_options);
  check("fee and distance use the farthest store", m.distance_miles === q.miles && m.runner_fee_cents === q.runnerFeeCents && q.miles === Math.max(...options.map((id) => quote(input.maxPriceCents, id, input.zone).miles)), { m: m.distance_miles, q });

  const { data: feed } = await runner.client.from("requests").select("id, store_options").eq("id", mid);
  check("runners see the store options (RLS)", feed?.[0]?.store_options?.length === 3, feed);
  if (BASE_URL) {
    const run = await page(runner, "/run");
    check("/run shows it as \"Any of\" those stores", run.status === 200 && run.html.includes("Any of Walgreens"), run.status);
    const o = await page(runner, `/orders/${mid}`);
    check("its page asks which store the runner is going to", o.status === 200 && o.html.includes("Which store are you going to?"), o.status);
  }

  check("claiming without picking a store fails", !(await orders.claimRequest(runner.id, mid, 15)).ok);
  check("claiming with a store not on the list fails", !(await orders.claimRequest(runner.id, mid, 15, "safeway-shattuck")).ok);
  must(await orders.claimRequest(runner.id, mid, 15, "cvs-telegraph"), "claimed for CVS");
  m = await getReq(mid);
  check("the runner's pick is saved as the store", m.status === "claimed" && m.store === "cvs-telegraph" && m.store_options?.length === 3, m.store);

  must(await orders.releaseClaim(runner.id, mid), "runner released it");
  m = await getReq(mid);
  check("back on the list with all three stores", m.status === "open" && m.store_options?.length === 3, m.status);
  must(await orders.claimRequest(runner.id, mid, 15, "target-shattuck"), "claimed again for Target");
  must(await orders.markPurchased(runner.id, mid, photo("receipt"), null, 1500), "bought");
  m = await getReq(mid);
  check("receipt is recorded at the store they went to", m.store === "target-shattuck" && m.status !== "claimed", m.status);
  const { data: c } = await db.from("request_codes").select("code").eq("request_id", mid).single();
  must(await orders.completeWithCode(runner.id, mid, c!.code), "handed off with the code");
  await flushAfter();
  check("completed", (await getReq(mid)).status === "completed");
}

// --- Floor Battle ------------------------------------------------------------

type OrderInput = Parameters<typeof orders.createRequest>[1];

/** Post, claim, buy and hand off an order; returns its id. */
async function completeOrder(from: TestUser, by: TestUser, input: OrderInput, label: string) {
  const r = must(await orders.createRequest(from.id, { ...input, items: `${input.items} (${label})` }), `${label}: posted`);
  const oid = (r as { data: { id: string } }).data.id;
  created.requests.push(oid);
  must(await orders.claimRequest(by.id, oid, 15), `${label}: claimed`);
  must(await orders.markPurchased(by.id, oid, photo("receipt"), null, 1200), `${label}: bought`);
  const { data: c } = await db.from("request_codes").select("code").eq("request_id", oid).single();
  must(await orders.completeWithCode(by.id, oid, c!.code), `${label}: handed off with the code`);
  await flushAfter();
  return oid;
}

async function floorScores() {
  const { buildings } = await battle.battleStandings();
  return new Map(buildings.flatMap((b) => b.floors.map((f) => [f.id, f.score] as const)));
}

async function awardsFor(userId: string) {
  const { data } = await db.from("battle_points").select("*").eq("user_id", userId).order("created_at");
  return data ?? [];
}

async function floorBattle(requester: TestUser, runner: TestUser, input: OrderInput) {
  section("9. Floor Battle");
  const { error: schemaErr } = await db.from("battle_points").select("id").limit(1);
  if (schemaErr) {
    check("migration 0008_floor_battle.sql is applied (run it in the Supabase SQL Editor)", false, schemaErr.message);
    return;
  }
  const live = FLOOR_BATTLE.buildings[0];
  check("Towle Hall has Ground and Floors 1-6", live.name === "Towle Hall" && live.floors.map((f) => f.short).join("") === "G123456", live.floors.map((f) => f.short));

  const before = await floorScores();
  const delta = (after: Map<string, number>, floor: string) => (after.get(floor) ?? 0) - (before.get(floor) ?? 0);
  check("every floor is on the board, even at 0", before.size === live.floors.length && [...before.values()].every((v) => v >= 0), [...before]);

  // A user who signed up before the battle sees the banner; a new one gets the question at sign-up.
  if (BASE_URL) {
    const w = await page(requester, "/wishlist");
    check("home list shows the Floor Battle banner to someone who hasn't answered", w.status === 200 && w.html.includes("Floor Battle · Towle Hall"), w.status);
    const lb = await page(requester, "/battle");
    check("Leaderboard is locked for someone not on a floor, pointing to Profile", lb.status === 200 && lb.html.includes("Leaderboard is locked") && lb.html.includes('href="/profile#floor-battle"') && !lb.html.includes("Ground"), lb.status);
    check("the tab is there but shows as locked", lb.html.includes('aria-label="Leaderboard (locked)"'));
    const pf = await page(requester, "/profile");
    check("Profile asks if you're on a competing floor", pf.status === 200 && pf.html.includes('id="floor-battle"') && pf.html.includes("Are you on a competing floor?"), pf.status);
    check("the home banner links to that Profile setting", w.html.includes('href="/profile#floor-battle"'));
  }

  // Joining
  check("an unknown floor is rejected", !(await battle.joinBattle(requester.id, "towle-9")).ok);
  must(await battle.joinBattle(requester.id, "towle-3"), "requester joined Towle Floor 3");
  check("joining the same floor again is a no-op", (await battle.joinBattle(requester.id, "towle-3")).ok);
  const switched = await battle.joinBattle(requester.id, "towle-4");
  check("switching floors is refused (locked)", !switched.ok && /locked/.test(switched.error ?? ""), switched);
  must(await battle.joinBattle(runner.id, "towle-5"), "runner joined Towle Floor 5");
  let after = await floorScores();
  check(`joining scores +${BATTLE_POINTS.registration} for each floor`, delta(after, "towle-3") === BATTLE_POINTS.registration && delta(after, "towle-5") === BATTLE_POINTS.registration, [delta(after, "towle-3"), delta(after, "towle-5")]);
  must(await battle.joinBattle(requester.id, "towle-3"), "re-joining");
  check("re-joining doesn't score twice", (await awardsFor(requester.id)).length === 1);

  // Row Level Security
  const { data: ownRows } = await requester.client.from("battle_points").select("user_id");
  check("a member can read only their own points (RLS)", (ownRows ?? []).length === 1 && ownRows!.every((r) => r.user_id === requester.id), ownRows);
  const { error: forged } = await requester.client.from("battle_points").insert({ key: `forged:${RUN_ID}`, user_id: requester.id, floor: "towle-3", kind: "referral", points: 100 });
  check("a member can't write points themselves (RLS)", !!forged);
  const { error: forgedFloor } = await requester.client.from("profiles").update({ battle_floor: "towle-1" }).eq("id", requester.id);
  const { data: stillFloor } = await db.from("profiles").select("battle_floor").eq("id", requester.id).single();
  check("a member can't change their floor directly (RLS)", stillFloor?.battle_floor === "towle-3", { forgedFloor, stillFloor });

  // Invites: a friend signs up with the requester's code
  const friend = await makeUser("requester", "friend");
  await db.from("profiles").update({ tos_accepted_at: null }).eq("id", friend.id); // still signing up
  const { data: rp } = await db.from("profiles").select("ref_code").eq("id", requester.id).single();
  const refCode = rp!.ref_code as string;
  check("every profile has a 6-character invite code", /^[A-HJ-NP-Z2-9]{6}$/.test(refCode), refCode);
  check("a wrong invite code is rejected", !(await battle.joinBattle(friend.id, null, "ZZZZZZZZ")).ok);
  const { data: fp } = await db.from("profiles").select("ref_code").eq("id", friend.id).single();
  check("your own invite code is rejected", !(await battle.joinBattle(friend.id, null, fp!.ref_code)).ok);
  if (BASE_URL) {
    const ob = await page(friend, "/onboarding");
    check("sign-up asks about the Floor Battle, with the prize", ob.status === 200 && ob.html.includes("Which floor are you on?") && ob.html.includes("Got an invite code") && ob.html.includes("pizza party"), ob.status);
    const withCookie = async (ref: string) => (await fetch(`${BASE_URL}/onboarding`, { headers: { cookie: `${friend.cookie}; dart_ref=${ref}` }, redirect: "manual" })).text();
    check("an invite link's code is pre-filled at sign-up", (await withCookie(refCode)).includes(`value="${refCode}"`));
    check("a made-up code from a link isn't pre-filled", !(await withCookie("QQQQQQ")).includes('value="QQQQQQ"'));
    check("your own code from a link isn't pre-filled", !(await withCookie(fp!.ref_code)).includes(`value="${fp!.ref_code}"`));
  }
  must(await battle.joinBattle(friend.id, null, refCode.toLowerCase()), "friend said they're not in Towle, with the invite code");
  const { data: fr } = await db.from("profiles").select("referred_by, battle_answered_at, battle_floor").eq("id", friend.id).single();
  check("the invite is recorded and the question answered", fr?.referred_by === requester.id && !!fr.battle_answered_at && !fr.battle_floor, fr);
  await db.from("profiles").update({ tos_accepted_at: new Date().toISOString() }).eq("id", friend.id);
  check("no join points for someone not in the battle", !(await battle.awardRegistration(friend.id)));
  check("the inviter sees 1 friend signed up", (await battle.invitedCount(requester.id)) === 1);

  // Orders score
  section("9b. Completed orders score for both floors");
  const o1 = await completeOrder(friend, runner, input, "friend -> runner");
  after = await floorScores();
  check(
    `runner's first delivery: +${BATTLE_POINTS.first_delivery} for Floor 5`,
    delta(after, "towle-5") === BATTLE_POINTS.registration + BATTLE_POINTS.first_delivery,
    delta(after, "towle-5"),
  );
  check(
    `friend's first order: +${BATTLE_POINTS.referral} referral for the inviter's Floor 3`,
    delta(after, "towle-3") === BATTLE_POINTS.registration + BATTLE_POINTS.referral,
    delta(after, "towle-3"),
  );
  const awardCount = (await db.from("battle_points").select("id").eq("request_id", o1)).data?.length;
  await battle.awardForCompletedOrder(await getReq(o1));
  check("scoring the same order again adds nothing (idempotent)", (await db.from("battle_points").select("id").eq("request_id", o1)).data?.length === awardCount, awardCount);

  const o2 = await completeOrder(requester, runner, input, "requester -> runner #1");
  after = await floorScores();
  check(`requester's first order +${BATTLE_POINTS.first_order}, runner's next delivery +${BATTLE_POINTS.repeat_delivery}`,
    delta(after, "towle-3") === BATTLE_POINTS.registration + BATTLE_POINTS.referral + BATTLE_POINTS.first_order &&
      delta(after, "towle-5") === BATTLE_POINTS.registration + BATTLE_POINTS.first_delivery + BATTLE_POINTS.repeat_delivery,
    [delta(after, "towle-3"), delta(after, "towle-5")]);
  if (BASE_URL) {
    const lb = await page(requester, "/battle");
    check("Leaderboard shows your floor and invite code", lb.status === 200 && lb.html.includes("Towle Hall Floor 3") && lb.html.includes(refCode) && lb.html.includes("Invite a friend"), lb.status);
    check("the live feed shows the new points by floor, without names", lb.html.includes("First order") && !lb.html.includes("E2E Requester"));
    const pr = await page(requester, "/profile");
    check("Profile shows the Floor Battle floor", pr.status === 200 && pr.html.includes("Towle Hall Floor 3"), pr.status);
    const w = await page(requester, "/wishlist");
    check("the home banner is gone once you've joined", w.status === 200 && !w.html.includes("Floor Battle · Towle Hall"), w.status);
    check("and the Leaderboard tab unlocks", w.html.includes(">Leaderboard<") && !w.html.includes('aria-label="Leaderboard (locked)"'));
    check("the prize is on the board in large text", lb.html.includes("The top floor wins a pizza party"));
    const fw = await page(friend, "/wishlist");
    check("someone who said they're not in Towle has the tab, locked", fw.status === 200 && fw.html.includes('aria-label="Leaderboard (locked)"'), fw.status);
  }

  // Farming cap
  section("9c. The same two people only score together a few times");
  await completeOrder(requester, runner, input, "requester -> runner #2");
  await completeOrder(requester, runner, input, "requester -> runner #3");
  const mid = await floorScores();
  const capped = await completeOrder(requester, runner, input, "requester -> runner #4");
  const capEnd = await floorScores();
  check(`order #${FLOOR_BATTLE.maxScoringOrdersPerPair + 1} between the same two scores nothing`, capEnd.get("towle-3") === mid.get("towle-3") && capEnd.get("towle-5") === mid.get("towle-5"), [mid.get("towle-3"), capEnd.get("towle-3")]);
  check("and has no awards", ((await db.from("battle_points").select("id").eq("request_id", capped)).data ?? []).length === 0);

  // Invite cap
  section("9e. Invites only score twice per person");
  const extraFriends: TestUser[] = [];
  for (const tag of ["friend2", "friend3"]) {
    const f = await makeUser("runner", tag);
    await db.from("profiles").update({ tos_accepted_at: null }).eq("id", f.id);
    must(await battle.joinBattle(f.id, null, refCode), `${tag} signed up with the same invite code`);
    await db.from("profiles").update({ tos_accepted_at: new Date().toISOString() }).eq("id", f.id);
    extraFriends.push(f);
  }
  const preInvites = await floorScores();
  await completeOrder(extraFriends[0], runner, input, "friend2 -> runner");
  check("the 2nd invite scores", (await battle.scoredInvites(requester.id)) === 2);
  const third = await completeOrder(extraFriends[1], runner, input, "friend3 -> runner");
  check(`the 3rd doesn't (max ${FLOOR_BATTLE.maxScoringInvites})`, (await battle.scoredInvites(requester.id)) === 2 && ((await db.from("battle_points").select("id").eq("request_id", third).eq("kind", "referral")).data ?? []).length === 0);
  const postInvites = await floorScores();
  check("Floor 3 got exactly one more invite's points", (postInvites.get("towle-3") ?? 0) - (preInvites.get("towle-3") ?? 0) === BATTLE_POINTS.referral, [preInvites.get("towle-3"), postInvites.get("towle-3")]);
  if (BASE_URL) {
    const lb = await page(requester, "/battle");
    check("the invite card says both invites are used", lb.html.includes("used both invites"));
  }

  // Two orders finishing at the same moment
  section("9f. Two orders scoring at once still give one 'first' bonus");
  const racer = await makeUser("requester", "racer");
  const r1 = await completeOrder(racer, extraFriends[0], input, "racer #1");
  const r2 = await completeOrder(racer, extraFriends[1], input, "racer #2");
  must(await battle.joinBattle(racer.id, "towle-1"), "racer joined Floor 1 after those orders");
  await Promise.all([battle.awardForCompletedOrder(await getReq(r1)), battle.awardForCompletedOrder(await getReq(r2))]);
  const racerAwards = (await awardsFor(racer.id)).filter((a) => !a.voided_at && a.kind !== "registration");
  check("exactly one first order and one repeat", racerAwards.map((a) => a.kind).sort().join() === "first_order,repeat_order", racerAwards.map((a) => a.kind));
  check("worth 150 together", racerAwards.reduce((t, a) => t + a.points, 0) === BATTLE_POINTS.first_order + BATTLE_POINTS.repeat_order);

  // Who can't join, and half-finished sign-ups
  section("9g. Banned users and unfinished sign-ups");
  await db.from("profiles").update({ status: "banned" }).eq("id", extraFriends[1].id);
  check("a banned user can't join", !(await battle.joinBattle(extraFriends[1].id, "towle-2")).ok);
  await db.from("profiles").update({ status: "active" }).eq("id", extraFriends[1].id);
  const membersBefore = (await battle.floorMembers())["towle-2"] ?? 0;
  await db.from("profiles").update({ tos_accepted_at: null }).eq("id", extraFriends[1].id);
  must(await battle.joinBattle(extraFriends[1].id, "towle-2"), "someone mid-sign-up picks Floor 2");
  check("they don't count as joined until sign-up is finished", ((await battle.floorMembers())["towle-2"] ?? 0) === membersBefore);
  check("and get no join points yet", (await awardsFor(extraFriends[1].id)).length === 0);
  await db.from("profiles").update({ tos_accepted_at: new Date().toISOString() }).eq("id", extraFriends[1].id);
  check("finishing sign-up gives the join points", await battle.awardRegistration(extraFriends[1].id));
  check("and counts them on the floor", ((await battle.floorMembers())["towle-2"] ?? 0) === membersBefore + 1);
  const lateCode = await battle.joinBattle(racer.id, "towle-1", fp!.ref_code);
  const { data: racerRef } = await db.from("profiles").select("referred_by").eq("id", racer.id).single();
  check("an invite code is ignored once sign-up is finished", lateCode.ok && racerRef?.referred_by == null, racerRef);

  // Refund takes points back
  section("9d. Refunds and the Dart team");
  const end = await floorScores();
  const boss = await makeUser("runner", "admin");
  await db.from("profiles").update({ is_admin: true }).eq("id", boss.id);
  must(await orders.openDispute(requester.id, o2, "Wrong or missing items", "e2e"), "requester reported order #1");
  const { data: d } = await db.from("disputes").select("id").eq("request_id", o2).eq("status", "open").single();
  must(await orders.resolveDispute(boss.id, d!.id, { outcome: "cancel", banRequester: false, suspendRunner: false, note: "e2e refund" }), "admin refunded it");
  const voided = (await db.from("battle_points").select("voided_at").eq("request_id", o2)).data ?? [];
  check("the refunded order's points are voided, not deleted", voided.length === 2 && voided.every((v) => v.voided_at), voided);
  const afterRefund = await floorScores();
  check("and they come off the board", (afterRefund.get("towle-3") ?? 0) === (end.get("towle-3") ?? 0) - BATTLE_POINTS.first_order, [end.get("towle-3"), afterRefund.get("towle-3")]);

  check("a non-admin can't move people between floors", !(await battle.setBattleFloor(requester.id, runner.id, "towle-6")).ok);
  const runnerTotal = (await battle.myBattlePoints(runner.id)).total;
  must(await battle.setBattleFloor(boss.id, runner.id, "towle-6"), "admin moved the runner to Floor 6");
  const moved = await floorScores();
  check("their points move with them", delta(moved, "towle-6") === runnerTotal && delta(moved, "towle-5") === 0, [delta(moved, "towle-6"), delta(moved, "towle-5")]);
  must(await battle.setBattleFloor(boss.id, runner.id, null), "admin removed the runner from the battle");
  const removed = await floorScores();
  check("removing someone voids all their points", delta(removed, "towle-6") === 0 && (await battle.myBattlePoints(runner.id)).total === 0, delta(removed, "towle-6"));
  const rejoin = await battle.joinBattle(runner.id, "towle-4");
  check("a removed person can't just pick a floor again", !rejoin.ok && /took you out/.test(rejoin.error ?? ""), rejoin);
  const { data: rp2 } = await db.from("profiles").select("battle_floor").eq("id", runner.id).single();
  const removedOrder = await completeOrder(requester, runner, input, "after removal");
  check("and their later deliveries don't score", ((await db.from("battle_points").select("id").eq("request_id", removedOrder).eq("user_id", runner.id)).data ?? []).length === 0, rp2);
  if (BASE_URL) {
    const lr = await page(runner, "/battle");
    check("their Leaderboard is locked and says they were taken out", lr.status === 200 && lr.html.includes("Leaderboard is locked") && lr.html.includes("took you out") && !lr.html.includes("Set my floor"), lr.status);
    check("and the tab is locked again", lr.html.includes('aria-label="Leaderboard (locked)"'));
    const rpf = await page(runner, "/profile");
    check("Profile doesn't offer them a floor", rpf.html.includes("took you out") && !rpf.html.includes("Are you on a competing floor?"));
  }
  if (BASE_URL) {
    const a = await page(boss, "/admin");
    check("team dashboard shows the Floor Battle section", a.status === 200 && a.html.includes("Floor Battle") && a.html.includes("Remove from battle"), a.status);
  }
}

async function cleanup() {
  section("Cleanup");
  await flushAfter().catch(() => {});
  const { requests, users } = created;
  for (const id of requests) {
    const { data: files } = await db.storage.from("proofs").list(id);
    if (files?.length) await db.storage.from("proofs").remove(files.map((f) => `${id}/${f.name}`));
  }
  if (requests.length) {
    for (const t of ["notifications", "ratings", "disputes", "delivery_timeouts"]) await db.from(t).delete().in("request_id", requests);
    await db.from("requests").delete().in("id", requests);
  }
  if (users.length) {
    await db.from("notifications").delete().in("user_id", users);
    await db.from("requests").delete().in("requester_id", users);
  }
  for (const u of users) {
    const { error } = await db.auth.admin.deleteUser(u);
    if (error) console.log(`  could not delete user ${u}: ${error.message}`);
  }
  const { count: left } = await db.from("requests").select("id", { count: "exact", head: true }).in("id", requests.length ? requests : ["00000000-0000-0000-0000-000000000000"]);
  const { count: profilesLeft } = await db.from("profiles").select("id", { count: "exact", head: true }).like("email", `%${RUN_ID}%`);
  console.log(`  removed ${requests.length} orders, their photos and notifications, and ${users.length} test users (${left ?? "?"} orders / ${profilesLeft ?? "?"} profiles left)`);
}

main()
  .catch((e) => {
    failed++;
    console.log(`\n\x1b[31m${e instanceof Error ? e.message : e}\x1b[0m`);
  })
  .finally(async () => {
    try {
      await cleanup();
    } catch (e) {
      console.log(`  CLEANUP FAILED, remove test data with run id ${RUN_ID} by hand: ${e}`);
    }
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  });
