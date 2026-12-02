"use client";

import { useEffect } from "react";
import { savePushSubscription } from "@/app/actions";
import { syncPush } from "@/lib/platform";

export function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js")
      // Keep this device's push registration fresh (no prompt; only if already allowed).
      // Signed-out visitors just fail quietly.
      .then(() => syncPush(savePushSubscription))
      .catch(() => {});
  }, []);
  return null;
}
