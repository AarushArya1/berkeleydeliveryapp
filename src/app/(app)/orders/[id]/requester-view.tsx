"use client";

import { useState } from "react";
import { CheckCircle2, CircleSlash, Copy, HandCoins, Hourglass, PackageCheck, ShieldAlert, Sparkles } from "lucide-react";
import { cancelRequest, confirmReceipt, openDispute, reportPaid } from "@/app/actions";
import { NotifyPrompt } from "@/components/notify-prompt";
import { PriceBreakdown, StatusPill } from "@/components/order-bits";
import { RateForm, StarsShown } from "@/components/stars";
import { Timeline } from "@/components/timeline";
import { ClockTime, TimeLeft } from "@/components/time-left";
import { Button, Card, Chip, ErrorText, Notice, Textarea } from "@/components/ui";
import { PAY_METHOD_LABEL, UNPAID_BAN_HOURS, isGrubhub, type PayMethod } from "@/lib/config";
import { firstName, money } from "@/lib/format";
import { formatZelle, owesRunner, venmoAmount, venmoProfileUrl } from "@/lib/pay";
import type { DartRequest, Dispute } from "@/lib/types";
import { BackLink, ConfirmButton, ItemsCard, OrderHeader, PersonRow, PhotoCard, useAction } from "./bits";
import type { Counterpart } from "./page";

type Props = {
  req: DartRequest;
  spot: string | null;
  grubhubCode: string | null;
  counterpart: Counterpart;
  itemsPhoto: string | null;
  dropoffPhoto: string | null;
  dispute: Dispute | null;
  openReport: Dispute | null;
  myRating: number | null;
  receiptPhoto: string | null;
  /** 4-digit handoff code: given to the runner after paying. */
  code: string | null;
  posted: boolean;
  canDispute: boolean;
};

const DISPUTE_REASONS = ["Receipt doesn't match", "Wrong or missing items", "Items damaged", "Asked for more than the receipt", "Runner never showed up", "Other"];

export function RequesterView(p: Props) {
  const { req } = p;
  const runner = firstName(p.counterpart?.name);
  const owes = owesRunner(req);
  const unpaidReport = req.status === "disputed" && p.dispute?.kind === "unpaid";

  return (
    <div className="space-y-4 px-4 pb-8 pt-4">
      <div className="flex items-center justify-between">
        <BackLink href="/wishlist" label="Shopping list" />
        <StatusPill status={req.status} as="requester" />
      </div>

      {["open", "claimed"].includes(req.status) ? <NotifyPrompt posted={p.posted && req.status === "open"} /> : null}

      <OrderHeader req={req} />
      {req.status !== "cancelled" && req.status !== "expired" ? (
        <Card className="px-2 py-4">
          <Timeline req={req} />
        </Card>
      ) : null}

      {unpaidReport ? (
        <Notice tone="warn">
          <b>{runner} reported that you haven&apos;t paid.</b> Your account is suspended. Pay {money(req.charged_cents)} within{" "}
          {UNPAID_BAN_HOURS} hours of the report or your account will be banned and Dart will help {runner} recover the money.
        </Notice>
      ) : (
        <StatusHero {...p} runner={runner} />
      )}

      {p.openReport ? (
        <Notice tone="warn">
          <span className="flex gap-2.5">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" />
            <span>
              <b>You reported: {p.openReport.reason.toLowerCase()}.</b>{" "}
              {owes && !req.receipt_confirmed_at ? "Your receipt is with the Dart team. They'll" : "The Dart team will"} review it and
              contact you both.
              {["claimed", "delivering", "dropped_off"].includes(req.status)
                ? ` Your order continues as usual: when you get your items, pay ${runner} and give them your code.`
                : ""}
              {owes && !req.receipt_confirmed_at ? " If they find a mistake, they'll sort out the difference." : ""}
            </span>
          </span>
        </Notice>
      ) : null}

      {owes && p.counterpart ? <PayCard req={req} runner={p.counterpart} receiptPhoto={p.receiptPhoto} problemReported={Boolean(p.openReport)} /> : null}

      {p.code && ["claimed", "delivering"].includes(req.status) ? (
        <Card className="bg-lime-50 p-5 text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-lime-700">Your handoff code</p>
          <p className="mt-2 font-mono text-5xl font-extrabold tracking-[0.3em] text-ink">{p.code}</p>
          <p className="mt-2 text-sm text-muted">
            {req.status === "claimed" ? "At handoff, pay first, then give this to " : "Pay first, then give this to "}
            {runner}. It confirms you got your items and paid.
          </p>
        </Card>
      ) : null}

      {p.counterpart ? (
        <Card className="p-4">
          <PersonRow
            label="Your runner"
            person={p.counterpart}
            extra={req.eta_at && ["claimed", "delivering"].includes(req.status) ? (
              <p className="text-xs text-muted">
                ETA ~<ClockTime iso={req.eta_at} />
              </p>
            ) : null}
          />
        </Card>
      ) : null}

      <PhotoCard src={p.dropoffPhoto} caption="Left at your drop-off spot" />
      {req.receipt_confirmed_at || !owes || p.openReport ? (
        <PhotoCard src={p.receiptPhoto} caption={isGrubhub(req.store) ? "Your order, picked up" : `Receipt · ${money(req.purchase_cents)}`} />
      ) : null}
      <PhotoCard src={p.itemsPhoto} caption="Your items" />
      <ItemsCard req={req} spot={p.spot} showSpot grubhubCode={p.grubhubCode} />

      {req.charged_cents == null && ["open", "claimed"].includes(req.status) && isGrubhub(req.store) ? (
        <Card className="space-y-3 p-4">
          <p className="font-bold">What you&apos;ll pay at handoff</p>
          <PriceBreakdown itemsCents={0} runnerFeeCents={req.runner_fee_cents} miles={req.distance_miles} itemsLabel="Food, paid on Grubhub" totalLabel="Runner fee" />
          <p className="text-xs text-muted">Your food is already paid for. You only pay your runner their fee, by Venmo or Zelle at handoff.</p>
        </Card>
      ) : req.charged_cents == null && ["open", "claimed"].includes(req.status) ? (
        <Card className="space-y-3 p-4">
          <p className="font-bold">What you&apos;ll pay at handoff</p>
          <PriceBreakdown
            itemsCents={req.max_price_cents}
            runnerFeeCents={req.runner_fee_cents}
            miles={req.distance_miles}
            estimate
            itemsLabel="Items (at most)"
            totalLabel="At most"
          />
          <p className="text-xs text-muted">
            Right after buying, your runner sends you a photo of the receipt and its total. The fee is then set from the real price, so
            it&apos;s usually a little lower. You check the receipt, then pay by Venmo or Zelle at handoff.
          </p>
        </Card>
      ) : null}

      <Actions {...p} runner={runner} />
    </div>
  );
}

/** Step before paying: the requester compares the receipt photo with the total the runner entered. */
function ReceiptCheck({ req, who, receiptPhoto }: { req: DartRequest; who: string; receiptPhoto: string | null }) {
  const { pending, error, run } = useAction();
  const [mismatch, setMismatch] = useState(false);
  const [details, setDetails] = useState("");

  return (
    <div className="space-y-3">
      {receiptPhoto ? (
        <a href={receiptPhoto} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-2xl border border-line">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={receiptPhoto} alt="Receipt" className="max-h-96 w-full bg-lime-25 object-contain" />
          <span className="block px-3 py-2 text-center text-xs font-semibold text-action">Tap to zoom</span>
        </a>
      ) : null}
      <p className="text-sm leading-relaxed">
        {who} entered <b>{money(req.purchase_cents)}</b> as the receipt total. Check it matches the photo before you pay.
      </p>
      <ErrorText>{error}</ErrorText>
      {mismatch ? (
        <div className="animate-rise space-y-3 rounded-2xl border border-danger/30 bg-danger-soft/40 p-4">
          <p className="text-sm text-ink">
            The Dart team will look at the receipt and sort it out with you both. Your order keeps going: you can still pay {who} and give
            your code at handoff, and the team settles any difference.
          </p>
          <Textarea value={details} onChange={(e) => setDetails(e.target.value)} placeholder="What's different? (optional)" maxLength={1000} className="min-h-16" />
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setMismatch(false)}>
              Back
            </Button>
            <Button variant="danger" className="flex-1" loading={pending} onClick={() => run(() => openDispute(req.id, "Receipt doesn't match", details), () => setMismatch(false))}>
              Report
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={() => setMismatch(true)}>
            Doesn&apos;t match
          </Button>
          <Button className="flex-1" loading={pending} onClick={() => run(() => confirmReceipt(req.id))}>
            <CheckCircle2 className="size-4" /> Matches
          </Button>
        </div>
      )}
    </div>
  );
}

/** Pay the runner: the amount, their Venmo / Zelle, and "I've paid". */
function PayCard({
  req,
  runner,
  receiptPhoto,
  problemReported,
}: {
  req: DartRequest;
  runner: NonNullable<Counterpart>;
  receiptPhoto: string | null;
  problemReported: boolean;
}) {
  const who = firstName(runner.name);
  const { pending, error, run } = useAction();
  const [copied, setCopied] = useState(false);
  const [venmoCopied, setVenmoCopied] = useState(false);
  // Short enough to type in Venmo; the runner matches it by amount and name.
  const note = "Dart delivery";
  const reported = Boolean(req.paid_reported_at);
  const methods: PayMethod[] = [...(runner.venmo ? (["venmo"] as const) : []), ...(runner.zelle ? (["zelle"] as const) : [])];

  return (
    <Card className="space-y-4 border-action/25 p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-action-soft text-action">
          <HandCoins className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-wider text-muted">
            {reported ? "You paid" : req.receipt_confirmed_at || problemReported ? `Pay ${who}` : "Check your receipt"}
          </p>
          <p className="text-3xl font-extrabold tabular-nums">{money(req.charged_cents)}</p>
        </div>
      </div>
      <PriceBreakdown
        itemsCents={req.purchase_cents!}
        runnerFeeCents={req.runner_fee_cents}
        totalLabel="Total"
        itemsLabel={isGrubhub(req.store) ? "Food, paid on Grubhub" : undefined}
      />
      {!req.receipt_confirmed_at && !problemReported ? (
        <ReceiptCheck req={req} who={who} receiptPhoto={receiptPhoto} />
      ) : reported ? (
        <Notice tone="lime">
          You said you paid on {req.paid_method ? PAY_METHOD_LABEL[req.paid_method] : "Venmo or Zelle"}. Waiting for {who} to confirm.
        </Notice>
      ) : (
        <>
          {req.status === "delivering" ? (
            <p className="text-sm text-muted">When {who} arrives: pay here, then give them your 4-digit code below.</p>
          ) : null}
          <div className="space-y-2.5">
            {runner.venmo ? (
              <div className="space-y-1.5">
                <a
                  href={venmoProfileUrl(runner.venmo)}
                  target="_blank"
                  rel="noreferrer"
                  // Copy the amount on the way out, so it's one paste in Venmo.
                  onClick={() => navigator.clipboard?.writeText(venmoAmount(req.charged_cents!)).then(() => setVenmoCopied(true), () => {})}
                  className="flex min-h-14 w-full flex-col items-center justify-center rounded-2xl bg-[#008CFF] px-4 py-2 text-center text-white"
                >
                  <span className="text-base font-bold">Pay {money(req.charged_cents)} on Venmo</span>
                  <span className="break-all text-xs font-semibold text-white/85">@{runner.venmo}</span>
                </a>
                <p className="text-center text-xs text-muted">
                  Opens @{runner.venmo} in Venmo. Tap <b>Pay</b>, {venmoCopied ? "paste the amount (copied)" : `enter ${money(req.charged_cents)}`}, and add
                  the note &ldquo;{note}&rdquo;.
                </p>
              </div>
            ) : null}
            {runner.zelle ? (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(runner.zelle!).then(() => setCopied(true), () => {});
                }}
                className="flex w-full items-center justify-between gap-3 rounded-2xl border border-line bg-white px-4 py-3 text-left"
              >
                <span>
                  <span className="block text-xs font-bold uppercase tracking-wider text-[#6D1ED4]">Zelle</span>
                  <span className="font-bold">{formatZelle(runner.zelle)}</span>
                  <span className="block text-xs text-muted">Send {money(req.charged_cents)} from your bank&apos;s app</span>
                </span>
                <span className="flex items-center gap-1 text-sm font-semibold text-action">
                  <Copy className="size-4" /> {copied ? "Copied" : "Copy"}
                </span>
              </button>
            ) : null}
          </div>
          <div className="border-t border-line pt-4">
            <p className="mb-2.5 text-sm font-bold">Paid? Let {who} know</p>
            <div className="flex gap-2">
              {methods.map((m) => (
                <Button key={m} variant="secondary" className="flex-1" loading={pending} onClick={() => run(() => reportPaid(req.id, m))}>
                  <CheckCircle2 className="size-4" /> I paid on {PAY_METHOD_LABEL[m]}
                </Button>
              ))}
            </div>
          </div>
          <ErrorText>{error}</ErrorText>
          <p className="text-xs leading-relaxed text-muted">
            {isGrubhub(req.store) ? `${who} picked up and delivered your order.` : `${who} paid for these with their own money.`} Not paying gets your account suspended right away, and banned after {UNPAID_BAN_HOURS}{" "}
            hours.
          </p>
        </>
      )}
    </Card>
  );
}

function StatusHero({ req, runner, dispute, myRating, openReport }: Props & { runner: string }) {
  const hero = (icon: React.ReactNode, title: React.ReactNode, body?: React.ReactNode) => (
    <Card className="flex items-start gap-3.5 p-5">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-action-soft text-action">{icon}</span>
      <div>
        <p className="text-lg font-extrabold leading-snug">{title}</p>
        {body ? <div className="mt-1 text-sm leading-relaxed text-muted">{body}</div> : null}
      </div>
    </Card>
  );

  switch (req.status) {
    case "open":
      return hero(
        <Hourglass className="size-5" />,
        "Waiting for a runner",
        <>
          Visible to verified runners nearby. Closes in <TimeLeft iso={req.expires_at} />. If nobody claims it, it just closes and you owe
          nothing.
        </>,
      );
    case "claimed":
      return hero(
        <Sparkles className="size-5" />,
        <>{runner} is on it</>,
        req.eta_at ? <>Expect them around <ClockTime iso={req.eta_at} />. Have Venmo or Zelle ready for handoff.</> : null,
      );
    case "purchased":
    case "delivering":
      return hero(
        <PackageCheck className="size-5" />,
        isGrubhub(req.store) ? <>Picked up · on the way</> : <>Bought for {money(req.purchase_cents)} · on the way</>,
        req.receipt_confirmed_at
          ? "Head to your drop-off spot. Pay your runner when they hand you your items, then give your code."
          : openReport
            ? "Head to your drop-off spot. Pay your runner when they hand you your items, then give your code."
            : "Check the receipt below and confirm the total. Then pay your runner at handoff.",
      );
    case "dropped_off":
      return hero(
        <PackageCheck className="size-5" />,
        "Left at your drop-off spot",
        <>{runner} couldn&apos;t find you. Grab your items and pay them now. This counts as a no-show.</>,
      );
    case "completed":
      return (
        <Card className="space-y-4 p-5">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="size-8 text-lime-500" />
            <p className="text-lg font-extrabold">Delivered &amp; paid. Enjoy!</p>
          </div>
          {myRating ? (
            <p className="flex items-center gap-2 text-sm text-muted">
              You rated {runner} <StarsShown value={myRating} />
            </p>
          ) : (
            <RateForm requestId={req.id} who={runner} />
          )}
        </Card>
      );
    case "cancelled":
      return hero(
        <CircleSlash className="size-5" />,
        "Cancelled",
        req.cancelled_stage === "after_purchase"
          ? req.completed_at
            ? "You cancelled after your items were bought, and you've paid your runner. All settled."
            : `You cancelled after your items were bought, so you still owe ${runner} the full amount.`
          : req.cancelled_stage === "runner_late"
            ? "Your runner missed the delivery window. You don't owe anything."
            : "You don't owe anything.",
      );
    case "expired":
      return hero(<CircleSlash className="size-5" />, "No runner this time", "Your request closed. You don't owe anything.");
    case "disputed":
      return hero(
        <ShieldAlert className="size-5" />,
        "We're reviewing your report",
        dispute ? `${dispute.reason}. The Dart team will follow up soon.` : "The Dart team will follow up soon.",
      );
    case "refunded":
      return hero(<ShieldAlert className="size-5" />, "Closed after review", dispute?.resolution_note ?? "The Dart team closed this order.");
  }
}

function Actions({ req, runner, canDispute }: Props & { runner: string }) {
  const { pending, error, run } = useAction();
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const runnerLate = req.status === "delivering" && req.deliver_by != null && new Date(req.deliver_by) <= new Date();

  const cancelText =
    req.status === "open" ? (
      "Your request comes off the list. You don't owe anything."
    ) : req.status === "claimed" ? (
      <>{runner} hasn&apos;t bought anything yet, so cancelling is free.</>
    ) : runnerLate ? (
      <>{runner} missed the delivery window, so you can cancel and owe nothing.</>
    ) : (
      <>
        <b>{runner} already bought your items with their own money.</b> You&apos;ll still owe them {money(req.charged_cents)}. Not paying gets your
        account banned.
      </>
    );

  return (
    <div className="space-y-3 pt-2">
      {canDispute ? (
        disputing ? (
          <Card className="animate-rise space-y-4 p-4">
            <p className="font-bold">What went wrong?</p>
            <div className="flex flex-wrap gap-2">
              {DISPUTE_REASONS.map((r) => (
                <Chip key={r} selected={reason === r} onClick={() => setReason(r)}>
                  {r}
                </Chip>
              ))}
            </div>
            <Textarea value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Tell us more (optional)" maxLength={1000} />
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setDisputing(false)}>
                Back
              </Button>
              <Button className="flex-1" disabled={!reason} loading={pending} onClick={() => run(() => openDispute(req.id, reason, details), () => setDisputing(false))}>
                Report
              </Button>
            </div>
          </Card>
        ) : (
          <Button full variant="secondary" onClick={() => setDisputing(true)}>
            <ShieldAlert className="size-4" /> Report a problem
          </Button>
        )
      ) : null}

      {["open", "claimed", "delivering", "dropped_off"].includes(req.status) ? (
        <ConfirmButton pending={pending} onConfirm={() => run(() => cancelRequest(req.id))} confirmText={cancelText}>
          {req.status === "open" ? "Cancel request" : runnerLate ? "Cancel: runner is late" : "Cancel order"}
        </ConfirmButton>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
