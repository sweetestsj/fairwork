import React from 'react';
import axios, {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { render, type RenderResult } from '@testing-library/react';
import { vi } from 'vitest';
import App from '../../../App';
import { api } from '../../../services/api';

// ============================================================================
// Canonical Local DTO Types (derived strictly from PROJECT.md § Interface Contracts)
// ============================================================================

export type SimUserRole = 'homeowner' | 'pro' | 'admin';

export interface SimUser {
  id: string;
  name: string;
  email: string;
  role: SimUserRole;
  created_at: string;
  updated_at: string;
}

export interface SimService {
  id: string;
  name: string;
  description: string;
  category: string;
  estimated_duration: number;
}

export interface SimJobLocation {
  city?: string;
  zip?: string;
  address?: string;
}

export type SimJobStatus = 'open' | 'in_progress' | 'completed' | 'cancelled';

export interface SimJob {
  id: string;
  homeowner_id: string;
  homeowner_name: string;
  provider_name: string;
  service_id: string;
  service_name: string;
  category: string;
  title: string;
  description: string;
  budget: number;
  location: SimJobLocation;
  status: SimJobStatus;
  quote_count: number;
  accepted_quote_id: string | null;
  assigned_pro_id: string | null;
  agreed_amount_cents: number | null;
  platform_fee_cents: number | null;
  tip_cents: number | null;
  pro_payout_cents: number | null;
  total_charged_cents: number | null;
  completed_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SimProProfile {
  user_id: string;
  business_name: string;
  license_number: string | null;
  verified: boolean;
  certificate_of_insurance: string | null;
  business_registration: string | null;
  rating: number;
  completed_jobs: number;
  created_at: string;
  updated_at: string;
}

export interface SimPublicProSummary {
  user_id: string;
  name: string;
  business_name: string;
  license_number: string | null;
  verified: boolean;
  rating: number;
  completed_jobs: number;
  review_count: number;
  created_at: string;
}

export type SimQuoteStatus = 'active' | 'accepted' | 'declined';

export interface SimQuote {
  id: string;
  job_id: string;
  pro_id: string;
  amount: number;
  description: string;
  status: SimQuoteStatus;
  submitted_at: string;
}

export interface SimQuoteWithPro extends SimQuote {
  business_name: string;
  pro_name: string;
  verified: boolean;
  rating: number;
  completed_jobs: number;
}

export interface SimProQuoteSummary extends SimQuote {
  job_title: string;
  job_status: SimJobStatus;
  category: string;
  service_name: string;
  location: SimJobLocation;
  budget: number;
}

export interface SimSettlement {
  agreed_amount_cents: number;
  platform_fee_cents: number;
  tip_cents: number;
  pro_payout_cents: number;
  total_charged_cents: number;
  paid_at: string;
}

export interface SimReview {
  id: string;
  job_id: string;
  pro_id: string;
  homeowner_id: string;
  reviewer_id: string;
  reviewee_id: string;
  rating: number;
  comment: string;
  created_at: string;
}

export interface SimReviewWithContext {
  id: string;
  job_id: string;
  job_title: string;
  service_name: string;
  reviewer_name: string;
  rating: number;
  comment: string;
  created_at: string;
}

export interface SimRecordedRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: unknown;
  status: number;
}

export interface SeedUserInput {
  id?: string;
  name: string;
  email: string;
  password?: string;
  role: SimUserRole;
  created_at?: string;
}

export interface SeedProInput {
  user_id: string;
  business_name: string;
  license_number?: string | null;
  verified?: boolean;
  certificate_of_insurance?: string | null;
  business_registration?: string | null;
  rating?: number;
  completed_jobs?: number;
  created_at?: string;
}

export interface SeedJobInput {
  id?: string;
  homeowner_id: string;
  service_id?: string;
  service_name?: string;
  title: string;
  description: string;
  budget: number;
  location?: SimJobLocation | string;
  status?: SimJobStatus;
  created_at?: string;
}

export interface SeedQuoteInput {
  id?: string;
  job_id: string;
  pro_id: string;
  amount: number;
  description: string;
  status?: SimQuoteStatus;
  submitted_at?: string;
}

export interface SeedReviewInput {
  id?: string;
  job_id: string;
  rating: number;
  comment?: string;
  created_at?: string;
}

interface InternalUserRecord extends SimUser {
  password: string;
}

interface InternalJobRecord {
  id: string;
  homeowner_id: string;
  service_id: string;
  title: string;
  description: string;
  budget: number;
  location: SimJobLocation;
  status: SimJobStatus;
  accepted_quote_id: string | null;
  assigned_pro_id: string | null;
  agreed_amount_cents: number | null;
  platform_fee_cents: number | null;
  tip_cents: number | null;
  pro_payout_cents: number | null;
  total_charged_cents: number | null;
  completed_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

interface NextFailureRule {
  method: string;
  pathPattern: RegExp;
  status: number;
  body: Record<string, unknown>;
}

interface SimHttpResponse {
  status: number;
  data: unknown;
}

// ============================================================================
// Canonical 7 Denton County Launch Services
// ============================================================================

export const CANONICAL_LAUNCH_SERVICES: readonly SimService[] = [
  {
    id: '11111111-1111-4111-8111-000000000001',
    name: 'Pressure Washing',
    description: 'Driveways, patios, walkways, and exterior siding pressure washing across Denton County.',
    category: 'Exterior Cleaning',
    estimated_duration: 120,
  },
  {
    id: '11111111-1111-4111-8111-000000000002',
    name: 'Window Cleaning',
    description: 'Interior and exterior streak-free window, track, and screen cleaning.',
    category: 'Exterior Cleaning',
    estimated_duration: 90,
  },
  {
    id: '11111111-1111-4111-8111-000000000003',
    name: 'Junk Removal',
    description: 'Garage cleanouts, bulky furniture hauling, and responsible debris disposal.',
    category: 'Hauling & Cleanup',
    estimated_duration: 90,
  },
  {
    id: '11111111-1111-4111-8111-000000000004',
    name: 'Drywall Patch & Repair',
    description: 'Hole patching, texture matching, taping, and paint-ready drywall restoration.',
    category: 'Interior Repair',
    estimated_duration: 120,
  },
  {
    id: '11111111-1111-4111-8111-000000000005',
    name: 'Knob & Lock Install/Replace',
    description: 'Deadbolt, smart lock, and interior/exterior door knob installation or replacement.',
    category: 'Handyman & Hardware',
    estimated_duration: 60,
  },
  {
    id: '11111111-1111-4111-8111-000000000006',
    name: 'Tree & Bush Trimming',
    description: 'Ornamental shrub shaping, limb pruning, and Denton yard brush cleanup.',
    category: 'Lawn & Yard',
    estimated_duration: 120,
  },
  {
    id: '11111111-1111-4111-8111-000000000007',
    name: 'Gutter Cleaning',
    description: 'Roofline gutter debris clearing, downspout flushing, and drainage inspection.',
    category: 'Exterior Cleaning',
    estimated_duration: 90,
  },
] as const;

const ALLOWED_CREDENTIAL_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);
const MAX_CREDENTIAL_FILE_BYTES = 5 * 1024 * 1024;

// ============================================================================
// Pure Settlement Math (Integer Cents — Zero Floating-Point Drift)
// ============================================================================

export function calculateSettlementCents(
  agreedAmountDollars: number,
  tipCents = 0
): Omit<SimSettlement, 'paid_at'> {
  const agreed_amount_cents = Math.round(Number(agreedAmountDollars) * 100);
  const platform_fee_cents = Math.max(300, Math.round(agreed_amount_cents * 0.06));
  const pro_payout_cents = Math.max(0, agreed_amount_cents - platform_fee_cents) + tipCents;
  const total_charged_cents = agreed_amount_cents + tipCents;

  return {
    agreed_amount_cents,
    platform_fee_cents,
    tip_cents: tipCents,
    pro_payout_cents,
    total_charged_cents,
  };
}

function normalizeLocation(raw: unknown): SimJobLocation {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    const normalized: SimJobLocation = {};
    if (typeof obj.city === 'string' && obj.city.trim()) {
      normalized.city = obj.city.trim();
    }
    if (typeof obj.zip === 'string' && obj.zip.trim()) {
      normalized.zip = obj.zip.trim();
    }
    if (typeof obj.address === 'string' && obj.address.trim()) {
      normalized.address = obj.address.trim();
    }
    return normalized;
  }
  if (typeof raw === 'string' && raw.trim()) {
    return { address: raw.trim() };
  }
  return {};
}

function toPublicUser(u: InternalUserRecord): SimUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    created_at: u.created_at,
    updated_at: u.updated_at,
  };
}

interface FormDataLike {
  get: (name: string) => unknown;
  getAll: (name: string) => unknown[];
}

interface FileLike {
  name: string;
  type: string;
  size: number;
}

function isFormDataLike(raw: unknown): raw is FormDataLike {
  return (
    raw !== null &&
    typeof raw === 'object' &&
    typeof (raw as Partial<FormDataLike>).get === 'function' &&
    typeof (raw as Partial<FormDataLike>).getAll === 'function'
  );
}

function isFileLike(raw: unknown): raw is FileLike {
  return (
    raw !== null &&
    typeof raw === 'object' &&
    typeof (raw as Partial<FileLike>).name === 'string' &&
    typeof (raw as Partial<FileLike>).type === 'string' &&
    typeof (raw as Partial<FileLike>).size === 'number'
  );
}

function parseJsonBody(raw: unknown): Record<string, unknown> {
  if (raw === null || raw === undefined) {
    return {};
  }
  if (typeof raw === 'string') {
    if (!raw.trim()) return {};
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object' && !isFormDataLike(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

function extractHeaders(rawHeaders: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!rawHeaders) return result;

  if (rawHeaders instanceof Headers) {
    rawHeaders.forEach((value, key) => {
      result[key.toLowerCase()] = value;
    });
    return result;
  }

  if (rawHeaders instanceof AxiosHeaders) {
    const plain = rawHeaders.toJSON();
    for (const [k, v] of Object.entries(plain)) {
      if (v !== undefined && v !== null) {
        result[k.toLowerCase()] = String(v);
      }
    }
    return result;
  }

  if (typeof rawHeaders === 'object') {
    for (const [k, v] of Object.entries(rawHeaders as Record<string, unknown>)) {
      if (v !== undefined && v !== null) {
        result[k.toLowerCase()] = String(v);
      }
    }
  }
  return result;
}

// ============================================================================
// FairWork Stateful API Simulator
// ============================================================================

export class FairWorkApiSimulator {
  private seq = 1;
  private clockMs = Date.parse('2026-06-01T12:00:00.000Z');
  private readonly services: SimService[] = CANONICAL_LAUNCH_SERVICES.map((s) => ({ ...s }));
  private readonly users = new Map<string, InternalUserRecord>();
  private readonly tokens = new Map<string, string>();
  private readonly pros = new Map<string, SimProProfile>();
  private readonly jobs = new Map<string, InternalJobRecord>();
  private readonly quotes = new Map<string, SimQuote>();
  private readonly reviews = new Map<string, SimReview>();
  private readonly requests: SimRecordedRequest[] = [];
  private readonly failureRules: NextFailureRule[] = [];

  private nextUuid(prefix = '00000000'): string {
    const num = String(this.seq++).padStart(12, '0');
    return `${prefix}-1111-4111-8111-${num}`;
  }

  private nextIsoTimestamp(explicit?: string): string {
    if (explicit) return explicit;
    this.clockMs += 1000;
    return new Date(this.clockMs).toISOString();
  }

  private issueToken(userId: string): string {
    const token = `fairwork-sim-jwt-${userId}-${this.seq++}`;
    this.tokens.set(token, userId);
    return token;
  }

  public getServices(): SimService[] {
    return this.services.map((s) => ({ ...s }));
  }

  public getServiceByName(name: string): SimService {
    const found = this.services.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (!found) {
      throw new Error(`Unknown launch service: ${name}`);
    }
    return { ...found };
  }

  public getRequests(): SimRecordedRequest[] {
    return [...this.requests];
  }

  public getJobsState(): SimJob[] {
    return Array.from(this.jobs.values()).map((j) => this.hydrateJob(j));
  }

  public getJobState(jobId: string): SimJob | undefined {
    const job = this.jobs.get(jobId);
    return job ? this.hydrateJob(job) : undefined;
  }

  public getQuotesState(): SimQuote[] {
    return Array.from(this.quotes.values()).map((q) => ({ ...q }));
  }

  public getReviewsState(): SimReview[] {
    return Array.from(this.reviews.values()).map((r) => ({ ...r }));
  }

  public getProState(userId: string): SimProProfile | undefined {
    const pro = this.pros.get(userId);
    return pro ? { ...pro } : undefined;
  }

  public failNextRequest(
    method: string,
    pathPattern: RegExp | string,
    status: number,
    body: Record<string, unknown>
  ): void {
    const regex = typeof pathPattern === 'string' ? new RegExp(`^${pathPattern}$`) : pathPattern;
    this.failureRules.push({
      method: method.toUpperCase(),
      pathPattern: regex,
      status,
      body,
    });
  }

  // ---------- Seeding Helpers ----------

  public seedUser(input: SeedUserInput): { user: SimUser; token: string } {
    const id = input.id ?? this.nextUuid('22222222');
    const ts = this.nextIsoTimestamp(input.created_at);
    const record: InternalUserRecord = {
      id,
      name: input.name,
      email: input.email.toLowerCase(),
      password: input.password ?? 'Password123!',
      role: input.role,
      created_at: ts,
      updated_at: ts,
    };
    this.users.set(id, record);
    const token = this.issueToken(id);
    return { user: toPublicUser(record), token };
  }

  public getTokenFor(email: string): string {
    const normalized = email.toLowerCase();
    for (const user of this.users.values()) {
      if (user.email === normalized) {
        for (const [token, userId] of this.tokens.entries()) {
          if (userId === user.id) return token;
        }
        return this.issueToken(user.id);
      }
    }
    throw new Error(`No seeded user found with email ${email}`);
  }

  public loginAs(email: string): string {
    const token = this.getTokenFor(email);
    localStorage.setItem('token', token);
    return token;
  }

  public seedPro(input: SeedProInput): SimProProfile {
    const ts = this.nextIsoTimestamp(input.created_at);
    const profile: SimProProfile = {
      user_id: input.user_id,
      business_name: input.business_name,
      license_number: input.license_number ?? null,
      verified: input.verified ?? false,
      certificate_of_insurance: input.certificate_of_insurance ?? null,
      business_registration: input.business_registration ?? null,
      rating: input.rating ?? 0,
      completed_jobs: input.completed_jobs ?? 0,
      created_at: ts,
      updated_at: ts,
    };
    this.pros.set(input.user_id, profile);
    return { ...profile };
  }

  public verifyPro(userId: string, verified = true): SimProProfile {
    const existing = this.pros.get(userId);
    if (!existing) {
      throw new Error(`Cannot verify non-existent pro profile for user ${userId}`);
    }
    existing.verified = verified;
    existing.updated_at = this.nextIsoTimestamp();
    return { ...existing };
  }

  public seedJob(input: SeedJobInput): SimJob {
    const service =
      (input.service_id && this.services.find((s) => s.id === input.service_id)) ||
      (input.service_name &&
        this.services.find((s) => s.name.toLowerCase() === input.service_name!.toLowerCase())) ||
      this.services[0];

    const id = input.id ?? this.nextUuid('33333333');
    const ts = this.nextIsoTimestamp(input.created_at);
    const record: InternalJobRecord = {
      id,
      homeowner_id: input.homeowner_id,
      service_id: service.id,
      title: input.title,
      description: input.description,
      budget: Number(input.budget),
      location: normalizeLocation(input.location ?? { city: 'Denton', zip: '76201' }),
      status: input.status ?? 'open',
      accepted_quote_id: null,
      assigned_pro_id: null,
      agreed_amount_cents: null,
      platform_fee_cents: null,
      tip_cents: null,
      pro_payout_cents: null,
      total_charged_cents: null,
      completed_at: null,
      paid_at: null,
      created_at: ts,
      updated_at: ts,
    };
    this.jobs.set(id, record);
    return this.hydrateJob(record);
  }

  public seedQuote(input: SeedQuoteInput): SimQuote {
    const id = input.id ?? this.nextUuid('44444444');
    const quote: SimQuote = {
      id,
      job_id: input.job_id,
      pro_id: input.pro_id,
      amount: Number(input.amount),
      description: input.description,
      status: input.status ?? 'active',
      submitted_at: this.nextIsoTimestamp(input.submitted_at),
    };
    this.quotes.set(id, quote);

    if (quote.status === 'accepted') {
      const job = this.jobs.get(input.job_id);
      if (job) {
        job.accepted_quote_id = quote.id;
        job.assigned_pro_id = quote.pro_id;
        if (job.status === 'open') {
          job.status = 'in_progress';
        }
      }
    }

    return { ...quote };
  }

  public completeJob(jobId: string, tipCents = 0): { job: SimJob; settlement: SimSettlement } {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`Job not found: ${jobId}`);
    const acceptedQuote = Array.from(this.quotes.values()).find(
      (q) => q.job_id === jobId && q.status === 'accepted'
    );
    if (!acceptedQuote) {
      throw new Error(`No accepted quote found for job ${jobId}`);
    }

    const calc = calculateSettlementCents(acceptedQuote.amount, tipCents);
    const now = this.nextIsoTimestamp();
    job.status = 'completed';
    job.accepted_quote_id = acceptedQuote.id;
    job.assigned_pro_id = acceptedQuote.pro_id;
    job.agreed_amount_cents = calc.agreed_amount_cents;
    job.platform_fee_cents = calc.platform_fee_cents;
    job.tip_cents = calc.tip_cents;
    job.pro_payout_cents = calc.pro_payout_cents;
    job.total_charged_cents = calc.total_charged_cents;
    job.completed_at = now;
    job.paid_at = now;
    job.updated_at = now;

    const pro = this.pros.get(acceptedQuote.pro_id);
    if (pro) {
      pro.completed_jobs += 1;
      pro.updated_at = now;
    }

    return {
      job: this.hydrateJob(job),
      settlement: {
        ...calc,
        paid_at: now,
      },
    };
  }

  public seedReview(input: SeedReviewInput): SimReview {
    const job = this.jobs.get(input.job_id);
    if (!job) throw new Error(`Job not found: ${input.job_id}`);
    if (!job.assigned_pro_id) {
      throw new Error(`Job ${input.job_id} has no assigned pro`);
    }
    const id = input.id ?? this.nextUuid('55555555');
    const review: SimReview = {
      id,
      job_id: job.id,
      pro_id: job.assigned_pro_id,
      homeowner_id: job.homeowner_id,
      reviewer_id: job.homeowner_id,
      reviewee_id: job.assigned_pro_id,
      rating: input.rating,
      comment: input.comment ?? '',
      created_at: this.nextIsoTimestamp(input.created_at),
    };
    this.reviews.set(id, review);
    this.recalculateProRating(job.assigned_pro_id);
    return { ...review };
  }

  // ---------- Internal Hydration & Computation ----------

  private hydrateJob(job: InternalJobRecord): SimJob {
    const homeowner = this.users.get(job.homeowner_id);
    const service = this.services.find((s) => s.id === job.service_id);
    const quoteCount = Array.from(this.quotes.values()).filter((q) => q.job_id === job.id).length;
    const homeownerName = homeowner?.name ?? 'Homeowner';

    return {
      id: job.id,
      homeowner_id: job.homeowner_id,
      homeowner_name: homeownerName,
      provider_name: homeownerName,
      service_id: job.service_id,
      service_name: service?.name ?? 'General Service',
      category: service?.category ?? 'General',
      title: job.title,
      description: job.description,
      budget: job.budget,
      location: { ...job.location },
      status: job.status,
      quote_count: quoteCount,
      accepted_quote_id: job.accepted_quote_id,
      assigned_pro_id: job.assigned_pro_id,
      agreed_amount_cents: job.agreed_amount_cents,
      platform_fee_cents: job.platform_fee_cents,
      tip_cents: job.tip_cents,
      pro_payout_cents: job.pro_payout_cents,
      total_charged_cents: job.total_charged_cents,
      completed_at: job.completed_at,
      paid_at: job.paid_at,
      created_at: job.created_at,
      updated_at: job.updated_at,
    };
  }

  private hydrateQuoteWithPro(quote: SimQuote): SimQuoteWithPro {
    const proUser = this.users.get(quote.pro_id);
    const proProfile = this.pros.get(quote.pro_id);
    return {
      ...quote,
      business_name: proProfile?.business_name ?? proUser?.name ?? 'DFW Pro',
      pro_name: proUser?.name ?? 'DFW Pro',
      verified: proProfile?.verified ?? false,
      rating: proProfile?.rating ?? 0,
      completed_jobs: proProfile?.completed_jobs ?? 0,
    };
  }

  private toPublicProSummary(profile: SimProProfile): SimPublicProSummary {
    const user = this.users.get(profile.user_id);
    const reviewCount = Array.from(this.reviews.values()).filter(
      (r) => r.pro_id === profile.user_id
    ).length;

    return {
      user_id: profile.user_id,
      name: user?.name ?? profile.business_name,
      business_name: profile.business_name,
      license_number: profile.license_number,
      verified: profile.verified,
      rating: profile.rating,
      completed_jobs: profile.completed_jobs,
      review_count: reviewCount,
      created_at: profile.created_at,
    };
  }

  private recalculateProRating(proId: string): void {
    const pro = this.pros.get(proId);
    if (!pro) return;
    const proReviews = Array.from(this.reviews.values()).filter((r) => r.pro_id === proId);
    if (proReviews.length === 0) {
      pro.rating = 0;
    } else {
      const avg = proReviews.reduce((acc, r) => acc + r.rating, 0) / proReviews.length;
      pro.rating = Number(avg.toFixed(2));
    }
    pro.updated_at = this.nextIsoTimestamp();
  }

  private authenticate(headers: Record<string, string>): InternalUserRecord | null {
    const auth = headers['authorization'];
    if (!auth || !auth.toLowerCase().startsWith('bearer ')) {
      return null;
    }
    const token = auth.slice(7).trim();
    const userId = this.tokens.get(token);
    if (!userId) return null;
    return this.users.get(userId) ?? null;
  }

  // ---------- Main HTTP Router ----------

  public handleRequest(
    rawMethod: string,
    rawUrl: string,
    rawHeaders: Record<string, string>,
    rawBody: unknown,
    explicitParams?: Record<string, unknown>
  ): SimHttpResponse {
    const method = rawMethod.toUpperCase();
    const parsedUrl = new URL(rawUrl, 'http://localhost:3000');
    const query: Record<string, string> = {};
    parsedUrl.searchParams.forEach((v, k) => {
      query[k] = v;
    });
    if (explicitParams) {
      for (const [k, v] of Object.entries(explicitParams)) {
        if (v !== undefined && v !== null && String(v) !== '') {
          query[k] = String(v);
        }
      }
    }

    // Normalize path: strip leading /api prefix so both /api/jobs and /jobs (legacy) route cleanly
    let path = parsedUrl.pathname.replace(/\/+$/, '') || '/';
    if (path === '/api') {
      path = '/';
    } else if (path.startsWith('/api/')) {
      path = path.slice(4);
    }

    // Check failure injection rules
    const failIdx = this.failureRules.findIndex(
      (r) => r.method === method && r.pathPattern.test(path)
    );
    if (failIdx >= 0) {
      const rule = this.failureRules.splice(failIdx, 1)[0];
      const res: SimHttpResponse = { status: rule.status, data: rule.body };
      this.requests.push({ method, path, query, headers: rawHeaders, body: rawBody, status: res.status });
      return res;
    }

    const res = this.route(method, path, query, rawHeaders, rawBody);
    this.requests.push({ method, path, query, headers: rawHeaders, body: rawBody, status: res.status });
    return res;
  }

  private route(
    method: string,
    path: string,
    query: Record<string, string>,
    headers: Record<string, string>,
    rawBody: unknown
  ): SimHttpResponse {
    // Health
    if (method === 'GET' && path === '/health') {
      return { status: 200, data: { status: 'ok' } };
    }

    // ---- Services ----
    if (method === 'GET' && path === '/services') {
      let data = this.getServices();
      if (query.category && query.category.trim()) {
        const needle = query.category.trim().toLowerCase();
        data = data.filter((s) => s.category.toLowerCase().includes(needle));
      }
      return { status: 200, data: { success: true, count: data.length, data } };
    }
    const serviceMatch = path.match(/^\/services\/([^/]+)$/);
    if (method === 'GET' && serviceMatch) {
      const found = this.services.find((s) => s.id === decodeURIComponent(serviceMatch[1]));
      if (!found) return { status: 404, data: { error: 'Service not found' } };
      return { status: 200, data: { success: true, data: { ...found } } };
    }

    // ---- Auth ----
    if (method === 'POST' && path === '/auth/register') {
      const body = parseJsonBody(rawBody);
      const name = String(body.name ?? '').trim();
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');
      const role = (body.role === 'pro' ? 'pro' : body.role === 'homeowner' ? 'homeowner' : '') as
        | 'homeowner'
        | 'pro'
        | '';

      if (!name || !email || !password || !role) {
        return {
          status: 400,
          data: { message: 'Name, email, password, and valid role are required' },
        };
      }

      for (const existing of this.users.values()) {
        if (existing.email === email) {
          return { status: 409, data: { message: 'Email already registered' } };
        }
      }

      const { user, token } = this.seedUser({ name, email, password, role });
      return {
        status: 201,
        data: { message: 'User registered successfully', user, token },
      };
    }

    if (method === 'POST' && path === '/auth/login') {
      const body = parseJsonBody(rawBody);
      const email = String(body.email ?? '').trim().toLowerCase();
      const password = String(body.password ?? '');

      for (const u of this.users.values()) {
        if (u.email === email && u.password === password) {
          const token = this.issueToken(u.id);
          return {
            status: 200,
            data: { message: 'Login successful', user: toPublicUser(u), token },
          };
        }
      }
      return { status: 401, data: { message: 'Invalid email or password' } };
    }

    if (method === 'POST' && path === '/auth/logout') {
      return { status: 200, data: { message: 'Logged out successfully' } };
    }

    if (method === 'GET' && (path === '/auth/profile' || path === '/profile')) {
      const user = this.authenticate(headers);
      if (!user) return { status: 401, data: { error: 'Authentication required' } };
      return { status: 200, data: { user: toPublicUser(user) } };
    }

    if (method === 'PUT' && (path === '/auth/profile' || path === '/profile')) {
      const user = this.authenticate(headers);
      if (!user) return { status: 401, data: { error: 'Authentication required' } };
      const body = parseJsonBody(rawBody);
      const name = String(body.name ?? user.name).trim();
      const email = String(body.email ?? user.email).trim().toLowerCase();
      if (!name || !email) {
        return { status: 400, data: { error: 'Name and email are required' } };
      }
      for (const other of this.users.values()) {
        if (other.id !== user.id && other.email === email) {
          return { status: 409, data: { error: 'Email is already in use' } };
        }
      }
      user.name = name;
      user.email = email;
      user.updated_at = this.nextIsoTimestamp();
      const token = this.issueToken(user.id);
      return {
        status: 200,
        data: { message: 'Profile updated successfully', user: toPublicUser(user), token },
      };
    }

    // ---- Pros & Verification (CRITICAL ROUTE ORDER: /me, /me/verification, /credentials BEFORE /:id) ----
    if (method === 'GET' && path === '/pros/me') {
      const user = this.authenticate(headers);
      if (!user) return { status: 401, data: { error: 'Authentication required' } };
      const profile = this.pros.get(user.id);
      if (!profile) {
        return { status: 404, data: { error: 'Pro profile not found' } };
      }
      return { status: 200, data: { message: 'Pro profile retrieved', profile: { ...profile } } };
    }

    if (method === 'PUT' && path === '/pros/me') {
      const user = this.authenticate(headers);
      if (!user) return { status: 401, data: { error: 'Authentication required' } };
      if (user.role !== 'pro') {
        return { status: 403, data: { error: 'Only pro accounts can manage a pro profile' } };
      }
      const body = parseJsonBody(rawBody);
      const businessName = String(body.business_name ?? '').trim();
      if (!businessName) {
        return { status: 400, data: { error: 'business_name is required' } };
      }
      const licenseNumber =
        body.license_number !== undefined && body.license_number !== null && String(body.license_number).trim()
          ? String(body.license_number).trim()
          : null;

      // Security: strictly ignore client-supplied verified, rating, completed_jobs, credentials
      const existing = this.pros.get(user.id);
      const now = this.nextIsoTimestamp();
      if (existing) {
        existing.business_name = businessName;
        existing.license_number = licenseNumber;
        existing.updated_at = now;
        return { status: 200, data: { message: 'Pro profile updated', profile: { ...existing } } };
      }

      const created: SimProProfile = {
        user_id: user.id,
        business_name: businessName,
        license_number: licenseNumber,
        verified: false,
        certificate_of_insurance: null,
        business_registration: null,
        rating: 0,
        completed_jobs: 0,
        created_at: now,
        updated_at: now,
      };
      this.pros.set(user.id, created);
      return { status: 200, data: { message: 'Pro profile saved', profile: { ...created } } };
    }

    if (method === 'GET' && path === '/pros/me/verification') {
      const user = this.authenticate(headers);
      if (!user) return { status: 401, data: { error: 'Authentication required' } };
      const profile = this.pros.get(user.id);
      if (!profile) {
        return { status: 404, data: { error: 'Pro verification record not found' } };
      }
      return {
        status: 200,
        data: {
          message: 'Verification status retrieved',
          profile: {
            user_id: profile.user_id,
            business_name: profile.business_name,
            verified: profile.verified,
            certificate_of_insurance: profile.certificate_of_insurance,
            business_registration: profile.business_registration,
            updated_at: profile.updated_at,
          },
        },
      };
    }

    if (method === 'POST' && path === '/pros/credentials') {
      const user = this.authenticate(headers);
      if (!user) return { status: 401, data: { error: 'Authentication required' } };
      if (user.role !== 'pro') {
        return { status: 403, data: { error: 'Only pro accounts can upload credentials' } };
      }

      let coiFile: FileLike | null = null;
      let regFile: FileLike | null = null;
      if (isFormDataLike(rawBody)) {
        const coiEntry = rawBody.get('certificate_of_insurance');
        const regEntry = rawBody.get('business_registration');
        if (isFileLike(coiEntry)) coiFile = coiEntry;
        if (isFileLike(regEntry)) regFile = regEntry;
      }

      if (!coiFile && !regFile) {
        return {
          status: 400,
          data: { message: 'At least one credential file must be uploaded' },
        };
      }

      for (const file of [coiFile, regFile]) {
        if (!file) continue;
        if (!ALLOWED_CREDENTIAL_MIME_TYPES.has(file.type)) {
          return {
            status: 400,
            data: { message: 'Only PDF, JPEG, and PNG files are allowed' },
          };
        }
        if (file.size > MAX_CREDENTIAL_FILE_BYTES) {
          return {
            status: 400,
            data: { message: 'File size must not exceed 5 MB' },
          };
        }
      }

      const now = this.nextIsoTimestamp();
      const existing = this.pros.get(user.id);
      const coiPath = coiFile
        ? `uploads/coi-${this.seq++}-${coiFile.name}`
        : existing?.certificate_of_insurance ?? null;
      const regPath = regFile
        ? `uploads/reg-${this.seq++}-${regFile.name}`
        : existing?.business_registration ?? null;

      const updated: SimProProfile = existing
        ? {
            ...existing,
            certificate_of_insurance: coiPath,
            business_registration: regPath,
            verified: false,
            updated_at: now,
          }
        : {
            user_id: user.id,
            business_name: user.name,
            license_number: null,
            verified: false,
            certificate_of_insurance: coiPath,
            business_registration: regPath,
            rating: 0,
            completed_jobs: 0,
            created_at: now,
            updated_at: now,
          };

      this.pros.set(user.id, updated);
      return {
        status: 200,
        data: { message: 'Credentials uploaded successfully', profile: { ...updated } },
      };
    }

    const verifyProMatch = path.match(/^\/pros\/([^/]+)\/verify$/);
    if (method === 'PATCH' && verifyProMatch) {
      const user = this.authenticate(headers);
      if (!user) return { status: 401, data: { error: 'Authentication required' } };
      if (user.role !== 'admin') {
        return { status: 403, data: { error: 'Admin access required' } };
      }
      const targetUserId = decodeURIComponent(verifyProMatch[1]);
      const pro = this.pros.get(targetUserId);
      if (!pro) return { status: 404, data: { error: 'Pro profile not found' } };
      const body = parseJsonBody(rawBody);
      if (typeof body.verified !== 'boolean') {
        return { status: 400, data: { error: 'verified boolean is required' } };
      }
      pro.verified = body.verified;
      pro.updated_at = this.nextIsoTimestamp();
      return { status: 200, data: { message: 'Verification updated', profile: { ...pro } } };
    }

    const proReviewsMatch = path.match(/^\/pros\/([^/]+)\/reviews$/);
    if (method === 'GET' && proReviewsMatch) {
      const proId = decodeURIComponent(proReviewsMatch[1]);
      const pro = this.pros.get(proId);
      if (!pro) return { status: 404, data: { error: 'Pro not found' } };

      const items: SimReviewWithContext[] = Array.from(this.reviews.values())
        .filter((r) => r.pro_id === proId)
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        .map((r) => {
          const job = this.jobs.get(r.job_id);
          const service = job ? this.services.find((s) => s.id === job.service_id) : undefined;
          const reviewer = this.users.get(r.homeowner_id);
          return {
            id: r.id,
            job_id: r.job_id,
            job_title: job?.title ?? 'Completed Job',
            service_name: service?.name ?? 'Home Service',
            reviewer_name: reviewer?.name ?? 'Homeowner',
            rating: r.rating,
            comment: r.comment,
            created_at: r.created_at,
          };
        });

      return {
        status: 200,
        data: {
          success: true,
          count: items.length,
          average_rating: pro.rating,
          data: items,
        },
      };
    }

    if (method === 'GET' && path === '/pros') {
      let list = Array.from(this.pros.values());

      if (query.verified === 'true') {
        list = list.filter((p) => p.verified);
      } else if (query.verified === 'false') {
        list = list.filter((p) => !p.verified);
      }

      if (query.q) {
        const needle = query.q.toLowerCase();
        list = list.filter((p) => {
          const user = this.users.get(p.user_id);
          return (
            p.business_name.toLowerCase().includes(needle) ||
            (user?.name.toLowerCase().includes(needle) ?? false) ||
            (p.license_number?.toLowerCase().includes(needle) ?? false)
          );
        });
      }

      if (query.category || query.service) {
        const catNeedle = (query.category ?? '').toLowerCase();
        const srvNeedle = (query.service ?? '').toLowerCase();
        list = list.filter((p) => {
          // Match pros who have completed or quoted jobs in the matching category/service, or whose business name mentions it
          const matchingJobs = Array.from(this.jobs.values()).some((j) => {
            const srv = this.services.find((s) => s.id === j.service_id);
            const matchesFilter =
              (!catNeedle || (srv?.category.toLowerCase().includes(catNeedle) ?? false)) &&
              (!srvNeedle ||
                (srv?.name.toLowerCase().includes(srvNeedle) ?? false) ||
                j.service_id === query.service);
            if (!matchesFilter) return false;
            if (j.assigned_pro_id === p.user_id) return true;
            return Array.from(this.quotes.values()).some(
              (q) => q.job_id === j.id && q.pro_id === p.user_id
            );
          });
          if (matchingJobs) return true;
          return (
            (srvNeedle && p.business_name.toLowerCase().includes(srvNeedle)) ||
            (catNeedle && p.business_name.toLowerCase().includes(catNeedle))
          );
        });
      }

      // Strict Merit Ordering: verified DESC, rating DESC, completed_jobs DESC, created_at ASC
      list.sort((a, b) => {
        if (a.verified !== b.verified) return a.verified ? -1 : 1;
        if (b.rating !== a.rating) return b.rating - a.rating;
        if (b.completed_jobs !== a.completed_jobs) return b.completed_jobs - a.completed_jobs;
        return Date.parse(a.created_at) - Date.parse(b.created_at);
      });

      const summaries = list.map((p) => this.toPublicProSummary(p));
      return { status: 200, data: { success: true, count: summaries.length, data: summaries } };
    }

    const proByIdMatch = path.match(/^\/pros\/([^/]+)$/);
    if (method === 'GET' && proByIdMatch) {
      const proId = decodeURIComponent(proByIdMatch[1]);
      const pro = this.pros.get(proId);
      if (!pro) return { status: 404, data: { error: 'Pro not found' } };
      return { status: 200, data: { success: true, data: this.toPublicProSummary(pro) } };
    }

    // ---- Quotes ----
    if (method === 'GET' && path === '/quotes/mine') {
      const user = this.authenticate(headers);
      if (!user) return { status: 401, data: { error: 'Authentication required' } };
      if (user.role !== 'pro') {
        return { status: 403, data: { error: 'Only pros can view their submitted quotes' } };
      }
      const mine: SimProQuoteSummary[] = Array.from(this.quotes.values())
        .filter((q) => q.pro_id === user.id)
        .sort((a, b) => Date.parse(b.submitted_at) - Date.parse(a.submitted_at))
        .map((q) => {
          const job = this.jobs.get(q.job_id);
          const service = job ? this.services.find((s) => s.id === job.service_id) : undefined;
          return {
            ...q,
            job_title: job?.title ?? 'Job',
            job_status: job?.status ?? 'open',
            category: service?.category ?? 'General',
            service_name: service?.name ?? 'General Service',
            location: job ? { ...job.location } : {},
            budget: job?.budget ?? 0,
          };
        });
      return { status: 200, data: { success: true, count: mine.length, data: mine } };
    }

    const acceptQuoteMatch = path.match(/^\/quotes\/([^/]+)\/accept$/);
    if (method === 'POST' && acceptQuoteMatch) {
      const user = this.authenticate(headers);
      if (!user) return { status: 401, data: { error: 'Authentication required' } };
      const quoteId = decodeURIComponent(acceptQuoteMatch[1]);
      const quote = this.quotes.get(quoteId);
      if (!quote) return { status: 404, data: { error: 'Quote not found' } };
      const job = this.jobs.get(quote.job_id);
      if (!job) return { status: 404, data: { error: 'Job not found' } };
      if (job.homeowner_id !== user.id) {
        return { status: 403, data: { error: 'Only the job homeowner can accept a quote' } };
      }
      if (job.status !== 'open') {
        return { status: 409, data: { error: 'Job is no longer open for quote acceptance' } };
      }
      if (quote.status !== 'active') {
        return { status: 409, data: { error: 'Quote is not active' } };
      }

      // Atomic transition
      for (const sibling of this.quotes.values()) {
        if (sibling.job_id === job.id) {
          sibling.status = sibling.id === quote.id ? 'accepted' : 'declined';
        }
      }
      job.status = 'in_progress';
      job.accepted_quote_id = quote.id;
      job.assigned_pro_id = quote.pro_id;
      job.updated_at = this.nextIsoTimestamp();

      return {
        status: 200,
        data: {
          success: true,
          message: 'Quote accepted successfully',
          data: {
            job_id: job.id,
            quote_id: quote.id,
            pro_id: quote.pro_id,
            status: 'in_progress',
          },
        },
      };
    }

    // ---- Jobs & Job Sub-Resources ----
    const jobQuotesMatch = path.match(/^\/jobs\/([^/]+)\/quotes$/);
    if (jobQuotesMatch) {
      const jobId = decodeURIComponent(jobQuotesMatch[1]);
      const job = this.jobs.get(jobId);

      if (method === 'GET') {
        const user = this.authenticate(headers);
        if (!user) return { status: 401, data: { error: 'Authentication required' } };
        if (!job) return { status: 404, data: { error: 'Job not found' } };

        const allQuotes = Array.from(this.quotes.values()).filter((q) => q.job_id === jobId);
        if (job.homeowner_id === user.id) {
          const hydrated = allQuotes.map((q) => this.hydrateQuoteWithPro(q));
          return { status: 200, data: { success: true, count: hydrated.length, data: hydrated } };
        }
        if (user.role === 'pro') {
          const ownQuotes = allQuotes
            .filter((q) => q.pro_id === user.id)
            .map((q) => this.hydrateQuoteWithPro(q));
          return { status: 200, data: { success: true, count: ownQuotes.length, data: ownQuotes } };
        }
        return { status: 403, data: { error: 'Not authorized to view quotes for this job' } };
      }

      if (method === 'POST') {
        const user = this.authenticate(headers);
        if (!user) return { status: 401, data: { error: 'Authentication required' } };
        if (user.role !== 'pro') {
          return { status: 403, data: { error: 'Only pros can submit quotes' } };
        }
        const pro = this.pros.get(user.id);
        if (!pro || !pro.verified) {
          return {
            status: 403,
            data: { error: 'Pro must complete credential verification before submitting quotes' },
          };
        }
        if (!job) return { status: 404, data: { error: 'Job not found' } };
        if (job.status !== 'open') {
          return { status: 400, data: { error: 'Cannot submit a quote on a non-open job' } };
        }

        const body = parseJsonBody(rawBody);
        const amount = Number(body.amount);
        const description = String(body.description ?? '').trim();
        if (!Number.isFinite(amount) || amount <= 0) {
          return { status: 400, data: { error: 'Quote amount must be greater than 0' } };
        }
        if (!description) {
          return { status: 400, data: { error: 'Quote description is required' } };
        }

        const duplicate = Array.from(this.quotes.values()).some(
          (q) => q.job_id === jobId && q.pro_id === user.id && q.status === 'active'
        );
        if (duplicate) {
          return {
            status: 409,
            data: { error: 'You already have an active quote on this job' },
          };
        }

        const created = this.seedQuote({
          job_id: jobId,
          pro_id: user.id,
          amount,
          description,
          status: 'active',
        });
        return { status: 201, data: { success: true, data: this.hydrateQuoteWithPro(created) } };
      }
    }

    const jobCompleteMatch = path.match(/^\/jobs\/([^/]+)\/complete$/);
    if (method === 'POST' && jobCompleteMatch) {
      const user = this.authenticate(headers);
      if (!user) return { status: 401, data: { error: 'Authentication required' } };
      const jobId = decodeURIComponent(jobCompleteMatch[1]);
      const job = this.jobs.get(jobId);
      if (!job) return { status: 404, data: { error: 'Job not found' } };
      if (job.homeowner_id !== user.id) {
        return { status: 403, data: { error: 'Only the job homeowner can complete this job' } };
      }
      if (job.status !== 'in_progress') {
        return {
          status: 409,
          data: { error: 'Job must be in_progress to mark completed' },
        };
      }
      const acceptedQuote = Array.from(this.quotes.values()).find(
        (q) => q.job_id === jobId && q.status === 'accepted'
      );
      if (!acceptedQuote) {
        return { status: 409, data: { error: 'No accepted quote exists for this job' } };
      }

      const body = parseJsonBody(rawBody);
      let tipCents = 0;
      if (body.tip_cents !== undefined && body.tip_cents !== null && body.tip_cents !== '') {
        if (typeof body.tip_cents === 'boolean') {
          return { status: 400, data: { error: 'tip_cents must be a non-negative integer' } };
        }
        const parsed = Number(body.tip_cents);
        if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
          return { status: 400, data: { error: 'tip_cents must be a non-negative integer' } };
        }
        tipCents = parsed;
      } else if (body.tip_amount !== undefined && body.tip_amount !== null && body.tip_amount !== '') {
        if (typeof body.tip_amount === 'boolean') {
          return { status: 400, data: { error: 'tip_amount must be a non-negative number' } };
        }
        const parsed = Number(body.tip_amount);
        if (!Number.isFinite(parsed) || parsed < 0) {
          return { status: 400, data: { error: 'tip_amount must be a non-negative number' } };
        }
        tipCents = Math.round(parsed * 100);
      }

      const { job: completedJob, settlement } = this.completeJob(jobId, tipCents);
      return {
        status: 200,
        data: { success: true, data: completedJob, settlement },
      };
    }

    const jobReviewsMatch = path.match(/^\/jobs\/([^/]+)\/reviews$/);
    if (method === 'POST' && jobReviewsMatch) {
      const user = this.authenticate(headers);
      if (!user) return { status: 401, data: { error: 'Authentication required' } };
      const jobId = decodeURIComponent(jobReviewsMatch[1]);
      const job = this.jobs.get(jobId);
      if (!job) return { status: 404, data: { error: 'Job not found' } };
      if (job.homeowner_id !== user.id) {
        return { status: 403, data: { error: 'Only the job homeowner can submit a review' } };
      }
      if (job.status !== 'completed' || !job.paid_at) {
        return {
          status: 400,
          data: { error: 'Reviews are only allowed on completed and paid jobs' },
        };
      }
      const alreadyReviewed = Array.from(this.reviews.values()).some((r) => r.job_id === jobId);
      if (alreadyReviewed) {
        return { status: 409, data: { error: 'A review has already been submitted for this job' } };
      }

      const body = parseJsonBody(rawBody);
      if (typeof body.rating === 'boolean') {
        return { status: 400, data: { error: 'Rating must be an integer between 1 and 5' } };
      }
      const rating = Number(body.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return { status: 400, data: { error: 'Rating must be an integer between 1 and 5' } };
      }
      const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
      const review = this.seedReview({ job_id: jobId, rating, comment });
      const pro = job.assigned_pro_id ? this.pros.get(job.assigned_pro_id) : undefined;
      const reviewCount = Array.from(this.reviews.values()).filter(
        (r) => r.pro_id === review.pro_id
      ).length;

      return {
        status: 201,
        data: {
          success: true,
          data: review,
          pro_metrics: {
            pro_id: review.pro_id,
            rating: pro?.rating ?? rating,
            completed_jobs: pro?.completed_jobs ?? 1,
            review_count: reviewCount,
          },
        },
      };
    }

    const jobsByCategoryMatch = path.match(/^\/jobs\/category\/([^/]+)$/);
    if (method === 'GET' && jobsByCategoryMatch) {
      const category = decodeURIComponent(jobsByCategoryMatch[1]).toLowerCase();
      const data = Array.from(this.jobs.values())
        .map((j) => this.hydrateJob(j))
        .filter((j) => j.status === 'open' && j.category.toLowerCase().includes(category));
      return { status: 200, data: { success: true, count: data.length, data } };
    }

    if (method === 'GET' && path === '/jobs') {
      let list = Array.from(this.jobs.values()).map((j) => this.hydrateJob(j));

      const effectiveStatus = query.status
        ? query.status
        : query.homeownerId
          ? 'all'
          : 'open';

      if (effectiveStatus !== 'all') {
        list = list.filter((j) => j.status === effectiveStatus);
      }
      if (query.homeownerId) {
        list = list.filter((j) => j.homeowner_id === query.homeownerId);
      }
      if (query.category) {
        const needle = query.category.toLowerCase();
        list = list.filter((j) => j.category.toLowerCase().includes(needle));
      }
      if (query.minPrice) {
        const min = Number(query.minPrice);
        if (Number.isFinite(min)) list = list.filter((j) => j.budget >= min);
      }
      if (query.maxPrice) {
        const max = Number(query.maxPrice);
        if (Number.isFinite(max)) list = list.filter((j) => j.budget <= max);
      }
      if (query.datePosted && query.datePosted.trim()) {
        const targetDate = query.datePosted.trim().slice(0, 10);
        list = list.filter((j) => j.created_at.slice(0, 10) === targetDate);
      }

      const sortBy = (query.sortBy ?? '').trim().toLowerCase();
      if (sortBy === 'price_asc' || sortBy === 'budget_asc') {
        list.sort((a, b) => a.budget - b.budget || Date.parse(b.created_at) - Date.parse(a.created_at));
      } else if (
        sortBy === 'price_desc' ||
        sortBy === 'budget_desc' ||
        sortBy === 'budget' ||
        sortBy === 'price'
      ) {
        list.sort((a, b) => b.budget - a.budget || Date.parse(b.created_at) - Date.parse(a.created_at));
      } else if (sortBy === 'date_asc' || sortBy === 'oldest' || sortBy === 'created_asc') {
        list.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
      } else {
        list.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
      }
      return { status: 200, data: { success: true, count: list.length, data: list } };
    }

    if (method === 'POST' && path === '/jobs') {
      const user = this.authenticate(headers);
      if (!user) return { status: 401, data: { error: 'Authentication required' } };
      const body = parseJsonBody(rawBody);
      const serviceId = String(body.service_id ?? body.serviceId ?? '').trim();
      const title = String(body.title ?? '').trim();
      const description = String(body.description ?? '').trim();
      const budget = Number(body.budget);

      const service = this.services.find((s) => s.id === serviceId);
      if (!service) {
        return { status: 400, data: { error: 'Valid service_id is required' } };
      }
      if (!title || !description || !Number.isFinite(budget) || budget <= 0) {
        return {
          status: 400,
          data: { error: 'title, description, and positive budget are required' },
        };
      }

      const created = this.seedJob({
        homeowner_id: user.id,
        service_id: service.id,
        title,
        description,
        budget,
        location: normalizeLocation(body.location),
        status: 'open',
      });
      return { status: 201, data: { success: true, data: created } };
    }

    const jobByIdMatch = path.match(/^\/jobs\/([^/]+)$/);
    if (jobByIdMatch) {
      const jobId = decodeURIComponent(jobByIdMatch[1]);
      const job = this.jobs.get(jobId);

      if (method === 'GET') {
        if (!job) return { status: 404, data: { error: 'Job not found' } };
        return { status: 200, data: { success: true, data: this.hydrateJob(job) } };
      }

      if (method === 'PUT') {
        const user = this.authenticate(headers);
        if (!user) return { status: 401, data: { error: 'Authentication required' } };
        if (!job) return { status: 404, data: { error: 'Job not found' } };
        if (job.homeowner_id !== user.id) {
          return { status: 403, data: { error: 'Only the job homeowner can edit this job' } };
        }
        if (job.status !== 'open') {
          return { status: 400, data: { error: 'Only open jobs can be edited' } };
        }

        const body = parseJsonBody(rawBody);
        if (body.title !== undefined) {
          const t = String(body.title).trim();
          if (!t) return { status: 400, data: { error: 'Title cannot be empty' } };
          job.title = t;
        }
        if (body.description !== undefined) {
          const d = String(body.description).trim();
          if (!d) return { status: 400, data: { error: 'Description cannot be empty' } };
          job.description = d;
        }
        if (body.budget !== undefined) {
          const b = Number(body.budget);
          if (!Number.isFinite(b) || b <= 0) {
            return { status: 400, data: { error: 'Budget must be a positive number' } };
          }
          job.budget = b;
        }
        if (body.location !== undefined) {
          job.location = normalizeLocation(body.location);
        }
        const rawServiceId = body.service_id !== undefined ? body.service_id : body.serviceId;
        if (rawServiceId !== undefined) {
          const srv = this.services.find((s) => s.id === String(rawServiceId));
          if (!srv) return { status: 400, data: { error: 'Invalid service_id' } };
          job.service_id = srv.id;
        }
        job.updated_at = this.nextIsoTimestamp();
        return { status: 200, data: { success: true, data: this.hydrateJob(job) } };
      }

      if (method === 'DELETE') {
        const user = this.authenticate(headers);
        if (!user) return { status: 401, data: { error: 'Authentication required' } };
        if (!job) return { status: 404, data: { error: 'Job not found' } };
        if (job.homeowner_id !== user.id) {
          return { status: 403, data: { error: 'Only the job homeowner can cancel this job' } };
        }
        if (job.status !== 'open') {
          return { status: 400, data: { error: 'Only open jobs can be cancelled' } };
        }
        job.status = 'cancelled';
        job.updated_at = this.nextIsoTimestamp();
        return {
          status: 200,
          data: {
            success: true,
            message: 'Job cancelled successfully',
            data: this.hydrateJob(job),
          },
        };
      }
    }

    return { status: 404, data: { error: `Unhandled route: ${method} ${path}` } };
  }
}

export function createFairWorkSimulator(): FairWorkApiSimulator {
  return new FairWorkApiSimulator();
}

// ============================================================================
// HTTP Transport Boundary Installer (Axios Adapter + globalThis.fetch)
// ============================================================================

export interface InstalledApiSimulator {
  sim: FairWorkApiSimulator;
  teardown: () => void;
}

function buildFullUrl(config: InternalAxiosRequestConfig): string {
  const rawUrl = config.url ?? '';
  if (/^https?:\/\//i.test(rawUrl)) {
    return rawUrl;
  }
  const base = (config.baseURL ?? 'http://localhost:8808/api').replace(/\/+$/, '');
  const rel = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
  return `${base}${rel}`;
}

export function installApiSimulator(
  sim: FairWorkApiSimulator = createFairWorkSimulator()
): InstalledApiSimulator {
  const prevApiAdapter = api.defaults.adapter;
  const prevGlobalAdapter = axios.defaults.adapter;

  const adapter: AxiosAdapter = async (
    config: InternalAxiosRequestConfig
  ): Promise<AxiosResponse> => {
    const method = (config.method ?? 'get').toUpperCase();
    const url = buildFullUrl(config);
    const headers = extractHeaders(config.headers);
    const params =
      config.params && typeof config.params === 'object'
        ? (config.params as Record<string, unknown>)
        : undefined;

    const simRes = sim.handleRequest(method, url, headers, config.data, params);
    const axiosResponse: AxiosResponse = {
      data: simRes.data,
      status: simRes.status,
      statusText: simRes.status >= 200 && simRes.status < 300 ? 'OK' : 'Error',
      headers: new AxiosHeaders({ 'content-type': 'application/json' }),
      config,
    };

    if (simRes.status >= 200 && simRes.status < 300) {
      return axiosResponse;
    }

    let errMessage = `Request failed with status code ${simRes.status}`;
    if (simRes.data && typeof simRes.data === 'object') {
      const record = simRes.data as Record<string, unknown>;
      if (record.message !== undefined && record.message !== null) {
        errMessage = String(record.message);
      } else if (record.error !== undefined && record.error !== null) {
        errMessage = String(record.error);
      }
    }

    throw new AxiosError(
      errMessage,
      simRes.status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
      config,
      undefined,
      axiosResponse
    );
  };

  api.defaults.adapter = adapter;
  axios.defaults.adapter = adapter;

  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
      const headers = extractHeaders(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      const body = init?.body ?? undefined;

      const simRes = sim.handleRequest(method, url, headers, body);
      return new Response(JSON.stringify(simRes.data), {
        status: simRes.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  );

  return {
    sim,
    teardown: () => {
      api.defaults.adapter = prevApiAdapter;
      axios.defaults.adapter = prevGlobalAdapter;
      fetchSpy.mockRestore();
    },
  };
}

// ============================================================================
// Browser Route Navigation & App Render Helper
// ============================================================================

export function renderAppAt(route: string): RenderResult {
  window.history.pushState({}, '', route);
  return render(React.createElement(App));
}
