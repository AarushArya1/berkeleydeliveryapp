"use client";

import { useState } from "react";
import { BellRing, Send } from "lucide-react";
import { sendTestPush } from "@/app/actions";
import { useClientValue } from "@/lib/use-client-value";
import { readPushState } from "./notify-prompt";
import { PushButton } from "./push-button";
import { Button, ErrorText } from "./ui";

/** Profile: this device's notification status, a way to turn them on, and a test send. */
export function NotificationSettings() {
  const state = useClientValue(readPushState, null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (state === null) return null;
  const granted = on || state === "granted";

  async function test() {
    setBusy(true);
    setSent(null);
    setError(null);
    try {
      const r = await sendTestPush();
      if (r.ok) setSent(`Sent to ${r.data!.delivered} device${r.data!.delivered === 1 ? "" : "s"}. It should show up in a few seconds.`);
      else setError(r.error ?? "Couldn't send it.");
    } finally {
      setBusy(false);
    }
  }

  if (state === "needs-install") {
    return <p className="text-sm text-muted">On iPhone, notifications only work once Dart is added to your home screen and opened from there.</p>;
  }
  if (state === "unsupported") return <p className="text-sm text-muted">This browser can&apos;t show notifications. We&apos;ll text you instead.</p>;
  if (state === "denied") {
    return <p className="text-sm text-muted">Notifications are blocked for Dart. Turn them on in your phone&apos;s Settings, then reopen Dart.</p>;
  }
  if (!granted) return <PushButton variant="secondary" onDone={(r) => setOn(r === "granted")} />;

  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-lime-700">
        <BellRing className="size-4" /> On for this device
      </p>
      <Button full variant="secondary" onClick={test} loading={busy}>
        <Send className="size-4" /> Send a test notification
      </Button>
      {sent ? <p className="text-sm text-muted">{sent}</p> : null}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
