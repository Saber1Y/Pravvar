import type { DecisionOutcome } from "@pravvar/shared-types";

export function outcomeTone(outcome: DecisionOutcome): "ok" | "bad" | "warn" {
  if (outcome === "APPROVED") return "ok";
  if (outcome.startsWith("ESCALATED_")) return "warn";
  return "bad";
}

export function policyTone(status: string): "ok" | "bad" | "warn" {
  if (status === "ACTIVE") return "ok";
  if (status === "PAUSED") return "warn";
  return "bad";
}
