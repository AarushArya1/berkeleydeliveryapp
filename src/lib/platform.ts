"use client";

import { publicEnv } from "./public-env";

export type Platform = "ios" | "android" | "desktop";

export function detectPlatform(): Platform {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/.test(ua)) return "android";
  return "desktop";
}

export function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export type PushResult = "granted" | "denied" | "unsupported";

// One registration at a time: the on-open sync and the "Turn on" button can run
// together, and two parallel subscribe() calls can leave a second, dead device row.
let inFlight: Promise<void> | null = null;
function subscribe(save: (sub: PushSubscriptionJSON) => Promise<unknown>) {
  inFlight ??= doSubscribe(save).finally(() => (inFlight = null));
  return inFlight;
}

async function doSubscribe(save: (sub: PushSubscriptionJSON) => Promise<unknown>) {
  const key = (await publicEnv().catch(() => null))?.vapidPublicKey;
  if (!key) return; // push keys not configured yet; permission is still recorded
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }));
  await save(sub.toJSON());
}

/**
 * Re-register this device without asking, if notifications are already
 * allowed. Run on every app open: iOS and browsers can drop or rotate a
 * subscription, and the server forgets ones that stop working.
 */
export async function syncPush(save: (sub: PushSubscriptionJSON) => Promise<unknown>) {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  await subscribe(save);
}

/** Ask for notification permission and register this device for push. */
export async function enablePush(save: (sub: PushSubscriptionJSON) => Promise<unknown>): Promise<PushResult> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return "denied";
  await subscribe(save);
  return "granted";
}
