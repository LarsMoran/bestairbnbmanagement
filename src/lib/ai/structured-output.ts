import type { ZodType } from "zod";

export class NonRetryableAIError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NonRetryableAIError";
  }
}

export function assertAIResponseComplete(stopReason: string | null, outputName: string) {
  if (stopReason === "max_tokens") {
    throw new NonRetryableAIError(`AI provider truncated ${outputName} at max_tokens`);
  }
}

function balancedJsonCandidateAt(value: string, start: number): string | null {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let index = start; index < value.length; index += 1) {
    const character = value[index];

    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }

    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === "{" || character === "[") {
      stack.push(character);
      continue;
    }
    if (character === "}" || character === "]") {
      const expectedOpening = character === "}" ? "{" : "[";
      if (stack.pop() !== expectedOpening) return null;
      if (stack.length === 0) return value.slice(start, index + 1);
    }
  }

  return null;
}

function jsonCandidates(value: string): string[] {
  const trimmed = value.trim();
  const candidates = [trimmed];
  const fencedPattern = /```(?:json)?\s*([\s\S]*?)```/gi;

  for (const match of trimmed.matchAll(fencedPattern)) {
    const fencedContent = match[1]?.trim();
    if (fencedContent) candidates.push(fencedContent);
  }

  for (let index = 0; index < trimmed.length; index += 1) {
    if (trimmed[index] !== "{" && trimmed[index] !== "[") continue;
    const candidate = balancedJsonCandidateAt(trimmed, index);
    if (candidate) candidates.push(candidate);
  }

  return [...new Set(candidates)];
}

export function parseJsonFromModelText(value: string): unknown {
  let lastError: unknown;

  for (const candidate of jsonCandidates(value)) {
    try {
      return JSON.parse(candidate);
    } catch (error) {
      lastError = error;
    }
  }

  const detail = lastError instanceof Error ? lastError.message : "no JSON object or array found";
  throw new Error(`AI provider returned invalid JSON: ${detail}`, { cause: lastError });
}

function nestedObjectCandidates(value: unknown, maxDepth = 3): unknown[] {
  const candidates: unknown[] = [];
  const queue: Array<{ value: unknown; depth: number }> = [{ value, depth: 0 }];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    candidates.push(current.value);
    if (current.depth >= maxDepth || !current.value || typeof current.value !== "object") continue;

    const children = Array.isArray(current.value)
      ? current.value
      : Object.values(current.value as Record<string, unknown>);
    for (const child of children) {
      if (child && typeof child === "object") queue.push({ value: child, depth: current.depth + 1 });
    }
  }

  return candidates;
}

export function parseModelStructuredOutput<T>(
  value: string,
  schema: ZodType<T>,
  normalizeCandidate: (candidate: unknown) => unknown = (candidate) => candidate,
): T {
  let lastJsonError: unknown;
  let lastValidationError: unknown;

  for (const candidateText of jsonCandidates(value)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(candidateText);
    } catch (error) {
      lastJsonError = error;
      continue;
    }

    for (const candidate of nestedObjectCandidates(parsed)) {
      const result = schema.safeParse(normalizeCandidate(candidate));
      if (result.success) return result.data;
      lastValidationError = result.error;
    }
  }

  if (lastValidationError) throw lastValidationError;
  const detail = lastJsonError instanceof Error ? lastJsonError.message : "no JSON object or array found";
  throw new Error(`AI provider returned invalid JSON: ${detail}`, { cause: lastJsonError });
}

export function extractAnthropicText(content: readonly unknown[]): string {
  return content
    .flatMap((block) => {
      if (!block || typeof block !== "object") return [];
      if (!("type" in block) || block.type !== "text") return [];
      if (!("text" in block) || typeof block.text !== "string") return [];
      return [block.text];
    })
    .join("\n")
    .trim();
}
