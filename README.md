# Dart

**The web app is live at dartme.org !**

**Campus errands, run by students.** Verified Berkeley students post what they need to a shared shopping list (the "wishlist"). Students who are already heading to Target, Trader Joe's, Safeway and so on pick up an order, buy it with their own money and drop it off for a small runner fee.

Dart is an early MVP, built to test demand. It's a mobile web app that can be installed to the home screen (needed for push), built on **Next.js 16**, **React 19**, **Supabase** and **Tailwind CSS 4**, and deployed to **Cloudflare Workers** with OpenNext.

> **There are no in-app payments yet.** Runners pay at the store with their own money, and requesters pay them back (receipt total + runner fee) by **Venmo or Zelle at handoff**. Dart never holds money. It tracks who owes what and enforces the consequences when either side breaks the deal. Stripe (card holds, Dart cards for runners, payouts) comes back once its approvals are through.

---

## Contents

- [How it works](#how-it-works)
- [Floor Battle](#floor-battle)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Testing](#testing)
- [Deploying](#deploying)
- [Admin dashboard](#admin-dashboard)
- [Project structure](#project-structure)
- [Tuning the pilot](#tuning-the-pilot)
- [Design decisions](#design-decisions)
- [Roadmap](#roadmap)

---

## How it works

| Step | Requester | Runner |
| --- | --- | --- |
| **Sign up** | @berkeley.edu email code → name, dorm, phone + SMS consent (Venmo/Zelle is asked for with the first request or run) → add to home screen + notifications → ground rules + Terms | Same account. Before the first claim: how running works and the consequences, agree; confirm Venmo/Zelle; set the **most they'll front per order** |
| **Post** | Items, store, max price ($10–$30), drop-off area + spot, open from 1 hr to 6 days. Sees the estimated runner fee and the most they could pay; agrees to pay at handoff | — |
| **Grubhub pickup** | Orders and pays on Grubhub at Golden Bear Cafe, Ladle & Leaf, Monsoon Kitchens or Gateway Cafe, then posts it with the **Grubhub order code** (required). Owes only the runner fee | Sees the code after claiming, picks it up at the counter, uploads a photo of the order instead of a receipt. Fronts nothing |
| **Find** | — | Feed filtered by the stores they're at or going to and by drop-off area (multi-select, defaults to their dorm). **Only orders at or under their max are shown.** The requester's name and exact spot stay hidden until claim |
| **Claim** | Text + push: who claimed it and their ETA. A 4-digit handoff code appears in the app | Picks an ETA (≤ 45 min). Must accept a payment app the requester uses. **The 45-minute window starts** |
| **Buy** | Text + push with the **exact** amount owed and the receipt photo. **Checks the photo against the total:** *Matches* → pay; *Doesn't match* → report (goes to the team) | Pays with their own money, then **uploads the receipt photo and its total**. The final fee is computed from that real price. Items photo optional |
| **Handoff** | Sees the amount owed and the runner's Venmo (one-tap link to their Venmo, amount copied) or Zelle (copy), pays, taps **I paid**, gives the code | Enters the code once paid → done ("I got paid" if there's no code). Or **didn't pay** → requester is suspended, then banned after 24 hrs |
| **No-show** | Still owes the full amount | Leaves it at the spot with a photo, or keeps it and returns it with the receipt |
| **After** | Rates the runner; can report a problem within 24 hrs | Rates the requester |

The order state machine (claims, cancellations, reports, penalties) is in `src/lib/orders.ts`. The wording users agree to is in `src/lib/legal.ts`.

## Floor Battle

The launch campaign: floors in a building compete for points, and the top floor of each building wins a pizza party. Each building has its own leaderboard (**Leaderboard** tab, `/battle`).

- **Joining.** Sign-up asks "are you in the Floor Battle?" right after *About you* (Towle Hall Ground, Floor 1–6, or "I don't live in Towle Hall"), with an optional invite code. People who signed up earlier see a banner on their list and can join from the Leaderboard tab. A floor is locked in once picked; the Dart team can move or remove people on `/admin`.
- **Points** (`BATTLE_POINTS`): +10 joining (counted once sign-up is finished), +100 first completed order, +150 first completed delivery, +50 / +75 for each one after, +100 to the inviter's floor when someone who signed up with their code completes their first order or delivery.
- **Fair play.** Only the server writes points (`src/lib/battle.ts`), each award has a unique key so nothing scores twice, and a refunded or cancelled order's points are voided (kept for the audit, off the board). The same two people score together on at most `maxScoringOrdersPerPair` orders. Inviting your own order partner doesn't count. The board shows floors, never individuals.
- **Invites.** Everyone in the battle gets a 6-character code and a link (`/?ref=CODE`) to share. The link pre-fills the code at sign-up; on iPhone the home-screen app doesn't share Safari's cookies, so people can also type it.
- **Dates.** `FLOOR_BATTLE.startsAt` / `endsAt` in `src/lib/config.ts`. Before the start there are no order points and the board counts down to kickoff; while it's live it counts down to the end (or says *Live now* if there's no end date); after the end the standings are final. To add a building, add it to `FLOOR_BATTLE.buildings`.

## Tech stack

| Layer | What |
| --- | --- |
| Framework | Next.js 16 (App Router, server actions, `src/proxy.ts` for session refresh), React 19, TypeScript |
| Styling | Tailwind CSS 4 (via `@tailwindcss/turbopack`), `lucide-react` icons |
| Data & auth | Supabase: Postgres with Row Level Security, email OTP auth, Storage for receipt/drop-off photos, Realtime for live order updates |
| Notifications | Web Push (`web-push` + `public/sw.js`), SMS via Twilio (optional) |
| Hosting | Cloudflare Workers via `@opennextjs/cloudflare` (`wrangler.jsonc`). Also runs on Vercel (`vercel.json`) |

> **Note for contributors (human or AI):** Next.js 16 has breaking changes from earlier versions. See `AGENTS.md` and the docs bundled in `node_modules/next/dist/docs/` before changing framework-level code.

## Getting started

### Prerequisites

- Node.js 20+
- A [Supabase](https://supabase.com) project (the free tier is fine)

### 1. Install

```bash
npm install
cp .env.example .env.local
```

Fill in `.env.local` with your Supabase URL, publishable key and secret key (Project Settings → API). See [Environment variables](#environment-variables).

### 2. Set up the database

In the Supabase dashboard → **SQL Editor**, run each file in `supabase/migrations/` **in order**:

| Migration | What it does |
| --- | --- |
| `0001_init.sql` | Schema, RLS (users can only read; the server writes), storage bucket |
| `0002_runner_card.sql` | One Dart card per runner (for the future Stripe flow) |
| `0003_multi_order_card.sql` | Several open orders on one runner card |
| `0004_venmo_zelle.sql` | Switches payment to Venmo/Zelle at handoff |
| `0005_handoff_code.sql` | Brings back the 4-digit handoff code |
| `0006_receipt_first.sql` | Receipt photo + total first; final fee computed from the receipt |
| `0007_grubhub_pickup.sql` | Grubhub pickups from campus dining: private pickup code, $0 max price for prepaid orders |
| `0008_floor_battle.sql` | Floor Battle: floor, invite code and inviter on profiles; the `battle_points` ledger |
| `0009_multi_store.sql` | `store_options` on requests: "any of these stores" orders (the runner picks one when claiming) |

(Or link the project and run `supabase db push` with the Supabase CLI.)

### 3. Configure Supabase Auth

1. **Show the code in emails.** Authentication → Emails: edit both the *Magic Link* and *Confirm signup* templates (first-time users get the second one) so they include the one-time code. Users type the code into the app:
   ```html
   <h2>Your Dart code</h2>
   <p>Enter this code to sign in: <strong>{{ .Token }}</strong></p>
   ```
2. **Site URL.** Authentication → URL Configuration: set it to your deployed URL.
3. **Custom SMTP (before the pilot).** Supabase's built-in email only sends a few messages per hour. Under Authentication → Emails → SMTP Settings, connect Resend, Postmark or similar.

### 4. Run it

```bash
npm run dev
```

Open http://localhost:3000. If the Supabase variables are missing you'll land on `/setup`, which links back to this checklist.

Everything except push and home-screen install works locally. Those two need HTTPS, so test them on a deployed URL. On a laptop, onboarding lets you skip the home-screen step.

### 5. Make yourself an admin

Sign up once, then run in the SQL Editor:

```sql
update profiles set is_admin = true where email = 'you@berkeley.edu';
```

## Environment variables

Copy `.env.example` to `.env.local`. Every variable is read at request time. Locally, use the `NEXT_PUBLIC_*` names. On Cloudflare, use the plain names (see [Deploying](#deploying)). The code accepts either.

| Local (`.env.local`) | Cloudflare runtime | Needed for |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `SUPABASE_URL` | Everything (a trailing `/rest/v1/` is trimmed) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or `…_ANON_KEY`) | `SUPABASE_PUBLISHABLE_KEY` (or `SUPABASE_ANON_KEY`) | Everything |
| `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`) | same | Every signed-in page and action. **Server only, never expose it** |
| `NEXT_PUBLIC_APP_URL` | `APP_URL` | Links in notifications, e.g. `https://your-domain` |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | `VAPID_PUBLIC_KEY` | Web push |
| `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | same | Web push |
| `CRON_SECRET` | same | Protects `/api/cron` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | same | SMS (optional). If they aren't set, texts are only logged to `/admin` |

Generate VAPID keys with:

```bash
npx web-push generate-vapid-keys
```

If the public values (Supabase URL and publishable key, VAPID public key) weren't baked in at build time, the browser fetches them from `/api/public-env`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm run build` / `npm start` | Production build / serve (Node) |
| `npm run lint` | ESLint |
| `npm run test:e2e` | End-to-end order pipeline test (see below) |
| `npm run preview` | Build for Cloudflare and preview locally in the Workers runtime |
| `npm run deploy` | Build and deploy to Cloudflare Workers |
| `npm run upload` | Build and upload a new Worker version without promoting it |

## Testing

```bash
npm run test:e2e
# also load the real pages as each user, against a running dev server:
E2E_BASE_URL=http://localhost:3000 npm run test:e2e
```

`scripts/e2e/pipeline.ts` drives a complete order through the **real** state machine in `src/lib/orders.ts` (the same functions the server actions call):

1. A requester posts to the wishlist
2. A runner claims it
3. The runner uploads the receipt
4. Handoff with the 4-digit code
5. Ratings and the finished order
6. Too many wrong codes lock the code

Each step's data is read back as that signed-in user, so Row Level Security is tested too. `scripts/e2e/run.mjs` bundles the test with esbuild, swapping Next-only imports for the small shims in `scripts/e2e/shims/`, and runs it with `.env.local` loaded.

> ⚠️ The test runs against **the Supabase project in `.env.local`**. It creates throwaway `dart-e2e-*@berkeley.edu` users and orders, then deletes them at the end, even if a step fails. Point it at a dev project, not production.

## Deploying

### Cloudflare Workers (primary)

```bash
npx wrangler login
npm run deploy
```

Next.js bakes `NEXT_PUBLIC_*` values in at **build** time, so on a Worker set the **plain names** (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `VAPID_PUBLIC_KEY`, `APP_URL`, …) at runtime under Worker → Settings → Variables and Secrets. Add them as **Secrets**: plain variables set in the dashboard are overwritten by the next deploy unless they're also in `wrangler.jsonc`.

`next.config.ts` deliberately leaves `cacheComponents` / partial prefetching off. They depend on Node timer behavior that the Workers runtime doesn't have, and pages that use them return a 500 there.

### Vercel

Import the repo and add the env vars (the `NEXT_PUBLIC_*` names work here). `vercel.json` calls `/api/cron` every 10 minutes.

### Background jobs (`/api/cron`)

`runMaintenance()` expires old requests, enforces the 45-minute delivery window, auto-completes orders the requester marked paid, and bans users reported as unpaid. Page loads already run it lazily (at most every 30 s), so the app works without a scheduler. A scheduler just keeps things on time when traffic is quiet. On Cloudflare (where `vercel.json` doesn't apply), any external scheduler works:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://your-domain/api/cron
```

## Admin dashboard

Team members with `profiles.is_admin = true` get **`/admin`**:

- Pilot metrics: claim rate, time to claim, repeat users, average fee, money owed to runners
- Unclaimed orders, for the backup runner
- Unpaid / problem reports, and orders past the 45-minute window
- Suspending and banning users
- An outbox of every text and push sent

Access control: signed-out visitors are sent to `/login` by the proxy, and non-admins get a plain 404 from `src/app/admin/layout.tsx`. Every admin action checks again on the server, and RLS gives users no way to write `is_admin`.

## Project structure

```
supabase/migrations/            schema + RLS, applied in order (0001 … 0008)
src/proxy.ts                    refreshes the Supabase session on every request
src/lib/
  config.ts                     stores, drop-off spots, fee formula, limits, penalties, restricted items
  orders.ts                     the order state machine (every write) + runMaintenance
  fees.ts                       runner fee + store → drop-off distance
  items.ts                      shopping-list rows: autofill suggestions, list parsing, stored "2 × Soda can" format
  pay.ts                        Venmo/Zelle links and helpers
  notify.ts                     SMS (Twilio) + web push, logged to `notifications`
  auth.ts                       getViewer() and session helpers
  storage.ts                    receipt / drop-off photo upload + signed URLs
  legal.ts                      Terms and the agreements shown in onboarding
  supabase/                     browser, server, admin (secret-key) and proxy clients; env parsing
src/app/
  actions.ts                    server actions the UI calls
  login/, onboarding/           email-code sign-in and first-run flow
  (app)/wishlist/               requester: my requests, post a new one
  (app)/run/                    runner: feed, setup, my runs
  (app)/orders/[id]/            order page (requester / runner / prospective-runner views)
  (app)/profile/                profile, payment apps, notifications
  admin/                        team dashboard
  api/cron/, api/public-env/    background jobs; runtime public config for the browser
  terms/, setup/                Terms of Service; "connect Supabase" screen
src/components/                 shared UI (order timeline, countdowns, photo capture, install guide…)
public/sw.js                    service worker for push
scripts/e2e/                    end-to-end pipeline test
```

## Tuning the pilot

Every number the pilot might change is in `src/lib/config.ts`:

| Setting | Current value |
| --- | --- |
| `RUNNER_FEE` | $2 + 50¢/walking mile + 2% of max price, rounded up to 25¢, clamped to $2.50–$3.50 |
| `LIMITS` | Orders $10–$30 in items |
| `RUNNER_BUDGET` | Runner's per-order max, $10–$30 in $5 steps (default $30) |
| `DELIVERY_WINDOW_MINUTES` | 45 (warning push at 10 min left) |
| `UNPAID_BAN_HOURS` / `AUTO_COMPLETE_HOURS` / `DISPUTE_WINDOW_HOURS` | 24 / 24 / 24 |
| `MAX_CODE_ATTEMPTS` | 5 wrong handoff codes, then the runner uses "I got paid" |
| `STORES`, `DROPOFF_GROUPS` | Launch stores and drop-off spots (walking distances between them are in `src/lib/distances.ts`) |
| `DURATIONS` | How long a request stays open: 1 hr to 6 days |
| `RESTRICTED_WORDS` | Keyword screen for alcohol, tobacco/nicotine, Rx, cannabis, lottery |
| `FLOOR_BATTLE`, `BATTLE_POINTS` | Floor Battle buildings and floors, dates, prize, the per-pair cap, and points per action |

## Design decisions

- **Email code, not magic link.** On iPhone a magic link opens Safari, which doesn't share a login with the home-screen app.
- **Pay at handoff; the runner fronts the money.** The requester pays the receipt total (never more than their max) plus the runner fee directly to the runner, then gives the 4-digit code. When the runner enters the code, payment and handoff are confirmed and the order completes. If there's no code (dropped off, or cancelled after purchase), the runner taps "I got paid". If the requester says they paid and the runner doesn't respond within 24 hrs, the order completes on its own.
- **Runner fee = distance + price.** Distance is store → drop-off area (straight line × 1.3 for walking). Pricier orders pay more because the runner fronts more. At posting the fee is an **estimate** based on the max price (shown as "~$X"). The **final** fee is computed from the receipt total.
- **Receipt first, checked by the requester.** There's no OCR or AI, which keeps it free. The runner uploads the receipt photo and types its total, and the requester confirms it matches before the pay buttons appear. "Doesn't match" opens a report for the team. Entering the handoff code also counts as accepting the receipt.
- **Runner max per order.** Orders above a runner's max are hidden from their feed and can't be claimed.
- **Payment apps must match.** A runner can only claim an order if they accept Venmo or Zelle and the requester uses that app.
- **Consequences, no strike system.** Requester doesn't pay (including cancelling after the runner bought it): suspended as soon as the runner reports it, and banned after 24 hrs unless they pay. No-show: still owes. Runner doesn't buy in time: the order goes back on the list. Runner is late: the requester can cancel and owe nothing. Overcharging or not delivering: reported, and the team can suspend or ban. Every account is a verified @berkeley.edu email, and users are told they can be reported to the Dart team and UC Berkeley.
- **Runners can release an order before buying.** It goes back on the list, so an order can't get stuck if a runner backs out.
- **"Nearby" = the launch area.** v1 has no location tracking. Every verified member sees open requests in the launch area, with only the drop-off area shown until claim.
- **45-minute delivery window**, counted from the claim. Runners see it before claiming, as a live countdown, and as a push at 10 minutes left. Not bought in time: back on the list. Bought but late: both sides get a push, the requester may cancel and owe nothing, and `/admin` flags it "Past 45 min".

## Roadmap

| What | Now | Later |
| --- | --- | --- |
| Payments | Venmo/Zelle between users (`src/lib/pay.ts`, `PayCard` in `requester-view.tsx`) | Stripe: card hold at posting, Dart virtual card for runners, Connect payouts |
| Dart's fee | None during the MVP | Add with Stripe |
| Runner fee | Fixed formula in `RUNNER_FEE` | Tune from pilot data |
| SMS | Twilio wired up in `src/lib/notify.ts`. Until 10DLC is approved, texts are logged to `/admin` | Turn on once approved |
| Launch area | `STORES`, `DROPOFF_GROUPS`, `DORMS` in `src/lib/config.ts` | Expand beyond the first dorm cluster |
| Terms of Service | `src/app/terms/page.tsx`, `src/lib/legal.ts` | Lawyer-reviewed version |
