export type UserRole = 'homeowner' | 'pro' | 'admin';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  created_at?: string;
  updated_at?: string;
}

export interface ProProfile {
  id?: string;
  user_id: string;
  business_name: string;
  license_number?: string | null;
  verified: boolean;
  rating: number;
  completed_jobs: number;
  certificate_of_insurance?: string | null;
  business_registration?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface ProProfileResponse {
  message?: string;
  profile: ProProfile;
}

export interface UpdateProProfilePayload {
  business_name: string;
  license_number?: string;
}

export interface VerificationStatus {
  user_id?: string;
  business_name?: string;
  verified: boolean;
  certificate_of_insurance: string | null;
  business_registration: string | null;
  updated_at?: string;
}

export interface VerificationResponse {
  message?: string;
  profile: VerificationStatus;
}

export interface UploadCredentialsResponse {
  message?: string;
  profile?: VerificationStatus;
}

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password: string;
  role: UserRole;
}

export interface UpdateProfilePayload {
  name?: string;
  email?: string;
}

export interface AuthResponse {
  message: string;
  user: User;
  token: string;
}

export interface ProfileResponse {
  message?: string;
  user: User;
}

export interface Service {
  id: string;
  name: string;
  description: string;
  category: string;
  estimated_duration: number;
  created_at?: string;
  updated_at?: string;
}

export interface JobLocation {
  city?: string;
  zip?: string;
  address?: string;
}

export type JobStatus = 'open' | 'in_progress' | 'completed' | 'cancelled';

export interface Job {
  id: string;
  homeowner_id?: string;
  homeowner_name?: string;
  provider_name?: string;
  service_id?: string;
  service_name?: string;
  category?: string;
  title: string;
  description: string;
  budget?: number | string | null;
  location?: JobLocation | string | null;
  status: JobStatus;
  quote_count?: number | string | null;
  accepted_quote_id?: string | null;
  assigned_pro_id?: string | null;
  agreed_amount_cents?: number | null;
  platform_fee_cents?: number | null;
  tip_cents?: number | null;
  pro_payout_cents?: number | null;
  total_charged_cents?: number | null;
  completed_at?: string | null;
  paid_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface JobsQueryParams {
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  datePosted?: string;
  status?: JobStatus | 'all';
  homeownerId?: string;
  sortBy?: string;
}

export interface CreateJobPayload {
  service_id: string;
  title: string;
  description: string;
  budget: number;
  location: JobLocation;
}

export interface UpdateJobPayload {
  title?: string;
  description?: string;
  budget?: number;
  location?: JobLocation;
  service_id?: string;
}

export type QuoteStatus = 'active' | 'accepted' | 'declined';

export interface Quote {
  id: string;
  job_id: string;
  pro_id: string;
  amount: number | string;
  description: string;
  status: QuoteStatus;
  submitted_at?: string;
  business_name?: string | null;
  pro_name?: string | null;
  verified?: boolean;
  rating?: number | string | null;
  completed_jobs?: number | string | null;
}

export interface QuoteWithPro extends Quote {
  business_name?: string | null;
  pro_name?: string | null;
  verified?: boolean;
  rating?: number | string | null;
  completed_jobs?: number | string | null;
}

export interface CreateQuotePayload {
  amount: number;
  description: string;
}

export interface AcceptQuoteData {
  job_id: string;
  quote_id: string;
  pro_id: string;
  status: JobStatus;
}

export interface AcceptQuoteResponse {
  success: boolean;
  message?: string;
  data: AcceptQuoteData;
}

export interface ProQuoteSummary {
  id: string;
  job_id: string;
  pro_id?: string;
  amount: number | string;
  description: string;
  status: QuoteStatus;
  submitted_at?: string;
  job_title?: string;
  job_status?: JobStatus;
  category?: string;
  location?: JobLocation | string | null;
}

export interface ApiListResponse<T> {
  success: boolean;
  count: number;
  data: T[];
}

export interface ApiItemResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

export interface ApiErrorResponse {
  error?: string;
  message?: string;
}
