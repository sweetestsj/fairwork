import type { JobLocation } from '../types/api';

const STATE_PATTERN = /,\s*[A-Z]{2}\b/;

const toTrimmedString = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';

/**
 * Formats either a structured JSONB JobLocation ({ city, zip, address })
 * or a legacy string location into a clean Denton County display string
 * such as "Denton, TX 76201".
 */
export function formatLocation(
  location?: JobLocation | string | null,
  fallback = 'Denton County, TX'
): string {
  if (!location) {
    return fallback;
  }

  let locObj: JobLocation | null = null;

  if (typeof location === 'string') {
    const trimmed = location.trim();
    if (!trimmed) {
      return fallback;
    }

    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed) as JobLocation;
        if (parsed && typeof parsed === 'object') {
          locObj = parsed;
        }
      } catch {
        return trimmed;
      }
    } else {
      return trimmed;
    }
  } else if (typeof location === 'object') {
    locObj = location;
  }

  if (!locObj) {
    return fallback;
  }

  const city = toTrimmedString(locObj.city);
  const zip = toTrimmedString(locObj.zip);
  const address = toTrimmedString(locObj.address);

  if (city && zip) {
    const cityWithState = STATE_PATTERN.test(city) ? city : `${city}, TX`;
    return `${cityWithState} ${zip}`;
  }

  if (city) {
    return STATE_PATTERN.test(city) ? city : `${city}, TX`;
  }

  if (address && zip) {
    return `${address}, TX ${zip}`;
  }

  if (address) {
    return address;
  }

  if (zip) {
    return `TX ${zip}`;
  }

  return fallback;
}

/**
 * Extracts editable { city, zip, address } fields from a JobLocation or legacy string.
 */
export function parseLocationFields(location?: JobLocation | string | null): {
  city: string;
  zip: string;
  address: string;
} {
  if (!location) {
    return { city: '', zip: '', address: '' };
  }

  if (typeof location === 'string') {
    const trimmed = location.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed) as JobLocation | null;
        if (parsed && typeof parsed === 'object') {
          return {
            city: toTrimmedString(parsed.city),
            zip: toTrimmedString(parsed.zip),
            address: toTrimmedString(parsed.address),
          };
        }
        return { city: trimmed, zip: '', address: trimmed };
      } catch {
        return { city: trimmed, zip: '', address: trimmed };
      }
    }
    return { city: trimmed, zip: '', address: trimmed };
  }

  return {
    city: toTrimmedString(location.city),
    zip: toTrimmedString(location.zip),
    address: toTrimmedString(location.address),
  };
}

export function formatBudget(budget?: number | string | null): string {
  if (budget === null || budget === undefined) {
    return 'TBD';
  }
  if (typeof budget === 'string' && budget.trim() === '') {
    return 'TBD';
  }
  const numeric = Number(budget);
  if (!Number.isFinite(numeric)) {
    return 'TBD';
  }
  const normalized = Object.is(numeric, -0) || Math.abs(numeric) < 0.005 ? 0 : numeric;
  const isWholeDollar = Number.isInteger(Number(normalized.toFixed(2)));
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: isWholeDollar ? 0 : 2,
    maximumFractionDigits: isWholeDollar ? 0 : 2,
  }).format(normalized);
}
