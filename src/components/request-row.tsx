import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { money, shortDate } from "@/lib/format";
import { orderTimes, timeSince } from "@/lib/order-times";
import { owesRunner } from "@/lib/pay";
import { itemsInline } from "@/lib/items";
import type { DartRequest } from "@/lib/types";
import { OrderStoreAvatar, StatusPill, orderStoreLabel } from "./order-bits";
import { ClockTime, TimeLeft } from "./time-left";
import { Card } from "./ui";

/** One order in a list, from the requester's or runner's point of view. */
export function RequestRow({ req, as }: { req: DartRequest; as: "requester" | "runner" }) {
  let meta: React.ReactNode;
  if (req.status === "open") meta = <>{req.max_price_cents ? `Up to ${money(req.max_price_cents)}` : "Grubhub pickup"} · closes in <TimeLeft iso={req.expires_at} /></>;
  else if (as === "runner" && req.deliver_by && ["claimed", "purchased", "delivering"].includes(req.status))
    meta = <>Deliver by <ClockTime iso={req.deliver_by} /></>;
  else if (req.status === "claimed" && req.eta_at) meta = <>Arriving ~<ClockTime iso={req.eta_at} /></>;
  else if (owesRunner(req)) meta = as === "requester" ? <>You owe {money(req.charged_cents)}</> : <>Owed {money(req.charged_cents)}</>;
  else if (req.completed_at && req.charged_cents != null && as === "requester") meta = <>Paid {money(req.charged_cents)}</>;
  else if (as === "runner" && req.status === "completed") meta = <>Earned {money(req.runner_fee_cents)}</>;
  else meta = orderStoreLabel(req);

  // Everything after "Requested" is shown as a time on the same day as the request.
  const [requested, ...later] = orderTimes(req);

  return (
    <Link href={`/orders/${req.id}`} className="block">
      <Card className="flex items-center gap-3.5 p-4 transition-colors active:bg-lime-25">
        <OrderStoreAvatar req={req} />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-1 font-bold text-ink">{itemsInline(req.items)}</p>
          <p className="mt-0.5 truncate text-sm text-muted">{meta}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted" suppressHydrationWarning>
            {requested.label} <span className="font-semibold text-ink/80">{shortDate(requested.iso)}</span>
            {later.map((t) => (
              <span key={t.label}>
                {" · "}
                {t.label} {timeSince(t.iso, requested.iso)}
              </span>
            ))}
          </p>
          <div className="mt-2">
            <StatusPill status={req.status} as={as} />
          </div>
        </div>
        <ChevronRight className="size-5 shrink-0 text-muted/60" />
      </Card>
    </Link>
  );
}
