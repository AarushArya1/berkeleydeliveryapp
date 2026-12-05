// Every number the pilot might tune (fees, limits, penalties) lives here.

// What the requester pays the runner on top of the receipt: a simple formula on
// how far the runner carries it (store -> drop-off area) and how much they
// front. Higher-priced orders pay more, since the runner fronts more money.
// Dart takes no fee during the early MVP.
// Typical Telegraph -> dorm run (0.1-0.5 mi, $10-$30): $2.50-$3.50.
export const RUNNER_FEE = {
  baseCents: 200,
  perMileCents: 50, // walking miles, from distances.ts
  shareOfItems: 0.02, // of the max item price
  roundToCents: 25,
  minCents: 250,
  maxCents: 350, // every order lands between $2.50 and $3.50
};

export const LIMITS = {
  minOrderCents: 1000, // $10 minimum in items
  launchMaxCents: 3000, // $30 cap at launch: the most a runner fronts for one order
};

// The most a runner is willing to pay up front for one order. They only see
// (and can claim) orders at or under it. Set at runner setup, changeable any time.
export const RUNNER_BUDGET = { minCents: 1000, maxCents: LIMITS.launchMaxCents, stepCents: 500, defaultCents: LIMITS.launchMaxCents };

export function runnerBudgetCents(profile: { runner_budget_cents: number | null }) {
  return profile.runner_budget_cents ?? RUNNER_BUDGET.defaultCents;
}

// Breaking the deal (see the Terms):
export const UNPAID_BAN_HOURS = 24; // reported unpaid and still not paid: banned
export const AUTO_COMPLETE_HOURS = 24; // requester says they paid, runner never answers: completed
export const MAX_CODE_ATTEMPTS = 5; // wrong handoff codes before the runner has to use "I got paid"
export const DISPUTE_WINDOW_HOURS = 24; // requester can report a problem this long after completion

// The first this-many people to finish signing up are founding members (welcome screen at the end of sign-up).
export const FOUNDING_MEMBERS = 200;

export type PayMethod = "venmo" | "zelle";
export const PAY_METHOD_LABEL: Record<PayMethod, string> = { venmo: "Venmo", zelle: "Zelle" };

// Launch stores and drop-off areas. Walking distances between them (for the fee) are in distances.ts.
export type Store = {
  id: string;
  name: string;
  where: string;
  /** Campus dining: the requester orders and pays on Grubhub, the runner picks it up with their code. */
  grubhub?: boolean;
};

export const STORES: Store[] = [
  { id: "target-shattuck", name: "Target", where: "Shattuck" },
  { id: "trader-joes-shattuck", name: "Trader Joe's", where: "Shattuck" },
  { id: "walgreens-telegraph", name: "Walgreens", where: "Telegraph" },
  { id: "safeway-shattuck", name: "Safeway", where: "Shattuck" },
  { id: "bear-market-cafe3", name: "Bear Market", where: "Cafe 3" },
  { id: "cvs-telegraph", name: "CVS", where: "Telegraph" },
  // Campus dining, ordered on Grubhub (Ladle & Leaf and Monsoon are in the MLK Student Union, 2495 Bancroft).
  { id: "golden-bear-cafe", name: "Golden Bear Cafe", where: "Sproul Plaza", grubhub: true },
  { id: "ladle-and-leaf", name: "Ladle & Leaf", where: "MLK Student Union", grubhub: true },
  { id: "monsoon-kitchens", name: "Monsoon Kitchens", where: "MLK Student Union", grubhub: true },
  // In the Bakar Gateway Building (College of Computing, Data Science, and Society), Hearst Ave & Arch St.
  { id: "gateway-cafe", name: "Gateway Cafe", where: "Hearst & Arch", grubhub: true },
];

/** Stores the runner shops at with their own money. */
export const SHOP_STORES = STORES.filter((s) => !s.grubhub);
/** Campus dining spots: prepaid Grubhub orders the runner picks up. */
export const GRUBHUB_STORES = STORES.filter((s) => s.grubhub);

export function isGrubhub(storeId: string) {
  return Boolean(getStore(storeId)?.grubhub);
}

/** A Grubhub order number or pickup code, as typed. */
export function normalizeGrubhubCode(code: string) {
  return code.replace(/\s+/g, " ").trim();
}
export const GRUBHUB_CODE = { minLength: 3, maxLength: 40 };

export function getStore(id: string): Store | undefined {
  return STORES.find((s) => s.id === id);
}

/** The stores an order can be bought at: one, or any of several the requester listed. */
export function requestStores(req: { store: string; store_options?: string[] | null }): string[] {
  return req.store_options?.length ? req.store_options : [req.store];
}

/** True while no runner has picked one of several stores yet. */
export function storeChoiceOpen(req: { store: string; status: string; store_options?: string[] | null }) {
  return req.status === "open" && (req.store_options?.length ?? 0) > 1;
}

/** "Target", "Target or CVS", "Target, Walgreens or CVS". */
export function storeNames(ids: string[]) {
  const names = ids.map((id) => getStore(id)?.name ?? id);
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}

// Drop-off locations, grouped for the pickers.
type Spot = { name: string };

export const DROPOFF_GROUPS: { name: string; spots: Spot[] }[] = [
  {
    name: "Residence halls",
    spots: [
      { name: "Unit 1" },
      { name: "Unit 2" },
      { name: "Unit 3" },
      { name: "Blackwell Hall" },
      { name: "Martinez Commons" },
      { name: "Anchor House" },
      { name: "Foothill" },
      { name: "Stern Hall" },
      { name: "Bowles Hall" },
      { name: "Clark Kerr" },
    ],
  },
  {
    name: "Apartments & neighborhoods",
    spots: [
      { name: "Southside apartments" },
      { name: "Northside apartments" },
      { name: "Downtown apartments" },
      { name: "Elmwood / Clark Kerr area" },
    ],
  },
  {
    name: "Campus spots",
    spots: [
      { name: "Sproul Plaza" },
      { name: "MLK Student Union" },
      { name: "Moffitt Library" },
      { name: "Doe Library" },
      { name: "Memorial Glade" },
      { name: "Crossroads" },
      { name: "Cafe 3" },
    ],
  },
];

/** Every drop-off location, in picker order. */
export const LAUNCH_ZONES = DROPOFF_GROUPS.flatMap((g) => g.spots.map((s) => s.name));

// "Where you live", asked at sign-up: the halls and apartment areas above,
// plus a catch-all. It becomes the default drop-off when it's one of them.
export const DORMS = [...DROPOFF_GROUPS[0].spots, ...DROPOFF_GROUPS[1].spots].map((s) => s.name).concat("Off-campus");

export const DURATIONS = [
  { label: "1 hr", hours: 1 },
  { label: "2 hrs", hours: 2 },
  { label: "3 hrs", hours: 3 },
  { label: "6 hrs", hours: 6 },
  { label: "12 hrs", hours: 12 },
  { label: "1 day", hours: 24 },
  { label: "2 days", hours: 48 },
  { label: "3 days", hours: 72 },
  { label: "6 days", hours: 144 },
];
export const MAX_DURATION_HOURS = 144; // plan: requests last 6 days at most

// The clock starts the moment a runner claims (accepts) an order: they have this long to buy and hand off the order.
// Not bought in time: the claim is released back to the shopping list.
// Bought but late: both sides are notified and the team sees it on /admin.
export const DELIVERY_WINDOW_MINUTES = 45;
export const DELIVERY_WARNING_MINUTES = 10; // "10 minutes left" push

// ETAs must fit inside the delivery window.
export const ETA_OPTIONS = [
  { label: "15 min", minutes: 15 },
  { label: "25 min", minutes: 25 },
  { label: "35 min", minutes: 35 },
  { label: "45 min", minutes: 45 },
];

// Restricted items (plan section 2). A keyword screen plus a required checkbox;
// photo review catches the rest.
const RESTRICTED_WORDS = [
  "alcohol", "beer", "beers", "wine", "wines", "vodka", "tequila", "whiskey", "whisky", "rum",
  "gin", "liquor", "seltzer", "white claw", "hard cider", "champagne", "soju",
  "tobacco", "cigarette", "cigarettes", "cigar", "cigars", "cigarillo", "juul", "vape", "vapes",
  "vaping", "nicotine", "zyn", "zyns", "chew", "snus", "puff bar", "elf bar",
  "prescription", "rx", "adderall", "xanax", "oxy", "oxycodone",
  "cbd", "thc", "weed", "cannabis", "marijuana", "edible", "edibles", "kratom",
  "lottery", "scratcher", "scratchers", "21+", "18+",
];
const RESTRICTED_RE = new RegExp(
  `(^|[^a-z0-9])(${RESTRICTED_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?=$|[^a-z0-9])`,
  "i",
);

export function findRestricted(text: string): string | null {
  const m = text.match(RESTRICTED_RE);
  return m ? m[2] : null;
}

// ---------------------------------------------------------------------------
// Floor Battle: floors in each building compete for points; the top floor of
// each building wins a pizza party. Each building has its own leaderboard.
// To add a building, add it here with its floors (ids must never change once
// people have joined: points are stored against them).
// ---------------------------------------------------------------------------

export type BattleFloor = { id: string; label: string; short: string };
/** `dorm`: the "Where you live" answer people in this building should have (the dashboard flags anyone else). */
export type BattleBuilding = { id: string; name: string; dorm?: string; floors: BattleFloor[] };

export const FLOOR_BATTLE = {
  name: "Floor Battle",
  prize: "pizza party",
  // ISO dates with a timezone, e.g. "2027-01-20T09:00:00-08:00".
  // startsAt: no order/delivery points before it (joining still counts). null = live now.
  // endsAt: nothing after it counts and the winners are final. null = no end date yet.
  startsAt: null as string | null,
  endsAt: null as string | null,
  // The same two people only score together on this many orders, so friends can't farm points.
  maxScoringOrdersPerPair: 3,
  // Invites only score this many times per person, so recruiting can't replace actually ordering and running.
  maxScoringInvites: 2,
  buildings: [
    {
      id: "towle",
      name: "Towle Hall",
      dorm: "Unit 2",
      floors: [
        { id: "towle-g", label: "Ground", short: "G" },
        ...[1, 2, 3, 4, 5, 6].map((n) => ({ id: `towle-${n}`, label: `Floor ${n}`, short: String(n) })),
      ],
    },
  ] as BattleBuilding[],
};

export const BATTLE_POINTS = {
  registration: 10,
  first_order: 100,
  first_delivery: 150,
  repeat_order: 50,
  repeat_delivery: 75,
  referral: 100,
} as const;
export type BattlePointKind = keyof typeof BATTLE_POINTS;

/** Stored in profiles.battle_floor when the Dart team takes someone out: they can't rejoin. */
export const BATTLE_REMOVED = "removed";

export function battleFloor(id: string | null | undefined) {
  if (!id) return null;
  for (const b of FLOOR_BATTLE.buildings) {
    const f = b.floors.find((x) => x.id === id);
    if (f) return { ...f, building: b, name: `${b.name} ${f.label}` };
  }
  return null;
}

/** "upcoming" before startsAt, "live" during, "over" after endsAt. */
export function battlePhase(now = Date.now()): "upcoming" | "live" | "over" {
  if (FLOOR_BATTLE.startsAt && now < Date.parse(FLOOR_BATTLE.startsAt)) return "upcoming";
  if (FLOOR_BATTLE.endsAt && now >= Date.parse(FLOOR_BATTLE.endsAt)) return "over";
  return "live";
}
