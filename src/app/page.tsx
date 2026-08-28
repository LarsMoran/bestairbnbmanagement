import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { homeForRole } from "@/lib/auth/token";

export default async function HomePage() {
  const session = await getCurrentSession();
  redirect(session ? homeForRole(session.role) : "/login");
}
