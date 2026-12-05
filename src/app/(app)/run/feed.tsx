"use client";

import { useState } from "react";
import { useClientValue } from "@/lib/use-client-value";
import Link from "next/link";
import clsx from "clsx";
import { Home, MapPin, Store } from "lucide-react";
import { OrderStoreAvatar } from "@/components/order-bits";
import { TimeLeft } from "@/components/time-left";
import { ComboMulti } from "@/components/combobox";
import { Card, EmptyState } from "@/components/ui";
import { DROPOFF_GROUPS, LAUNCH_ZONES, STORES, getStore, requestStores, storeNames } from "@/lib/config";
import { money } from "@/lib/format";
import { itemsInline } from "@/lib/items";
import type { DartRequest } from "@/lib/types";

// Filters are remembered between visits. null = never set, so the defaults apply.
function readFilter(key: string): string | null {
  try {
    return localStorage.getItem(`dart_filters_${key}`);
  } catch {
    return null;
  }
}
function saveFilter(key: string, v: string[]) {
  try {
    localStorage.setItem(`dart_filters_${key}`, JSON.stringify(v));
  } catch {}
}
function parseFilter(raw: string | null, fallback: string[]): string[] {
  if (raw == null) return fallback;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : fallback;
  } catch {
    return fallback;
  }
}

const readStores = () => readFilter("stores");
const readZones = () => readFilter("zones");
const ZONE_GROUP: Record<string, string> = Object.fromEntries(DROPOFF_GROUPS.flatMap((g) => g.spots.map((s) => [s.name, g.name])));

export function Feed({
  requests,
  homeZones,
}: {
  /** Already limited to the runner's max per order. */
  requests: DartRequest[];
  /** "Delivering to" starts on the runner's own dorm. */
  homeZones: string[];
}) {
  // Nothing ticked in a row means no filter on it.
  const savedStores = useClientValue(readStores, null);
  const savedZones = useClientValue(readZones, null);
  const [pickedStores, setPickedStores] = useState<string[] | null>(null);
  const [pickedZones, setPickedZones] = useState<string[] | null>(null);
  const stores = pickedStores ?? parseFilter(savedStores, []);
  const zones = pickedZones ?? parseFilter(savedZones, homeZones);
  const setStoreFilter = (next: string[]) => {
    setPickedStores(next);
    saveFilter("stores", next);
  };
  const setZoneFilter = (next: string[]) => {
    setPickedZones(next);
    saveFilter("zones", next);
  };

  // Their own dorm first, then the rest in picker order.
  const zoneOrder = [...homeZones, ...LAUNCH_ZONES.filter((z) => !homeZones.includes(z))];
  const inZone = (r: DartRequest) => zones.length === 0 || zones.includes(r.dropoff_zone);
  const counts: Record<string, number> = {};
  // An "any of these stores" order counts under each store it lists.
  for (const r of requests) if (inZone(r)) for (const id of requestStores(r)) counts[id] = (counts[id] ?? 0) + 1;

  const shown = requests.filter((r) => (stores.length === 0 || requestStores(r).some((id) => stores.includes(id))) && inZone(r));

  return (
    <div className="mt-6">
      <FilterLabel icon={<Store className="size-3.5" />} hint={stores.length === 0 ? "All stores" : null}>
        I&apos;m at or going to
      </FilterLabel>
      <ComboMulti
        id="store-filter"
        values={stores}
        onChange={setStoreFilter}
        options={STORES.map((s) => ({
          value: s.id,
          label: s.name,
          group: s.grubhub ? "Campus dining (Grubhub)" : "Stores",
          hint: counts[s.id] ? `${counts[s.id]} open` : undefined,
          keywords: s.where,
        }))}
        placeholder="Type a store to filter"
        addPlaceholder="Add a store"
      />

      <FilterLabel icon={<MapPin className="size-3.5" />} hint={zones.length === 0 ? "All areas" : null} className="mt-4">
        Delivering to
      </FilterLabel>
      <ComboMulti
        id="zone-filter"
        values={zones}
        onChange={setZoneFilter}
        options={zoneOrder.map((z) => ({
          value: z,
          label: z,
          group: homeZones.includes(z) ? "Where you live" : ZONE_GROUP[z],
        }))}
        placeholder="Type a dorm or area to filter"
        addPlaceholder="Add an area"
        tokenIcon={(z) => (homeZones.includes(z) ? <Home className="size-3.5 opacity-80" /> : null)}
      />

      <div className="mt-5 space-y-3">
        {shown.length === 0 ? (
          <EmptyState icon={<Store className="size-7" />} title="No open orders here yet">
            {requests.length > 0 ? "Remove a store or area filter to see more." : "New requests show up here instantly."}
          </EmptyState>
        ) : (
          shown.map((r) => <FeedCard key={r.id} req={r} />)
        )}
      </div>
    </div>
  );
}

function FilterLabel({
  icon,
  hint,
  className,
  children,
}: {
  icon: React.ReactNode;
  hint: string | null;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={clsx("mb-2 flex items-center justify-between", className)}>
      <p className="flex items-center gap-1.5 text-[13px] font-bold uppercase tracking-wider text-muted">
        {icon} {children}
      </p>
      {hint ? <span className="text-xs font-semibold text-muted">{hint}</span> : null}
    </div>
  );
}

function FeedCard({ req }: { req: DartRequest }) {
  const store = getStore(req.store);
  const options = requestStores(req);
  return (
    <Link href={`/orders/${req.id}`} className="block">
      <Card className="animate-rise p-4 transition-colors active:bg-lime-25">
        <div className="flex items-start gap-3.5">
          <OrderStoreAvatar req={req} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <p className="line-clamp-2 font-bold leading-snug text-ink">{itemsInline(req.items)}</p>
              <span className="shrink-0 rounded-full bg-lime-300 px-2.5 py-1 text-xs font-extrabold text-lime-900">
                ~{money(req.runner_fee_cents)}
              </span>
            </div>
            <p className="mt-1.5 text-sm text-muted">
              {options.length > 1 ? `Any of ${storeNames(options)}` : `${store?.name} · ${store?.where}`} → <span className="font-semibold text-ink">{req.dropoff_zone}</span>
            </p>
            <p className="mt-1 text-xs text-muted">
              {store?.grubhub ? "Grubhub pickup, prepaid" : <>You front up to {money(req.max_price_cents)}</>}
              {req.distance_miles != null ? ` · ~${req.distance_miles} mi` : ""} · closes in <TimeLeft iso={req.expires_at} />
            </p>
          </div>
        </div>
      </Card>
    </Link>
  );
}
