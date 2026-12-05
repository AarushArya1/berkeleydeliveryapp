import clsx from "clsx";
import { getStore, requestStores, storeChoiceOpen, storeNames } from "@/lib/config";
import type { DartRequest } from "@/lib/types";
import { money } from "@/lib/format";
import type { RequestStatus } from "@/lib/types";

/** `more`: how many other stores the order could also be bought at. */
export function StoreAvatar({ storeId, size = 44, more = 0 }: { storeId: string; size?: number; more?: number }) {
  const store = getStore(storeId);
  const letters = (store?.name ?? "?").replace(/[^A-Za-z ]/g, "").split(" ").map((w) => w[0]).join("").slice(0, 2);
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-2xl bg-lime-100 font-extrabold text-lime-900"
      style={{ width: size, height: size, fontSize: size * 0.34 }}
      aria-hidden
    >
      {letters}
      {more > 0 ? (
        <span className="absolute -bottom-1 -right-1 rounded-full bg-ink px-1.5 py-px text-[10px] font-extrabold leading-4 text-lime-300 ring-2 ring-white">+{more}</span>
      ) : null}
    </span>
  );
}

/** Avatar for an order: while several stores are still on the table, shows how many more. */
export function OrderStoreAvatar({ req, size }: { req: DartRequest; size?: number }) {
  const open = storeChoiceOpen(req);
  return <StoreAvatar storeId={req.store} size={size} more={open ? requestStores(req).length - 1 : 0} />;
}

/** Where an order is bought: "Target · Shattuck", or "Target, CVS or Walgreens" while the runner hasn't picked yet. */
export function orderStoreLabel(req: DartRequest) {
  return storeChoiceOpen(req) ? storeNames(requestStores(req)) : storeLabel(req.store);
}

export function storeLabel(storeId: string) {
  const s = getStore(storeId);
  return s ? `${s.name} · ${s.where}` : storeId;
}

type Perspective = "requester" | "runner";

const LABELS: Record<RequestStatus, Record<Perspective, string>> = {
  open: { requester: "Waiting for a runner", runner: "Open" },
  claimed: { requester: "Runner claimed it", runner: "Go buy it" },
  purchased: { requester: "Bought", runner: "Bought" },
  delivering: { requester: "On the way · pay at handoff", runner: "Deliver & get paid" },
  dropped_off: { requester: "Left at your spot · pay now", runner: "Dropped off · awaiting pay" },
  completed: { requester: "Delivered & paid", runner: "Paid" },
  cancelled: { requester: "Cancelled", runner: "Cancelled" },
  expired: { requester: "Closed · nothing owed", runner: "Closed" },
  disputed: { requester: "Under review", runner: "Under review" },
  refunded: { requester: "Closed", runner: "Closed" },
};

const ACTIVE: RequestStatus[] = ["claimed", "purchased", "delivering", "dropped_off"];

export function StatusPill({ status, as }: { status: RequestStatus; as: Perspective }) {
  const tone = ACTIVE.includes(status)
    ? "bg-action-soft text-action-ink"
    : status === "open"
      ? "bg-lime-100 text-lime-900"
      : status === "completed"
        ? "bg-lime-50 text-lime-700"
        : status === "disputed"
          ? "bg-warn-soft text-warn-ink"
          : "bg-zinc-100 text-zinc-600";
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold", tone)}>
      {ACTIVE.includes(status) || status === "open" ? <span className="size-1.5 rounded-full bg-current" /> : null}
      {LABELS[status][as]}
    </span>
  );
}

/** What the requester pays the runner at handoff: items + runner fee. No other fees. */
export function PriceBreakdown({
  itemsCents,
  runnerFeeCents,
  miles,
  estimate = false,
  itemsLabel = "Items, receipt total",
  totalLabel = "You pay your runner",
}: {
  itemsCents: number;
  runnerFeeCents: number;
  miles?: number | null;
  /** Before the receipt is in, the fee is an estimate from the max price. */
  estimate?: boolean;
  itemsLabel?: string;
  totalLabel?: string;
}) {
  const rows = [
    [itemsLabel, itemsCents],
    [`${estimate ? "Runner fee, est." : "Runner fee"}${miles != null ? ` (~${miles} mi)` : ""}`, runnerFeeCents],
  ] as const;
  return (
    <dl className="space-y-1.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between text-muted">
          <dt>{k}</dt>
          <dd className="tabular-nums">{money(v)}</dd>
        </div>
      ))}
      <div className="flex justify-between border-t border-line pt-2 text-base font-bold text-ink">
        <dt>{totalLabel}</dt>
        <dd className="tabular-nums">{money(itemsCents + runnerFeeCents)}</dd>
      </div>
    </dl>
  );
}
