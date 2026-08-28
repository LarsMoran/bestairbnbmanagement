export type LeadIdentity = {
  contactEmail: string | null;
  contactPhone: string | null;
  propertyId: string | null;
};

export type LeadCrossReferenceReason = "email" | "phone" | "property";

export type LeadCrossReference = {
  leadId: string;
  matchedBy: LeadCrossReferenceReason[];
};

export function normalizeContactEmail(value: string | null | undefined): string | null {
  const normalized = value?.trim().toLowerCase();
  return normalized || null;
}

export function normalizeContactPhone(value: string | null | undefined): string | null {
  const normalized = value?.replace(/\D/g, "");
  return normalized || null;
}

export function crossReferenceReasons(
  incoming: LeadIdentity,
  candidate: LeadIdentity,
): LeadCrossReferenceReason[] {
  const reasons: LeadCrossReferenceReason[] = [];
  const incomingEmail = normalizeContactEmail(incoming.contactEmail);
  const candidateEmail = normalizeContactEmail(candidate.contactEmail);
  const incomingPhone = normalizeContactPhone(incoming.contactPhone);
  const candidatePhone = normalizeContactPhone(candidate.contactPhone);

  if (incomingEmail && candidateEmail === incomingEmail) reasons.push("email");
  if (incomingPhone && candidatePhone === incomingPhone) reasons.push("phone");
  if (incoming.propertyId && candidate.propertyId === incoming.propertyId) reasons.push("property");

  return reasons;
}

export function findLeadCrossReferences<T extends LeadIdentity & { id: string }>(
  incoming: LeadIdentity & { id?: string },
  candidates: readonly T[],
): LeadCrossReference[] {
  return candidates.flatMap((candidate) => {
    if (candidate.id === incoming.id) return [];
    const matchedBy = crossReferenceReasons(incoming, candidate);
    return matchedBy.length > 0 ? [{ leadId: candidate.id, matchedBy }] : [];
  });
}
