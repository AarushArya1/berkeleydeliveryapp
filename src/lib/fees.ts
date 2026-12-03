import { RUNNER_FEE } from "./config";
import { walkingMiles } from "./distances";

/** How far the runner carries the order: store -> drop-off spot, walking, in miles. */
export function deliveryMiles(storeId: string, zone: string) {
  return walkingMiles(storeId, zone) ?? 1;
}

/** What the requester pays the runner on top of the receipt (plan: "Dart decides how much extra"). */
export function runnerFeeCents(maxItemCents: number, miles: number) {
  const f = RUNNER_FEE;
  const raw = f.baseCents + f.perMileCents * miles + f.shareOfItems * maxItemCents;
  const rounded = Math.ceil(raw / f.roundToCents) * f.roundToCents;
  return Math.min(f.maxCents, Math.max(f.minCents, rounded));
}

export function quote(maxItemCents: number, storeId: string, zone: string) {
  const miles = deliveryMiles(storeId, zone);
  return { miles, runnerFeeCents: runnerFeeCents(maxItemCents, miles) };
}
