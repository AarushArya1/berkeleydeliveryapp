import { clockTime, shortDate } from "./format";
import type { DartRequest } from "./types";

/** When the order was handed over: the code was entered (or the requester confirmed), or it was left at the spot. */
export function deliveredAt(req: DartRequest): string | null {
  if (req.dropped_off_at) return req.dropped_off_at;
  if (req.completed_at && req.completion_method !== "fallback") return req.completed_at;
  // Auto-completed later: the requester's "I paid" is the closest thing to the handoff time.
  if (req.completed_at) return req.paid_reported_at ?? null;
  return null;
}

/** The milestones an order has reached so far, oldest first. */
export function orderTimes(req: DartRequest): { label: string; iso: string }[] {
  const times: { label: string; iso: string | null }[] = [
    { label: "Requested", iso: req.created_at },
    { label: "Picked up", iso: req.purchased_at },
    { label: "Delivered", iso: deliveredAt(req) },
  ];
  if (req.status === "cancelled") times.push({ label: "Cancelled", iso: req.cancelled_at });
  if (req.status === "expired") times.push({ label: "Closed", iso: req.expires_at });
  return times.filter((t): t is { label: string; iso: string } => Boolean(t.iso));
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" });

/** "3:42 PM", or "Dec 2, 9:10 AM" when it's on a different day than `since`. */
export function timeSince(iso: string, since: string) {
  return day(iso) === day(since) ? clockTime(iso) : shortDate(iso);
}
