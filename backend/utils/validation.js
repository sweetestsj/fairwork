// Shared strict validation and integer-cents settlement helpers for FairWork backend

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

/**
 * Strictly parse a positive finite number from number or non-empty numeric string.
 * Rejects booleans, arrays, plain objects, null, undefined, empty/whitespace strings,
 * NaN, Infinity, 0, and negative numbers.
 */
function parseStrictPositiveNumber(value) {
  if (
    typeof value === 'boolean' ||
    Array.isArray(value) ||
    (typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    return null;
  }

  const parsed = Number(value);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return parsed;
}

/**
 * Strictly parse a non-negative finite number from number or non-empty numeric string.
 */
function parseStrictNonNegativeNumber(value) {
  if (
    typeof value === 'boolean' ||
    Array.isArray(value) ||
    (typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    return null;
  }

  const parsed = Number(value);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed) || parsed < 0) {
    return null;
  }

  return parsed;
}

/**
 * Parse optional tip input from request body (`tip_cents` and/or `tip_amount`).
 * Defaults to 0 when neither field is provided.
 * - `tip_cents`: must be a non-negative safe JS integer (rejects floats, strings, booleans, arrays, null, negative).
 * - `tip_amount`: must be a non-negative finite number or strict numeric string, converted via Math.round(amount * 100).
 * - If both are supplied, they must match after rounding `tip_amount` to cents.
 */
function parseOptionalTipCents(body = {}) {
  const payload = body && typeof body === 'object' ? body : {};
  const hasTipCents = payload.tip_cents !== undefined;
  const hasTipAmount = payload.tip_amount !== undefined;

  if (!hasTipCents && !hasTipAmount) {
    return { ok: true, tipCents: 0 };
  }

  let parsedTipCents = null;
  if (hasTipCents) {
    const rawTipCents = payload.tip_cents;
    if (
      typeof rawTipCents !== 'number' ||
      !Number.isSafeInteger(rawTipCents) ||
      rawTipCents < 0
    ) {
      return {
        ok: false,
        message: 'tip_cents must be a non-negative safe integer'
      };
    }
    parsedTipCents = rawTipCents;
  }

  let convertedTipAmountCents = null;
  if (hasTipAmount) {
    const parsedTipAmount = parseStrictNonNegativeNumber(payload.tip_amount);
    if (parsedTipAmount === null) {
      return {
        ok: false,
        message: 'tip_amount must be a valid non-negative number'
      };
    }
    const cents = Math.round(parsedTipAmount * 100);
    if (!Number.isSafeInteger(cents) || cents < 0) {
      return {
        ok: false,
        message: 'tip_amount exceeds supported range'
      };
    }
    convertedTipAmountCents = cents;
  }

  if (hasTipCents && hasTipAmount && parsedTipCents !== convertedTipAmountCents) {
    return {
      ok: false,
      message: 'tip_cents and tip_amount must represent the same amount'
    };
  }

  return {
    ok: true,
    tipCents: hasTipCents ? parsedTipCents : convertedTipAmountCents
  };
}

/**
 * Exact integer-cents FairWork settlement calculation:
 * - 6% platform fee on agreed quote amount, $3.00 (300 cents) minimum
 * - 0% platform fee on tips (100% of tip goes directly to the Pro)
 * - Base pro payout clamped at 0 so pro payout is never negative even on micro-jobs
 */
function calculateSettlement(agreedAmountDollars, tipCents = 0) {
  const parsedAmount = parseStrictPositiveNumber(agreedAmountDollars);
  if (parsedAmount === null) {
    return null;
  }

  const agreed_amount_cents = Math.round(parsedAmount * 100);
  if (!Number.isSafeInteger(agreed_amount_cents) || agreed_amount_cents <= 0) {
    return null;
  }

  const platform_fee_cents = Math.max(300, Math.round(agreed_amount_cents * 0.06));
  const pro_payout_cents = Math.max(0, agreed_amount_cents - platform_fee_cents) + tipCents;
  const total_charged_cents = agreed_amount_cents + tipCents;

  return {
    agreed_amount_cents,
    platform_fee_cents,
    tip_cents: tipCents,
    pro_payout_cents,
    total_charged_cents
  };
}

module.exports = {
  UUID_REGEX,
  isValidUuid,
  parseStrictPositiveNumber,
  parseStrictNonNegativeNumber,
  parseOptionalTipCents,
  calculateSettlement
};
