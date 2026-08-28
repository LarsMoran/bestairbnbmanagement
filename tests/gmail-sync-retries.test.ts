import { afterEach, describe, expect, it, vi } from "vitest";
import { withTransientRetries } from "@/services/gmail-sync";
import { NonRetryableAIError } from "@/lib/ai/structured-output";

describe("withTransientRetries", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("does not retry a non-transient HTTP failure", async () => {
    const operation = vi.fn().mockRejectedValue(Object.assign(new Error("bad request"), { status: 400 }));

    await expect(withTransientRetries(operation)).rejects.toThrow("bad request");
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("retries a transient HTTP failure up to three attempts", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    const operation = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error("unavailable"), { status: 503 }));

    const result = expect(withTransientRetries(operation)).rejects.toThrow("unavailable");
    await vi.runAllTimersAsync();
    await result;

    expect(operation).toHaveBeenCalledTimes(3);
  });

  it("does not retry deterministic AI truncation", async () => {
    const operation = vi.fn().mockRejectedValue(new NonRetryableAIError("truncated"));

    await expect(withTransientRetries(operation)).rejects.toThrow("truncated");
    expect(operation).toHaveBeenCalledTimes(1);
  });
});
