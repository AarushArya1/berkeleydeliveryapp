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
import { MAX_CODE_ATTEMPTS } from "@/lib/config";
import { signedPhotoUrl } from "@/lib/storage";
import { money } from "@/lib/format";
import { serializeItems } from "@/lib/items";
import { supabasePublicKey, supabaseUrl } from "@/lib/supabase/env";
import type { DartRequest } from "@/lib/types";
// @ts-expect-error resolved by the esbuild alias in run.mjs
import { flushAfter } from "next/server";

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

async function makeUser(role: "requester" | "runner"): Promise<TestUser> {
  const email = `dart-e2e-${role}-${RUN_ID}@berkeley.edu`;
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
