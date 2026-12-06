"use client";

import { useMemo, useState, useTransition } from "react";
import clsx from "clsx";
import { Check, ChevronDown, DoorClosed, HandCoins, Lock, Minus, Plus, Ticket } from "lucide-react";
import { postRequest } from "@/app/actions";
import { PriceBreakdown } from "@/components/order-bits";
import { ComboSelect } from "@/components/combobox";
import { PayAccountsEditor } from "@/components/pay-accounts";
import { Button, Card, Checkbox, ErrorText, Input, Label, Notice, Select, Textarea } from "@/components/ui";
import {
  DROPOFF_GROUPS,
  DURATIONS,
  GRUBHUB_CODE,
  GRUBHUB_STORES,
  LIMITS,
  PAY_METHOD_LABEL,
  SHOP_STORES,
  findRestricted,
  isGrubhub,
  normalizeGrubhubCode,
  type PayMethod,
} from "@/lib/config";
import { quote } from "@/lib/fees";
import { money } from "@/lib/format";
import { serializeItems, splitItems, type ItemLine } from "@/lib/items";
import { ItemList } from "./item-list";

const MIN = LIMITS.minOrderCents / 100;

const ZONE_OPTIONS = DROPOFF_GROUPS.flatMap((g) => g.spots.map((s) => ({ value: s.name, label: s.name, group: g.name })));
const DURATION_OPTIONS = DURATIONS.map((d) => ({
  value: String(d.hours),
  label: d.label,
  keywords: d.hours < 24 ? `${d.hours} hour hours h` : `${d.hours / 24} day days d ${d.hours} hours`,
}));
const MAX = LIMITS.launchMaxCents / 100;

export function NewRequestForm({
  defaultZone,
  defaultSpot,
  payMethods,
  recentItems,
}: {
  defaultZone: string;
  defaultSpot: string;
  /** How this requester can pay (from their profile). */
  payMethods: PayMethod[];
  /** Item names from this requester's past requests, newest first, for autofill. */
  recentItems: string[];
}) {
  const [lines, setLines] = useState<ItemLine[]>([]);
  // Text still in the "add an item" box counts too, so nothing typed is lost on submit.
  const [draft, setDraft] = useState("");
  const [notes, setNotes] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  // Shops: one or several ("any of these"). Campus dining: exactly one, instead of shops.
  const [shops, setShops] = useState<string[]>([]);
  const [dining, setDining] = useState("");
  const [grubhubCode, setGrubhubCode] = useState("");
  const [maxDollars, setMaxDollars] = useState(20);
  const [zone, setZone] = useState(defaultZone);
  const [spot, setSpot] = useState(defaultSpot);
  const [hours, setHours] = useState(3);
  const [ack, setAck] = useState(false);
  const [payAck, setPayAck] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const items = serializeItems([...lines, ...splitItems(draft)]);
  const tooLong = items.length > 500;
  const restricted = useMemo(() => findRestricted(`${items}\n${notes}`), [items, notes]);
  // Campus dining: ordered and paid on Grubhub first, so the runner fronts nothing and only needs the code.
  const grubhub = Boolean(dining) && isGrubhub(dining);
  const store = dining || shops[0] || "";
  const codeOk = normalizeGrubhubCode(grubhubCode).length >= GRUBHUB_CODE.minLength;
  const itemsCents = grubhub ? 0 : maxDollars * 100;
  const fee = store && zone ? quote(itemsCents, grubhub ? dining : shops, zone) : null;
  const ready = items.trim().length >= 3 && !tooLong && store && (!grubhub || codeOk) && zone && spot.trim().length >= 2 && ack && payAck && !restricted && payMethods.length > 0;
  const methods = payMethods.map((m) => PAY_METHOD_LABEL[m]).join(" or ");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await postRequest({
        items,
        notes,
        store,
        stores: grubhub ? undefined : shops,
        zone,
        spot,
        maxPriceCents: itemsCents,
        grubhubCode: grubhub ? grubhubCode : undefined,
        durationHours: hours,
        restrictedAck: ack,
        payAck,
      });
      if (r && !r.ok) setError(r.error);
    });
  }

  return (
    <form onSubmit={submit} className="px-4 pb-40 pt-5">
      <h1 className="text-2xl font-extrabold tracking-tight">Add to your shopping list</h1>
      <p className="mt-1 text-muted">Takes 20 seconds. Pay your runner what it cost, plus their fee, when it arrives.</p>

      <div className="mt-6 space-y-7">
        <section>
          <Label htmlFor="items" hint={lines.length > 1 ? `${lines.length} items` : undefined}>
            {grubhub ? "What did you order?" : "What do you need?"}
          </Label>
          <ItemList
            lines={lines}
            onChange={setLines}
            draft={draft}
            onDraftChange={setDraft}
            store={store || undefined}
            recent={recentItems}
            placeholder={grubhub ? "e.g. Chicken tikka bowl, mango lassi" : undefined}
          />
          {tooLong ? <p className="mt-2 text-sm font-medium text-danger">That list is too long. Shorten some item names or split it into two requests.</p> : null}
          {restricted ? (
            <p className="mt-2 text-sm font-medium text-danger">
              &ldquo;{restricted}&rdquo; can&apos;t be requested. No alcohol, tobacco, vapes, prescription drugs or age-restricted items.
            </p>
          ) : null}
          {showNotes ? (
            <Textarea
              className="mt-3 min-h-16"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notes for your runner (brand swaps OK? sizes?)"
              maxLength={300}
            />
          ) : (
            <button type="button" onClick={() => setShowNotes(true)} className="mt-2 text-sm font-semibold text-action">
              + Add a note for your runner
            </button>
          )}
        </section>

        <section>
          <Label hint={shops.length > 1 ? `Any of ${shops.length}` : undefined}>Store</Label>
          <p className="-mt-1 mb-3 text-sm text-muted">Pick one, or a few if any of them works. Your runner chooses, and you pay what the receipt says.</p>
          <div className="grid grid-cols-2 gap-2.5">
            {SHOP_STORES.map((s) => {
              const on = shops.includes(s.id);
              return (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => {
                    setDining("");
                    setShops((cur) => (on ? cur.filter((id) => id !== s.id) : [...cur, s.id]));
                  }}
                  aria-pressed={on}
                  className={clsx(
                    "relative rounded-2xl border px-3.5 py-3 text-left transition-colors",
                    on ? "border-action bg-action-soft ring-2 ring-action/20" : "border-line bg-white hover:bg-lime-25",
                  )}
                >
                  <p className="pr-5 font-bold leading-tight">{s.name}</p>
                  <p className="text-xs text-muted">{s.where}</p>
                  {on ? (
                    <span className="absolute right-2.5 top-2.5 flex size-5 items-center justify-center rounded-full bg-action text-white">
                      <Check className="size-3.5" strokeWidth={3} />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <label htmlFor="dining" className="mb-2 mt-4 block text-xs font-bold text-muted">
            Or campus dining, ordered on Grubhub
          </label>
          <Select
            id="dining"
            value={dining}
            onChange={(e) => {
              setDining(e.target.value);
              if (e.target.value) setShops([]);
            }}
            className={clsx(grubhub && "border-action bg-action-soft ring-2 ring-action/20")}
          >
            <option value="">Pick a campus dining spot…</option>
            {GRUBHUB_STORES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {s.where}
              </option>
            ))}
          </Select>
        </section>

        {grubhub ? (
          <section>
            <Label htmlFor="grubhub-code">Grubhub order code</Label>
            <Notice tone="lime" className="mb-3">
              <span className="flex gap-2.5">
                <Ticket className="mt-0.5 size-4 shrink-0" />
                <span>
                  Order and pay in the <b>Grubhub</b> app first (choose pickup). Then enter the order code or number it gives you. Only the runner
                  who claims your order sees it, and they show it at the counter.
                </span>
              </span>
            </Notice>
            <Input
              id="grubhub-code"
              value={grubhubCode}
              onChange={(e) => setGrubhubCode(e.target.value)}
              placeholder="e.g. 4821 or Order #A1B2"
              maxLength={GRUBHUB_CODE.maxLength}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
            />
            {grubhubCode && !codeOk ? <p className="mt-2 text-sm font-medium text-danger">That code looks too short.</p> : null}
          </section>
        ) : null}

        {grubhub ? null : (
        <section>
          <Label hint={`${money(LIMITS.minOrderCents)}–${money(LIMITS.launchMaxCents)}`}>Max item price</Label>
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-label="Lower max price"
                onClick={() => setMaxDollars((d) => Math.max(MIN, d - 1))}
                className="flex size-11 items-center justify-center rounded-full bg-lime-50 text-lime-900 active:bg-lime-100"
              >
                <Minus className="size-5" />
              </button>
              <p className="text-4xl font-extrabold tabular-nums tracking-tight">${maxDollars}</p>
              <button
                type="button"
                aria-label="Raise max price"
                onClick={() => setMaxDollars((d) => Math.min(MAX, d + 1))}
                className="flex size-11 items-center justify-center rounded-full bg-lime-50 text-lime-900 active:bg-lime-100"
              >
                <Plus className="size-5" />
              </button>
            </div>
            <input
              type="range"
              min={MIN}
              max={MAX}
              step={1}
              value={maxDollars}
              onChange={(e) => setMaxDollars(Number(e.target.value))}
              className="mt-4 w-full accent-action"
              aria-label="Max item price"
            />
            <p className="mt-2 text-xs leading-relaxed text-muted">
              The most your runner can spend on items. You pay back the actual receipt total, not this. Higher maxes pay your runner a
              little more, since they front the money.
            </p>
          </Card>
        </section>
        )}

        <section>
          <Label htmlFor="zone">Drop-off</Label>
          <ComboSelect id="zone" value={zone} onChange={setZone} options={ZONE_OPTIONS} placeholder="Search dorms, apartments, campus spots" empty="No drop-off spot by that name" />
          <Input
            className="mt-3"
            value={spot}
            onChange={(e) => setSpot(e.target.value)}
            placeholder="Building & where to meet"
            maxLength={120}
          />
          <p className="mt-2 px-1 text-xs text-muted">e.g. Towle Hall, Room 515 · Meet at Towle Hall front desk</p>
          <div className="mt-3 flex gap-2.5 rounded-2xl bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200/70">
            <DoorClosed className="mt-px size-4 shrink-0" />
            <p>If you give a room number, your runner will likely leave the order outside your door when you&apos;re not there to take it.</p>
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
            <Lock className="size-3.5" /> Runners only see the area until one claims your order.
          </p>
        </section>

        <section>
          <Label htmlFor="duration">Keep it open for</Label>
          <ComboSelect
            id="duration"
            value={String(hours)}
            onChange={(v) => setHours(Number(v))}
            options={DURATION_OPTIONS}
            placeholder="e.g. 3 hrs, 1 day"
            empty="Pick from 1 hr up to 6 days"
          />
          <p className="mt-2 text-xs text-muted">If nobody picks it up by then, it just closes. You don&apos;t owe anything.</p>
        </section>

        {payMethods.length === 0 ? (
          <section>
            <Label hint="One time">How will you pay your runner?</Label>
            <PayAccountsEditor initialVenmo="" initialZelle="" submitLabel="Save and continue" />
          </section>
        ) : null}

        <section className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border border-line bg-white px-4 py-3">
            <HandCoins className="mt-0.5 size-5 shrink-0 text-action" />
            <p className="text-sm leading-relaxed">
              <b>Pay at handoff with {methods || "Venmo or Zelle"}.</b>{" "}
              {grubhub ? (
                <>
                  Your food is already paid for on Grubhub. When your runner hands it over, you pay them just the runner fee
                  {fee ? ` (${money(fee.runnerFeeCents)})` : ""}.
                </>
              ) : (
                <>
                  Your runner buys it with their own money. When you get your items, you pay them the receipt total plus the runner fee
                  {fee ? ` (about ${money(fee.runnerFeeCents)})` : ""}. Once they upload the receipt, you&apos;re told the exact amount.
                </>
              )}
            </p>
          </div>
          <Checkbox
            checked={payAck}
            onChange={(e) => setPayAck(e.target.checked)}
            label={
              <>
                I&apos;ll pay my runner at handoff. <span className="text-muted">Not paying, or cancelling after it&apos;s bought without
                paying, gets my account banned.</span>
              </>
            }
          />
          <Checkbox
            checked={ack}
            onChange={(e) => setAck(e.target.checked)}
            label="No alcohol, tobacco, vapes, prescription drugs or other age-restricted items."
          />
          <ErrorText>{error}</ErrorText>
        </section>
      </div>

      {/* Sticky total + post */}
      <div className="fixed inset-x-0 bottom-[calc(max(env(safe-area-inset-bottom),0.5rem)+60px)] z-20 px-3">
        <Card className="mx-auto max-w-md p-3 shadow-[0_-4px_30px_rgb(22_32_13/0.08)]">
          {showBreakdown && fee ? (
            <div className="animate-rise px-1 pb-3 pt-1">
              {grubhub ? (
                <PriceBreakdown itemsCents={0} runnerFeeCents={fee.runnerFeeCents} miles={fee.miles} itemsLabel="Food, paid on Grubhub" totalLabel="At handoff" />
              ) : (
                <PriceBreakdown itemsCents={maxDollars * 100} runnerFeeCents={fee.runnerFeeCents} miles={fee.miles} estimate itemsLabel="Items (at most)" totalLabel="At most, at handoff" />
              )}
            </div>
          ) : null}
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setShowBreakdown((v) => !v)} disabled={!fee} className="min-w-0 flex-1 pl-1 text-left">
              <p className="flex items-center gap-1 text-xs font-semibold text-muted">
                {fee ? (
                  <>
                    Runner fee {grubhub ? "" : "~"}{money(fee.runnerFeeCents)} <ChevronDown className={clsx("size-3.5 transition-transform", showBreakdown && "rotate-180")} />
                  </>
                ) : (
                  "Pick a store to see the fee"
                )}
              </p>
              <p className="text-xl font-extrabold tabular-nums">{fee ? `${grubhub ? "" : "≤ "}${money(itemsCents + fee.runnerFeeCents)}` : "—"}</p>
            </button>
            <Button type="submit" size="lg" loading={pending} disabled={!ready} className="px-7">
              Post request
            </Button>
          </div>
        </Card>
      </div>

      <Notice className="mt-6">
        {grubhub
          ? `The runner fee is set by Dart from how far your runner carries your order (${fee ? `about ${fee.miles} mi` : "to your dorm"}). Dart takes no cut. Cancel free until your runner picks it up; after that you owe the fee. Grubhub refunds and order problems go through Grubhub.`
          : null}
        {grubhub ? null : <>The runner fee is set by Dart from how far your runner carries it ({fee ? `about ${fee.miles} mi` : "store to your dorm"}) and the
        item price. The amount shown is an estimate from your max; the final fee uses the real receipt total. Dart takes no cut. Cancel free until your items are bought; after that you owe the full amount.</>}
      </Notice>
    </form>
  );
}
