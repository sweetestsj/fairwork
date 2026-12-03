// Shared strict validation and integer-cents settlement helpers for FairWork backend

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STRICT_DECIMAL_REGEX = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
const PG_MAX_INT4 = 2147483647;

function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

/**
 * Strictly parse a positive finite number from number or plain-decimal string.
 * Rejects booleans, arrays, plain objects, null, undefined, empty/whitespace strings,
 * non-decimal literals (hex/binary/octal/scientific notation/signed strings),
 * NaN, Infinity, 0, and negative numbers.
 */
function parseStrictPositiveNumber(value) {
  if (
    typeof value === 'boolean' ||
    Array.isArray(value) ||
    (typeof value !== 'number' && typeof value !== 'string')
  ) {
    return null;
  }

  let parsed;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '' || !STRICT_DECIMAL_REGEX.test(trimmed)) {
      return null;
    }
    parsed = Number(trimmed);
  } else {
    parsed = value;
  }

  if (Number.isNaN(parsed) || !Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return parsed;
}

/**
 * Strictly parse a non-negative finite number from number or plain-decimal string.
 * Normalizes -0 to +0 so negative zero never leaks downstream.
 */
function parseStrictNonNegativeNumber(value) {
  if (
    typeof value === 'boolean' ||
    Array.isArray(value) ||
    (typeof value !== 'number' && typeof value !== 'string')
  ) {
    return null;
  }

  let parsed;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '' || !STRICT_DECIMAL_REGEX.test(trimmed)) {
      return null;
    }
    parsed = Number(trimmed);
  } else {
    parsed = value;
  }

  if (Number.isNaN(parsed) || !Number.isFinite(parsed) || parsed < 0) {
    return null;
  }

  return parsed === 0 ? 0 : parsed;
}

/**
 * Parse optional tip input from request body (`tip_cents` and/or `tip_amount`).
 * Defaults to 0 when neither field is provided.
 * - `tip_cents`: must be a non-negative safe JS integer within PG INT4 bounds (<= 2147483647).
 * - `tip_amount`: must be a non-negative finite number or strict plain-decimal string,
 *   converted via Math.round(amount * 100) and bounded to PG INT4 max (<= 2147483647).
 * - If both are supplied, they must match after rounding `tip_amount` to cents.
 * - Normalizes -0 to +0.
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
      rawTipCents < 0 ||
      rawTipCents > PG_MAX_INT4
    ) {
      return {
        ok: false,
        message: 'tip_cents must be a non-negative integer within supported range'
      };
    }
    parsedTipCents = rawTipCents === 0 ? 0 : rawTipCents;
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
    const rawConvertedCents = Math.round(parsedTipAmount * 100);
    const convertedTipCents = rawConvertedCents === 0 ? 0 : rawConvertedCents;
    if (
      !Number.isSafeInteger(convertedTipCents) ||
      convertedTipCents < 0 ||
      convertedTipCents > PG_MAX_INT4
    ) {
      return {
        ok: false,
        message: 'tip_amount exceeds supported range'
      };
    }
    convertedTipAmountCents = convertedTipCents;
  }

  if (hasTipCents && hasTipAmount && parsedTipCents !== convertedTipAmountCents) {
    return {
      ok: false,
      message: 'tip_cents and tip_amount must represent the same amount'
    };
  }

  const finalTipCents = hasTipCents ? parsedTipCents : convertedTipAmountCents;
  return {
    ok: true,
    tipCents: finalTipCents === 0 ? 0 : finalTipCents
  };
}

/**
 * Exact integer-cents FairWork settlement calculation:
 * - 6% platform fee on agreed quote amount, $3.00 (300 cents) minimum
 * - 0% platform fee on tips (100% of tip goes directly to the Pro)
 * - Base pro payout clamped at 0 so pro payout is never negative even on micro-jobs
 * - All 5 integer-cent outputs validated to be non-negative safe integers <= PG_MAX_INT4
 */
function calculateSettlement(agreedAmountDollars, tipCents = 0) {
  if (
    typeof tipCents !== 'number' ||
    !Number.isSafeInteger(tipCents) ||
    tipCents < 0 ||
    tipCents > PG_MAX_INT4
  ) {
    return null;
  }
  const normalizedTipCents = tipCents === 0 ? 0 : tipCents;

  const parsedAmount = parseStrictPositiveNumber(agreedAmountDollars);
  if (parsedAmount === null) {
    return null;
  }

  const agreed_amount_cents = Math.round(parsedAmount * 100);
  if (
    !Number.isSafeInteger(agreed_amount_cents) ||
    agreed_amount_cents <= 0 ||
    agreed_amount_cents > PG_MAX_INT4
  ) {
    return null;
  }

  const platform_fee_cents = Math.max(300, Math.round(agreed_amount_cents * 0.06));
  const pro_payout_cents = Math.max(0, agreed_amount_cents - platform_fee_cents) + normalizedTipCents;
  const total_charged_cents = agreed_amount_cents + normalizedTipCents;

  const settlementValues = [
    agreed_amount_cents,
    platform_fee_cents,
    normalizedTipCents,
    pro_payout_cents,
    total_charged_cents
  ];

  if (
    settlementValues.some(
      (v) => !Number.isSafeInteger(v) || v < 0 || v > PG_MAX_INT4
    )
  ) {
    return null;
  }

  return {
    agreed_amount_cents,
    platform_fee_cents,
    tip_cents: normalizedTipCents,
    pro_payout_cents,
    total_charged_cents
  };
}

module.exports = {
  UUID_REGEX,
  STRICT_DECIMAL_REGEX,
  PG_MAX_INT4,
  isValidUuid,
  parseStrictPositiveNumber,
  parseStrictNonNegativeNumber,
  parseOptionalTipCents,
  calculateSettlement
};
