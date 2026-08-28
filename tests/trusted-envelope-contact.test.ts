import { describe, expect, it } from "vitest";
import { trustedEnvelopeContact } from "@/services/gmail-sync";

describe("trusted envelope contact", () => {
  it("keeps the envelope sender when model output contains an attacker address", () => {
    const decision = trustedEnvelopeContact(
      {
        from: { name: "Real Owner", email: " Real@Owner.Example " },
        replyTo: { name: null, email: null },
      },
      "attacker@evil.example",
    );

    expect(decision).toEqual({
      contactEmail: "real@owner.example",
      mismatch: {
        envelopeEmail: "real@owner.example",
        modelEmail: "attacker@evil.example",
      },
    });
  });

  it("prefers Reply-To and does not report equivalent normalized output", () => {
    const decision = trustedEnvelopeContact(
      {
        from: { name: "Sender", email: "sender@example.com" },
        replyTo: { name: "Owner", email: "OWNER@example.com" },
      },
      " owner@EXAMPLE.com ",
    );

    expect(decision).toEqual({ contactEmail: "owner@example.com", mismatch: null });
  });
});
