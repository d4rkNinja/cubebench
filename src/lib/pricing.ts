import type { PricingSnapshot } from "@/types/session";

/**
 * Pricing snapshot for SubQ Snap. Source: https://subq.ai/snap (input
 * $0.04 / 1M tokens, output free), captured 2026-12-08. Stored with every run so
 * later results are not silently repriced.
 */
export const DEFAULT_PRICING: PricingSnapshot = {
  currency: "USD",
  inputPerMillionTokens: 0.04,
  outputPerMillionTokens: 0,
  source: "https://subq.ai/snap",
  capturedAt: "2026-12-08",
};

export function estimateCostUsd(
  inputTokens: number,
  pricing: PricingSnapshot = DEFAULT_PRICING,
): number {
  return (inputTokens / 1_000_000) * pricing.inputPerMillionTokens;
}
