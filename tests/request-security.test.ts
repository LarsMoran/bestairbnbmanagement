import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { isSameOriginRequest } from "@/lib/security/request";

describe("same-origin request validation", () => {
  it("uses the actual host header instead of a rewritten Next.js URL", () => {
    const request = new NextRequest("http://localhost:3000/api/demo/inject", {
      headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" },
    });

    expect(isSameOriginRequest(request)).toBe(true);
  });

  it("rejects a foreign or malformed origin", () => {
    const foreign = new NextRequest("http://localhost:3000/api/demo/inject", {
      headers: { host: "localhost:3000", origin: "https://attacker.example" },
    });
    const malformed = new NextRequest("http://localhost:3000/api/demo/inject", {
      headers: { host: "localhost:3000", origin: "not a URL" },
    });

    expect(isSameOriginRequest(foreign)).toBe(false);
    expect(isSameOriginRequest(malformed)).toBe(false);
  });

  it("allows non-browser requests without an Origin header", () => {
    expect(isSameOriginRequest(new NextRequest("http://localhost:3000/api/health"))).toBe(true);
  });
});
