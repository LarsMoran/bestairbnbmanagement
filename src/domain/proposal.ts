export type ProposalService = {
  name: string;
  description: string;
};

export type ShowcaseCopy = {
  subject: string;
  opening: string;
  propertyOverview: string;
  serviceHighlights: string[];
  nextStep: string;
  closing: string;
};

export type ProposalRenderContext = {
  contactName: string | null;
  propertyAddress: string;
  propertyType: string | null;
  bedrooms: number | null;
  zoneName: string;
  services: ProposalService[];
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normalizeEmailSubject(value: string): string {
  return value.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
}

export function normalizeProposalOpening(value: string): string {
  const lines = value
    .trim()
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (/^(dear|hello|hi|good (morning|afternoon|evening))\b/i.test(lines[0] ?? "")) {
    lines.shift();
  }
  return lines.join(" ").trim();
}

export function normalizeProposalClosing(value: string): string {
  const closing = value.trim();
  return /best airbnb management/i.test(closing)
    ? closing
    : `${closing}${closing ? "\n" : ""}Best Airbnb Management`;
}

function propertyFacts(context: ProposalRenderContext): string[] {
  return [
    context.propertyAddress,
    context.propertyType,
    context.bedrooms === null ? null : `${context.bedrooms} bedroom${context.bedrooms === 1 ? "" : "s"}`,
    context.zoneName,
  ].filter((value): value is string => Boolean(value));
}

function serviceBenefit(copy: ShowcaseCopy, service: ProposalService, index: number): string {
  return copy.serviceHighlights[index]?.trim() || service.description;
}

function emailFrame(content: string): string {
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f4f7f5;font-family:Arial,Helvetica,sans-serif;color:#16302a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f7f5;padding:32px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border:1px solid #dce5e1;border-radius:18px;overflow:hidden;">
            <tr><td style="background:#163f35;padding:26px 32px;color:#ffffff;"><div style="font-size:12px;letter-spacing:1.8px;text-transform:uppercase;opacity:.75;">Best Airbnb Management</div><div style="font-size:25px;font-weight:700;margin-top:8px;">A tailored plan for your property</div></td></tr>
            <tr><td style="padding:32px;line-height:1.65;font-size:15px;">${content}</td></tr>
            <tr><td style="padding:20px 32px;background:#eef5f2;color:#517067;font-size:12px;">Prepared for your review. No email has been sent automatically.</td></tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function renderShowcaseProposal(copy: ShowcaseCopy, context: ProposalRenderContext) {
  const greeting = context.contactName?.trim() ? `Hello ${context.contactName.trim()},` : "Hello,";
  const opening = normalizeProposalOpening(copy.opening);
  const closing = normalizeProposalClosing(copy.closing);
  const facts = propertyFacts(context)
    .map(
      (fact) =>
        `<span style="display:inline-block;margin:0 8px 8px 0;padding:6px 10px;background:#eef5f2;border-radius:999px;font-size:13px;">${escapeHtml(fact)}</span>`,
    )
    .join("");
  const serviceCards = context.services
    .map(
      (service, index) => `<tr>
        <td style="padding:0 0 12px;">
          <div style="border:1px solid #dce5e1;border-radius:12px;padding:16px;">
            <div style="font-weight:700;color:#163f35;">${escapeHtml(service.name)}</div>
            <div style="margin-top:5px;color:#51625d;">${escapeHtml(serviceBenefit(copy, service, index))}</div>
          </div>
        </td>
      </tr>`,
    )
    .join("");
  const content = `
    <p style="margin:0 0 18px;font-size:17px;font-weight:600;">${escapeHtml(greeting)}</p>
    ${opening ? `<p style="margin:0 0 18px;">${escapeHtml(opening)}</p>` : ""}
    <p style="margin:0 0 16px;">${escapeHtml(copy.propertyOverview)}</p>
    <div style="margin:0 0 20px;">${facts}</div>
    <h2 style="margin:24px 0 14px;font-size:18px;color:#163f35;">Services available in ${escapeHtml(context.zoneName)}</h2>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${serviceCards}</table>
    <p style="margin:22px 0 18px;">${escapeHtml(copy.nextStep)}</p>
    <p style="margin:0;white-space:pre-line;">${escapeHtml(closing)}</p>`;

  const textBody = [
    greeting,
    opening,
    copy.propertyOverview,
    `Property: ${propertyFacts(context).join(" | ")}`,
    `Services available in ${context.zoneName}:`,
    ...context.services.map(
      (service, index) => `- ${service.name}: ${serviceBenefit(copy, service, index)}`,
    ),
    copy.nextStep,
    closing,
  ].filter(Boolean).join("\n\n");

  return {
    subject: normalizeEmailSubject(copy.subject),
    htmlBody: emailFrame(content),
    textBody,
  };
}

export function renderEditedProposalHtml(textBody: string): string {
  const content = textBody
    .trim()
    .split(/\n{2,}/)
    .map(
      (paragraph) =>
        `<p style="margin:0 0 18px;white-space:pre-line;">${escapeHtml(paragraph.trim())}</p>`,
    )
    .join("");

  return emailFrame(content);
}
