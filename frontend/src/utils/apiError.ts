import axios from 'axios';
import type { ApiErrorResponse } from '../types/api';

interface PlainErrorWithResponse {
  response?: {
    status?: number;
    data?: ApiErrorResponse;
  };
}

/**
 * Extracts HTTP status code from either an AxiosError or a plain mock object
 * shaped like `{ response: { status, data } }`.
 */
export function getApiErrorStatus(err: unknown): number | undefined {
  if (axios.isAxiosError(err)) {
    return err.response?.status;
  }
  if (typeof err === 'object' && err !== null && 'response' in err) {
    const response = (err as PlainErrorWithResponse).response;
    return typeof response?.status === 'number' ? response.status : undefined;
  }
  return undefined;
}

/**
 * Extracts a user-facing error message from either an AxiosError, a plain mock
 * `{ response: { data: { message, error } } }`, or a standard Error instance.
 */
export function extractApiError(err: unknown, fallback: string): string {
  if (axios.isAxiosError<ApiErrorResponse>(err)) {
    return err.response?.data?.message || err.response?.data?.error || err.message || fallback;
  }
  if (typeof err === 'object' && err !== null && 'response' in err) {
    const data = (err as PlainErrorWithResponse).response?.data;
    if (data?.message) return data.message;
    if (data?.error) return data.error;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

/**
 * Safely coerces numeric values (including Postgres NUMERIC/BIGINT strings) to finite numbers.
 */
export function toFiniteNumber(value: number | string | null | undefined, fallback = 0): number {
  if (value === null || value === undefined) {
    return fallback;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Safely formats an ISO date string into a localized display date or returns null if invalid.
 */
export function formatDisplayDate(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toLocaleDateString();
}
