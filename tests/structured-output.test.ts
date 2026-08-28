import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  extractAnthropicText,
  parseJsonFromModelText,
  parseModelStructuredOutput,
} from "@/lib/ai/structured-output";

const fixtureSchema = z.object({
  contactEmail: z.string().email(),
  notes: z.array(z.string()),
});

describe("OpenRouter structured output fallback", () => {
  it("parses an ordinary JSON response", () => {
    expect(parseJsonFromModelText('{"ok":true}')).toEqual({ ok: true });
  });

  it("removes a Markdown JSON fence", () => {
    const result = parseModelStructuredOutput(
      '```json\n{"contactEmail":"owner@example.com","notes":[]}\n```',
      fixtureSchema,
    );

    expect(result.contactEmail).toBe("owner@example.com");
  });

  it("extracts balanced JSON from explanatory model text", () => {
    const result = parseJsonFromModelText(
      'Here is the result:\n{"message":"A brace inside a string: }","values":[1,2]}\nDone.',
    );

    expect(result).toEqual({ message: "A brace inside a string: }", values: [1, 2] });
  });

  it("finds schema-compatible output inside a provider wrapper", () => {
    const result = parseModelStructuredOutput(
      '{"result":{"contactEmail":"owner@example.com","notes":[]}}',
      fixtureSchema,
    );

    expect(result).toEqual({ contactEmail: "owner@example.com", notes: [] });
  });

  it("can normalize a partial provider-specific object before validation", () => {
    const result = parseModelStructuredOutput(
      '{"email":"owner@example.com"}',
      fixtureSchema,
      (candidate) => {
        const value = candidate as Record<string, unknown>;
        return { contactEmail: value.email, notes: [] };
      },
    );

    expect(result).toEqual({ contactEmail: "owner@example.com", notes: [] });
  });

  it("still rejects malformed JSON and schema violations", () => {
    expect(() => parseJsonFromModelText("```json\n{not-json}\n```")).toThrow("invalid JSON");
    expect(() => parseModelStructuredOutput('{"contactEmail":"invalid","notes":[]}', fixtureSchema)).toThrow();
  });

  it("joins only Anthropic text content blocks", () => {
    expect(
      extractAnthropicText([
        { type: "thinking", thinking: "hidden" },
        { type: "text", text: "first" },
        { type: "text", text: "second" },
      ]),
    ).toBe("first\nsecond");
  });
});
