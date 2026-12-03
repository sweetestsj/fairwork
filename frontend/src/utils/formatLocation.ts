import type { JobLocation } from '../types/api';

const STATE_PATTERN = /,\s*[A-Z]{2}\b/;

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

  const city = locObj.city?.trim() || '';
  const zip = locObj.zip?.trim() || '';
  const address = locObj.address?.trim() || '';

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
        const parsed = JSON.parse(trimmed) as JobLocation;
        return {
          city: parsed.city?.trim() || '',
          zip: parsed.zip?.trim() || '',
          address: parsed.address?.trim() || '',
        };
      } catch {
        return { city: trimmed, zip: '', address: trimmed };
      }
    }
    return { city: trimmed, zip: '', address: trimmed };
  }

  return {
    city: location.city?.trim() || '',
    zip: location.zip?.trim() || '',
    address: location.address?.trim() || '',
  };
}

export function formatBudget(budget?: number | string | null): string {
  if (budget === null || budget === undefined || budget === '') {
    return 'TBD';
  }
  const numeric = Number(budget);
  if (!Number.isFinite(numeric)) {
    return 'TBD';
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: numeric % 1 === 0 ? 0 : 2,
  }).format(numeric);
}
