import type { SettlementBreakdown } from '../types/api';

const PG_MAX_INT4 = 2147483647;
const STRICT_NON_NEGATIVE_DECIMAL = /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/;

/**
 * Mirrors backend/utils/validation.js calculateSettlement() using exact integer cents:
 * - 6% pre-tax platform fee with $3.00 (300 cents) minimum
 * - 0% platform fee on tips (100% of tip goes directly to the Pro)
 */
export function calculateSettlementPreview(
  agreedAmountDollars: number | string | null | undefined,
  tipCents = 0
): SettlementBreakdown | null {
  if (
    typeof tipCents !== 'number' ||
    !Number.isSafeInteger(tipCents) ||
    tipCents < 0 ||
    tipCents > PG_MAX_INT4
  ) {
    return null;
  }

  if (agreedAmountDollars === null || agreedAmountDollars === undefined) {
    return null;
  }

  const parsedDollars =
    typeof agreedAmountDollars === 'string'
      ? Number(agreedAmountDollars.trim())
      : agreedAmountDollars;

  if (!Number.isFinite(parsedDollars) || parsedDollars <= 0) {
    return null;
  }

  const agreed_amount_cents = Math.round(parsedDollars * 100);
  if (
    !Number.isSafeInteger(agreed_amount_cents) ||
    agreed_amount_cents <= 0 ||
    agreed_amount_cents > PG_MAX_INT4
  ) {
    return null;
  }

  const normalizedTipCents = tipCents === 0 ? 0 : tipCents;
  const platform_fee_cents = Math.max(300, Math.round(agreed_amount_cents * 0.06));
  const pro_payout_cents =
    Math.max(0, agreed_amount_cents - platform_fee_cents) + normalizedTipCents;
  const total_charged_cents = agreed_amount_cents + normalizedTipCents;

  if (
    total_charged_cents > PG_MAX_INT4 ||
    pro_payout_cents > PG_MAX_INT4 ||
    !Number.isSafeInteger(total_charged_cents)
  ) {
    return null;
  }

  return {
    agreed_amount_cents,
    platform_fee_cents,
    tip_cents: normalizedTipCents,
    pro_payout_cents,
    total_charged_cents,
  };
}

/**
 * Strictly parses a custom tip dollar string into integer cents.
 */
export function parseTipDollarsToCents(
  rawValue: string
): { ok: true; tipCents: number } | { ok: false; message: string } {
  const trimmed = rawValue.trim();
  if (trimmed === '') {
    return { ok: true, tipCents: 0 };
  }

  if (!STRICT_NON_NEGATIVE_DECIMAL.test(trimmed)) {
    return {
      ok: false,
      message: 'Enter a valid non-negative tip amount (up to 2 decimal places, e.g. 15 or 12.50).',
    };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return {
      ok: false,
      message: 'Tip must be $0 or greater.',
    };
  }

  const cents = Math.round(parsed * 100);
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > PG_MAX_INT4) {
    return {
      ok: false,
      message: 'Tip amount exceeds the supported payment limit.',
    };
  }

  return { ok: true, tipCents: cents === 0 ? 0 : cents };
}

/**
 * Formats integer cents as USD currency with exact 2-decimal precision (e.g. 300 -> "$3.00").
 */
export function formatCents(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) {
    return '$0.00';
  }
  const normalized = Object.is(cents, -0) ? 0 : cents;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(normalized / 100);
}
