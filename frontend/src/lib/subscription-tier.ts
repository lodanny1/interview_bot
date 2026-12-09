// Keep compatibility with existing PREMIUM records while using Pro in the UI.
export type SubscriptionTier = "BASIC" | "STANDARD" | "PRO";

export function normalizeTier(value: string): SubscriptionTier {
  if (value === "PREMIUM" || value === "PRO") return "PRO";
  if (value === "STANDARD") return "STANDARD";
  return "BASIC";
}

export function tierLabel(value: string): string {
  return { BASIC: "Basic", STANDARD: "Standard", PRO: "Pro" }[normalizeTier(value)];
}
