import { notFound } from "next/navigation";
import { getViewer } from "@/lib/auth";

// Gate for everything under /admin. Runs before any of the page renders, so
// non-admins get a plain 404 and never see the dashboard shell or learn it
// exists. (Signed-out visitors are already sent to /login by the proxy.) The
// data itself is also protected: the page re-checks, every admin action
// re-checks server-side, and RLS gives users no write access to `is_admin`.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { profile } = await getViewer();
  if (!profile.is_admin || profile.status !== "active") notFound();
  return children;
}
