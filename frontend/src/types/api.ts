export type UserRole = 'homeowner' | 'pro' | 'admin';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  phone?: string | null;
  address?: JobLocation | string | null;
  created_at?: string;
  updated_at?: string;
}

export interface ProProfile {
  id?: string;
  user_id: string;
  business_name: string;
  license_number?: string | null;
  service_categories?: string[];
  bio?: string | null;
  service_area?: string | null;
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
  business_name?: string;
  license_number?: string;
  service_categories?: string[];
  bio?: string;
  service_area?: string;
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
  phone?: string | null;
  address?: JobLocation | string | null;
}

export interface ChangePasswordPayload {
  current_password: string;
  new_password: string;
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
  title?: string;
  job_title?: string;
  job_status?: JobStatus;
  category?: string;
  service_name?: string;
  location?: JobLocation | string | null;
  budget?: number | string | null;
  agreed_amount_cents?: number | null;
  platform_fee_cents?: number | null;
  tip_cents?: number | null;
  pro_payout_cents?: number | null;
  completed_at?: string | null;
  paid_at?: string | null;
}

export interface SettlementBreakdown {
  agreed_amount_cents: number;
  platform_fee_cents: number;
  tip_cents: number;
  pro_payout_cents: number;
  total_charged_cents: number;
  paid_at?: string | null;
}

export interface CompleteJobPayload {
  tip_cents?: number;
  tip_amount?: number;
}

export interface CompleteJobResponse {
  success: boolean;
  message?: string;
  data: Job;
  settlement: SettlementBreakdown;
}

export interface Review {
  id: string;
  job_id: string;
  reviewer_id?: string;
  reviewee_id?: string;
  job_title?: string | null;
  service_name?: string | null;
  reviewer_name?: string | null;
  rating: number;
  comment?: string | null;
  created_at: string;
}

export interface CreateReviewPayload {
  rating: number;
  comment?: string;
}

export interface ProMetricsSummary {
  pro_id: string;
  rating: number;
  completed_jobs: number;
  review_count: number;
}

export interface CreateReviewResponse {
  success: boolean;
  data: Review;
  pro_metrics: ProMetricsSummary;
}

export interface ProReviewsResponse {
  success: boolean;
  count: number;
  average_rating: number;
  data: Review[];
}

export interface PublicPro {
  user_id: string;
  name: string;
  business_name: string | null;
  license_number: string | null;
  verified: boolean;
  rating: number;
  completed_jobs: number;
  service_categories?: string[];
  bio?: string | null;
  service_area?: string | null;
  review_count: number;
  created_at: string | null;
}

export interface ProsQueryParams {
  category?: string;
  service?: string;
  q?: string;
  verified?: 'true' | 'false' | boolean;
}

export interface AdminMetrics {
  total_users: number;
  homeowners_count: number;
  pros_count: number;
  admins_count: number;
  verified_pros: number;
  pending_verification_pros: number;
  total_jobs: number;
  open_jobs: number;
  in_progress_jobs: number;
  completed_jobs: number;
  cancelled_jobs: number;
  total_quotes: number;
  total_reviews: number;
  total_services: number;
  total_gmv_cents: number;
  total_platform_fees_cents: number;
  total_tips_cents: number;
}

export interface AdminActivityItem {
  id: string;
  type: 'job' | 'quote' | 'review' | 'user';
  title: string;
  subtitle: string;
  actor_name: string;
  status: string;
  amount_cents: number | null;
  created_at: string;
  link_path: string;
}

export interface AdminOverviewResponse {
  success: boolean;
  metrics: AdminMetrics;
  recent_activity: AdminActivityItem[];
}

export interface AdminProSummary {
  user_id: string;
  name: string;
  email: string;
  business_name: string | null;
  license_number: string | null;
  verified: boolean;
  has_coi: boolean;
  has_business_registration: boolean;
  rating: number;
  completed_jobs: number;
  review_count: number;
  created_at: string | null;
}

export interface AdminJobSummary {
  id: string;
  title: string;
  status: JobStatus;
  budget?: number | string | null;
  location?: JobLocation | string | null;
  created_at: string;
  paid_at?: string | null;
  agreed_amount_cents?: number | null;
  platform_fee_cents?: number | null;
  service_name?: string | null;
  category?: string | null;
  homeowner_name?: string | null;
  quote_count?: number;
}

export interface AdminServicePayload {
  name: string;
  description: string;
  category: string;
  estimated_duration: number;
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
