// Every number the pilot might tune (fees, limits, penalties) lives here.

// What the requester pays the runner on top of the receipt: a simple formula on
// how far the runner carries it (store -> drop-off area) and how much they
// front. Higher-priced orders pay more, since the runner fronts more money.
// Dart takes no fee during the early MVP.
// Typical Telegraph -> dorm run (0.1-0.5 mi, $10-$30): $2.50-$3.50.
export const RUNNER_FEE = {
  baseCents: 150,
  perMileCents: 100, // walking miles, from distances.ts
  shareOfItems: 0.05, // of the max item price
  roundToCents: 25,
  minCents: 250,
  maxCents: 550, // the longest trip (Elmwood -> Safeway, $30) comes to $5.25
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
