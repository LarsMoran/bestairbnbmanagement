import { describe, expect, it } from "vitest";
import { SHOWCASE_PROMPT_VERSION } from "@/lib/ai/proposal-copy";
import { LEAD_ANALYSIS_PROMPT_VERSION } from "@/services/lead-analysis";

describe("prompt versions", () => {
  it("hashes the lead extraction prompt text", () => {
    const prefix = "lead-extraction-v1-";
    expect(LEAD_ANALYSIS_PROMPT_VERSION).toMatch(/^lead-extraction-v1-[a-f0-9]{8}$/);
    expect(LEAD_ANALYSIS_PROMPT_VERSION).toHaveLength(prefix.length + 8);
  });

  it("hashes the showcase proposal prompt text", () => {
    const prefix = "showcase-proposal-v1-";
    expect(SHOWCASE_PROMPT_VERSION).toMatch(/^showcase-proposal-v1-[a-f0-9]{8}$/);
    expect(SHOWCASE_PROMPT_VERSION).toHaveLength(prefix.length + 8);
  });
});
