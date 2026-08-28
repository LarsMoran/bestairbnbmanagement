export const leadStatuses = ["incoming", "scheduled", "warm", "cold"] as const;
export type LeadStatus = (typeof leadStatuses)[number];

const allowedTransitions: Record<LeadStatus, readonly LeadStatus[]> = {
  incoming: ["scheduled", "warm", "cold"],
  scheduled: ["warm", "cold"],
  warm: ["scheduled", "cold"],
  cold: ["incoming", "warm"],
};

export function canTransitionLead(from: LeadStatus, to: LeadStatus): boolean {
  return from === to || allowedTransitions[from].includes(to);
}

export function assertLeadTransition(from: LeadStatus, to: LeadStatus): void {
  if (!canTransitionLead(from, to)) {
    throw new Error(`Invalid lead transition: ${from} -> ${to}`);
  }
}

export function normalizePostalCode(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function isInsideServiceArea(postalCode: string, supportedPostalCodes: readonly string[]): boolean {
  const normalized = normalizePostalCode(postalCode);
  return supportedPostalCodes.some((candidate) => normalizePostalCode(candidate) === normalized);
}
