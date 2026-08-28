import { createHash } from "node:crypto";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { ProposalRenderContext, ShowcaseCopy } from "@/domain/proposal";
import { normalizeEmailSubject } from "@/domain/proposal";
import {
  assertAIResponseComplete,
  extractAnthropicText,
  parseModelStructuredOutput,
} from "@/lib/ai/structured-output";
import { getAIClient } from "@/lib/integrations/anthropic/client";

export const showcaseCopySchema = z.object({
  subject: z.string().min(1).max(160),
  opening: z.string().min(1).max(700),
  propertyOverview: z.string().min(1).max(700),
  serviceHighlights: z.array(z.string().min(1).max(500)),
  nextStep: z.string().min(1).max(500),
  closing: z.string().min(1).max(300),
});

export type ProposalCopyContext = ProposalRenderContext & {
  notes: string[];
};

export type ProposalGeneration = {
  copy: ShowcaseCopy;
  provider: string;
  requestedModel: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
};

const SYSTEM_PROMPT = `You write concise, polished property-management proposal emails.

Use only the supplied, approved property facts, zone, and services. Do not invent pricing, guarantees, services, availability, dates, or property details. Return one service highlight for each supplied service, in the same order. Write plain text only: no HTML, Markdown, links, or tracking language. The opening field must begin directly with the message and must not contain a greeting, salutation, or recipient name because the template adds those. The closing must include a natural sign-off. The draft must invite a conversation and must not claim that an appointment is already scheduled.

Return exactly one JSON object with every one of these keys: subject, opening, propertyOverview, serviceHighlights, nextStep, closing. Do not rename, nest, or omit keys.`;

export const SHOWCASE_PROMPT_VERSION = `showcase-proposal-v1-${createHash("sha256")
  .update(SYSTEM_PROMPT)
  .digest("hex")
  .slice(0, 8)}`;

export function buildProposalGenerationInput(context: ProposalCopyContext): string {
  return JSON.stringify({
    recipientName: context.contactName,
    property: {
      address: context.propertyAddress,
      type: context.propertyType,
      bedrooms: context.bedrooms,
    },
    zone: context.zoneName,
    services: context.services,
  });
}

export async function generateProposalCopy(context: ProposalCopyContext): Promise<ProposalGeneration> {
  const { client, configuration } = getAIClient();
  const request = {
    model: configuration.model,
    max_tokens: 4_000,
    temperature: 0.2,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user" as const, content: buildProposalGenerationInput(context) }],
    output_config: { format: zodOutputFormat(showcaseCopySchema) },
  };

  if (configuration.provider === "openrouter") {
    const response = await client.messages.create(request);
    assertAIResponseComplete(response.stop_reason, "proposal output");
    const responseText = extractAnthropicText(response.content);
    if (!responseText) {
      throw new Error(`AI provider returned no proposal output (stop reason: ${response.stop_reason})`);
    }
    const parsedOutput = parseModelStructuredOutput(responseText, showcaseCopySchema);
    const copy: ShowcaseCopy = {
      ...parsedOutput,
      subject: normalizeEmailSubject(parsedOutput.subject),
      serviceHighlights: parsedOutput.serviceHighlights.map((value) => value.trim()),
    };

    return {
      copy,
      provider: configuration.provider,
      requestedModel: configuration.model,
      model: response.model,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };
  }

  const response = await client.messages.parse(request);
  assertAIResponseComplete(response.stop_reason, "proposal output");
  const parsedOutput = response.parsed_output;

  if (!parsedOutput) {
    throw new Error(`AI provider returned no proposal output (stop reason: ${response.stop_reason})`);
  }

  const copy: ShowcaseCopy = {
    ...parsedOutput,
    subject: normalizeEmailSubject(parsedOutput.subject),
    serviceHighlights: parsedOutput.serviceHighlights.map((value) => value.trim()),
  };

  return {
    copy,
    provider: configuration.provider,
    requestedModel: configuration.model,
    model: response.model,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
  };
}
