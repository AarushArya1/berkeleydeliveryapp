import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const response = await updateSession(request);
  // Floor Battle invite links (dartme.org/?ref=CODE): remember who invited this
  // person until they sign up. (On iPhone the home-screen app doesn't share
  // Safari's cookies, so sign-up also lets them type the code.)
  const ref = request.nextUrl.searchParams.get("ref");
  if (ref && /^[A-Za-z0-9]{4,12}$/.test(ref)) {
    response.cookies.set("dart_ref", ref.toUpperCase(), { path: "/", maxAge: 30 * 86400, sameSite: "lax" });
  }
  return response;
}

export const config = {
  matcher: [
    // Everything except static assets, the PWA files and the cron endpoint.
    "/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|icon|apple-icon|pwa-icon|api/cron|.*\\.(?:png|jpg|jpeg|svg|webp)$).*)",
  ],
};
