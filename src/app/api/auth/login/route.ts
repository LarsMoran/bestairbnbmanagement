import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { attachSessionCookie, authenticateLogin } from "@/lib/auth/session";
import { authorizedDestination } from "@/lib/auth/token";
import { isSameOriginRequest } from "@/lib/security/request";

const loginSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(1).max(1_000),
  next: z.string().max(2_000).optional(),
});

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }

  const form = await request.formData();
  const parsed = loginSchema.safeParse({
    email: form.get("email"),
    password: form.get("password"),
    next: form.get("next") || undefined,
  });
  const user = parsed.success ? authenticateLogin(parsed.data.email, parsed.data.password) : null;

  if (!parsed.success || !user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("error", "invalid");
    if (parsed.success && parsed.data.next) loginUrl.searchParams.set("next", parsed.data.next);
    return NextResponse.redirect(loginUrl, 303);
  }

  const destination = authorizedDestination(parsed.data.next, user.role);
  const response = NextResponse.redirect(new URL(destination, request.url), 303);
  attachSessionCookie(response, user);
  return response;
}
