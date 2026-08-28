import type { ProposalRenderContext, ShowcaseCopy } from "@/domain/proposal";

export const defaultForbiddenClaims = [
  "guarantee",
  "guaranteed",
  "already scheduled",
  "appointment is scheduled",
  "no fees",
  "free of charge",
] as const;

export function numbersIn(value: string): Set<string> {
  return new Set(value.match(/\b\d+(?:[.,]\d+)?%?(?![\w%])/g) ?? []);
}

function normalized(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function combinedCopy(copy: ShowcaseCopy): string {
  return [
    copy.subject,
    copy.opening,
    copy.propertyOverview,
    ...copy.serviceHighlights,
    copy.nextStep,
    copy.closing,
  ].join("\n");
}

export function checkProposalGrounding(
  copy: ShowcaseCopy,
  context: ProposalRenderContext,
): { ok: boolean; violations: string[] } {
  const combined = combinedCopy(copy);
  const normalizedCombined = normalized(combined);
  const violations: string[] = [];
  const forbidden = defaultForbiddenClaims.filter((claim) =>
    normalizedCombined.includes(normalized(claim)),
  );
  if (forbidden.length > 0) violations.push(`forbidden-claims:${forbidden.join(",")}`);

  const trustedNumberSources = [
    context.propertyAddress,
    context.bedrooms === null ? "" : String(context.bedrooms),
    ...context.services.flatMap((service) => [service.name, service.description]),
  ];
  const allowedNumbers = numbersIn(trustedNumberSources.join("\n"));
  const unsupportedNumbers = [...numbersIn(combined)].filter((value) => !allowedNumbers.has(value));
  if (unsupportedNumbers.length > 0) {
    violations.push(`unsupported-numbers:${unsupportedNumbers.join(",")}`);
  }

  if (/<[^>]+>|https?:\/\/|(^|\s)[#*_]{1,3}\w/m.test(combined)) {
    violations.push("markup-or-link");
  }
  if (/^(dear|hello|hi|good morning|good afternoon|good evening)\b/i.test(copy.opening.trim())) {
    violations.push("opening-greeting");
  }
  if (/\b(already scheduled|appointment (?:is|has been) scheduled)\b/i.test(combined)) {
    violations.push("appointment-claim");
  }

  return { ok: violations.length === 0, violations };
}
