"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

/**
 * Back to wherever the Terms were opened from (usually Profile). Opened on its
 * own, e.g. in a new tab from sign-up, it goes to "/", which sends signed-in
 * people to their home screen.
 */
export function BackButton() {
  const router = useRouter();
  return (
    <Link
      href="/"
      onClick={(e) => {
        // In-app links add ?from=/profile: the installed app doesn't report a referrer.
        const from = new URLSearchParams(location.search).get("from");
        const safeFrom = from && /^\/(?!\/)/.test(from) ? from : null;
        const fromDart = safeFrom || (document.referrer && new URL(document.referrer).origin === location.origin);
        if (!fromDart) return;
        e.preventDefault();
        if (history.length > 1) router.back();
        else router.push(safeFrom ?? "/");
      }}
      className="-ml-2 inline-flex h-10 items-center gap-1 rounded-xl px-2 text-sm font-semibold text-muted hover:bg-lime-25 hover:text-ink"
    >
      <ArrowLeft className="size-4" /> Back
    </Link>
  );
}
