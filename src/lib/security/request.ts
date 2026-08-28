import type { NextRequest } from "next/server";

function firstHeaderValue(value: string | null): string | null {
  return value?.split(",", 1)[0]?.trim() || null;
}

export function isSameOriginRequest(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;

  try {
    const originUrl = new URL(origin);
    const host = firstHeaderValue(request.headers.get("x-forwarded-host")) ?? request.headers.get("host");
    const protocol = firstHeaderValue(request.headers.get("x-forwarded-proto")) ?? request.nextUrl.protocol.slice(0, -1);

    if (!host) return originUrl.origin === request.nextUrl.origin;
    return originUrl.host === host && originUrl.protocol === `${protocol}:`;
  } catch {
    return false;
  }
}
