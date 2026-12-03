import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Briefcase,
  Calendar,
  CheckCircle2,
  DollarSign,
  FileWarning,
  LayoutDashboard,
  MapPin,
  MessageSquare,
  ShieldAlert,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { jobService, proService, quoteService } from '../services/api';
import type {
  AcceptQuoteData,
  Job,
  Quote,
  QuoteStatus,
  QuoteWithPro,
  VerificationStatus,
} from '../types/api';
import {
  extractApiError,
  formatDisplayDate,
  getApiErrorStatus,
  toFiniteNumber,
} from '../utils/apiError';
import { formatBudget, formatLocation } from '../utils/formatLocation';
import QuoteComparison from './QuoteComparison';
import QuoteSubmitForm from './QuoteSubmitForm';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  JobStatusBadge,
  Skeleton,
  SkeletonCard,
  StarRating,
  getJobStatusMeta,
} from './ui';
import type { BadgeVariant } from './ui';

const EMPTY_VERIFICATION: VerificationStatus = {
  verified: false,
  certificate_of_insurance: null,
  business_registration: null,
};

const QUOTE_STATUS_META: Record<QuoteStatus, { label: string; variant: BadgeVariant }> = {
  active: { label: 'Active', variant: 'info' },
  accepted: { label: 'Accepted', variant: 'success' },
  declined: { label: 'Declined', variant: 'neutral' },
};

const selectPrimaryProQuote = (quotes: QuoteWithPro[], userId: string): QuoteWithPro | null => {
  const mine = quotes.filter((q) => q.pro_id === userId);
  if (mine.length === 0) return null;
  return (
    mine.find((q) => q.status === 'accepted') ??
    mine.find((q) => q.status === 'active') ??
    mine[0]
  );
};

const JobDetail = () => {
  const { id } = useParams<{ id: string }>();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();

  const [job, setJob] = useState<Job | null>(null);
  const [jobLoading, setJobLoading] = useState<boolean>(Boolean(id));
  const [notFound, setNotFound] = useState<boolean>(!id);
  const [jobError, setJobError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Owning homeowner quotes state
  const [ownerQuotes, setOwnerQuotes] = useState<QuoteWithPro[]>([]);
  const [ownerQuotesLoading, setOwnerQuotesLoading] = useState(false);
  const [ownerQuotesError, setOwnerQuotesError] = useState<string | null>(null);

  // Pro verification & quote state
  const [verification, setVerification] = useState<VerificationStatus>(EMPTY_VERIFICATION);
  const [proQuotes, setProQuotes] = useState<QuoteWithPro[]>([]);
  const [proDataLoading, setProDataLoading] = useState(false);
  const [proJustSubmitted, setProJustSubmitted] = useState(false);

  // Fetch public job details by id
  useEffect(() => {
    if (!id) {
      setJob(null);
      setNotFound(true);
      setJobLoading(false);
      setJobError(null);
      return;
    }

    let active = true;
    const fetchJob = async () => {
      setJobLoading(true);
      setNotFound(false);
      setJobError(null);
      try {
        const response = await jobService.getJobById(id);
        if (!active) return;
        if (!response?.data) {
          setJob(null);
          setNotFound(true);
          return;
        }
        setJob(response.data);
      } catch (err) {
        if (!active) return;
        if (getApiErrorStatus(err) === 404) {
          setJob(null);
          setNotFound(true);
        } else {
          setJob(null);
          setJobError(
            extractApiError(err, 'Unable to load job details right now. Please try again.')
          );
        }
      } finally {
        if (active) {
          setJobLoading(false);
        }
      }
    };

    void fetchJob();
    return () => {
      active = false;
    };
  }, [id, reloadTick]);

  const isGuest = !authLoading && (!isAuthenticated || !user);
  const isPro = !authLoading && isAuthenticated && user?.role === 'pro';
  const isOwningHomeowner =
    !authLoading &&
    isAuthenticated &&
    user?.role === 'homeowner' &&
    Boolean(job?.homeowner_id) &&
    job?.homeowner_id === user.id;
  const isOtherAuthenticatedUser = !authLoading && isAuthenticated && !isPro && !isOwningHomeowner;

  // Fetch role-gated data only after auth finishes hydrating and job is loaded
  useEffect(() => {
    if (authLoading || !job || !id) {
      return;
    }

    if (!isPro && !isOwningHomeowner) {
      setOwnerQuotes([]);
      setOwnerQuotesError(null);
      setOwnerQuotesLoading(false);
      setProQuotes([]);
      setVerification(EMPTY_VERIFICATION);
      setProDataLoading(false);
      return;
    }

    let active = true;

    if (isPro) {
      const fetchProContext = async () => {
        setProDataLoading(true);
        const [verResult, quotesResult] = await Promise.allSettled([
          proService.getVerificationStatus(),
          quoteService.getQuotesByJob(id),
        ]);

        if (!active) return;

        if (verResult.status === 'fulfilled' && verResult.value?.profile) {
          setVerification(verResult.value.profile);
        } else {
          // 404 (no pros row yet) or unavailable -> treat safely as unverified without alert
          setVerification(EMPTY_VERIFICATION);
        }

        if (quotesResult.status === 'fulfilled' && Array.isArray(quotesResult.value?.data)) {
          setProQuotes(quotesResult.value.data);
        } else {
          setProQuotes([]);
        }

        setProDataLoading(false);
      };

      void fetchProContext();
      return () => {
        active = false;
      };
    }

    if (isOwningHomeowner) {
      const fetchOwnerQuotes = async () => {
        setOwnerQuotesLoading(true);
        setOwnerQuotesError(null);
        try {
          const response = await quoteService.getQuotesByJob(id);
          if (!active) return;
          const list = Array.isArray(response?.data) ? response.data : [];
          setOwnerQuotes(list);
        } catch (err) {
          if (!active) return;
          setOwnerQuotesError(
            extractApiError(err, 'Unable to load quotes for this job. Please try again.')
          );
        } finally {
          if (active) {
            setOwnerQuotesLoading(false);
          }
        }
      };

      void fetchOwnerQuotes();
      return () => {
        active = false;
      };
    }

    return undefined;
  }, [authLoading, id, isOwningHomeowner, isPro, job?.id, reloadTick]);

  const refreshJobAndQuotes = useCallback(async () => {
    if (!id) return;

    const [jobRes, quotesRes] = await Promise.allSettled([
      jobService.getJobById(id),
      isOwningHomeowner || isPro ? quoteService.getQuotesByJob(id) : Promise.resolve(null),
    ]);

    if (jobRes.status === 'fulfilled' && jobRes.value?.data) {
      setJob(jobRes.value.data);
    }

    if (quotesRes.status === 'fulfilled' && quotesRes.value && Array.isArray(quotesRes.value.data)) {
      if (isOwningHomeowner) {
        setOwnerQuotes(quotesRes.value.data);
        setOwnerQuotesError(null);
      } else if (isPro) {
        setProQuotes(quotesRes.value.data);
      }
    }
  }, [id, isOwningHomeowner, isPro]);

  const handleQuoteSubmitted = useCallback((createdQuote: Quote) => {
    setProQuotes([createdQuote]);
    setProJustSubmitted(true);
    setJob((prev) =>
      prev
        ? {
            ...prev,
            quote_count: (prev.quote_count ?? 0) + 1,
          }
        : prev
    );
  }, []);

  const handleQuoteAccepted = useCallback(
    async (result: AcceptQuoteData) => {
      // Immediately reflect accepted state in UI, then refresh canonical data if available
      setJob((prev) =>
        prev
          ? {
              ...prev,
              status: result.status || 'in_progress',
              accepted_quote_id: result.quote_id,
              assigned_pro_id: result.pro_id,
            }
          : prev
      );
      setOwnerQuotes((prev) =>
        prev.map((q) => {
          if (q.id === result.quote_id) {
            return { ...q, status: 'accepted' };
          }
          if (q.status === 'active') {
            return { ...q, status: 'declined' };
          }
          return q;
        })
      );

      await refreshJobAndQuotes();
    },
    [refreshJobAndQuotes]
  );

  const myProQuote = useMemo(() => {
    if (!user) return null;
    return selectPrimaryProQuote(proQuotes, user.id);
  }, [proQuotes, user]);

  const acceptedQuote = useMemo(() => {
    if (!job) return null;
    return (
      ownerQuotes.find((q) => q.status === 'accepted') ??
      (job.accepted_quote_id ? ownerQuotes.find((q) => q.id === job.accepted_quote_id) : undefined) ??
      null
    );
  }, [job, ownerQuotes]);

  if (jobLoading) {
    return (
      <div className="fw-container py-8 sm:py-10" aria-busy="true" aria-label="Loading job details">
        <div className="mb-6 flex items-center gap-3">
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card space-y-4">
            <div className="flex gap-2">
              <Skeleton className="h-6 w-20" rounded="full" />
              <Skeleton className="h-6 w-28" rounded="full" />
            </div>
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </div>
          <SkeletonCard />
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="fw-container py-10 sm:py-14">
        <Card className="mx-auto max-w-xl text-center">
          <CardContent className="flex flex-col items-center py-12">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
              <FileWarning className="h-7 w-7" aria-hidden="true" />
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900">Job Not Found</h1>
            <p className="mt-2 max-w-md text-sm text-slate-600">
              This job posting does not exist or may have been removed. Browse current Denton County
              opportunities on the open job board.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/jobs"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-900 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to Open Jobs
              </Link>
              {isAuthenticated && (
                <Link
                  to="/dashboard"
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                  Dashboard
                </Link>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (jobError || !job) {
    return (
      <div className="fw-container py-10 sm:py-14 space-y-6">
        <Link
          to="/jobs"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-brand-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Open Jobs
        </Link>

        <Alert variant="error" title="Unable to Load Job">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{jobError || 'We encountered an unexpected error loading this job.'}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReloadTick((prev) => prev + 1)}
            >
              Try Again
            </Button>
          </div>
        </Alert>
      </div>
    );
  }

  const homeownerLabel = job.homeowner_name || job.provider_name || 'Denton County Homeowner';
  const postedDate = formatDisplayDate(job.created_at);
  const formattedLocation = formatLocation(job.location);
  const formattedBudget = formatBudget(job.budget);
  const statusMeta = getJobStatusMeta(job.status);

  return (
    <div className="fw-container py-8 sm:py-10 space-y-8">
      {/* Top navigation breadcrumbs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/jobs"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-brand-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Open Jobs
        </Link>

        {isAuthenticated && (
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 transition-colors hover:text-brand-900"
          >
            <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
            Back to Dashboard
          </Link>
        )}
      </div>

      {/* Main Job Overview Card */}
      <Card>
        <CardHeader className="space-y-4 border-b border-slate-100 pb-6">
          <div className="flex flex-wrap items-center gap-2">
            <JobStatusBadge status={job.status} />
            {job.category && <Badge variant="default">{job.category}</Badge>}
            {job.service_name && job.service_name !== job.category && (
              <Badge variant="neutral">{job.service_name}</Badge>
            )}
          </div>

          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-2">
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                {job.title}
              </h1>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-trust-600" aria-hidden="true" />
                  <span>{formattedLocation}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <UserIcon className="h-4 w-4 text-slate-400" aria-hidden="true" />
                  <span>Posted by {homeownerLabel}</span>
                </span>
                {postedDate && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    <span>Posted {postedDate}</span>
                  </span>
                )}
                {typeof job.quote_count === 'number' && (
                  <span className="inline-flex items-center gap-1.5">
                    <MessageSquare className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    <span>
                      {job.quote_count} {job.quote_count === 1 ? 'quote' : 'quotes'}
                    </span>
                  </span>
                )}
              </div>
            </div>

            <div className="shrink-0 rounded-xl border border-slate-200/80 bg-slate-50 px-5 py-3.5 text-left lg:text-right">
              <p className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <DollarSign className="h-3.5 w-3.5 text-trust-600" aria-hidden="true" />
                <span>Estimated Budget</span>
              </p>
              <p className="mt-0.5 font-display text-2xl font-bold text-brand-900">
                {formattedBudget}
              </p>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3 pt-6">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Job Scope &amp; Details
          </h2>
          <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700 sm:text-base">
            {job.description}
          </p>
        </CardContent>
      </Card>

      {/* Role-Gated Panels */}
      {authLoading ? (
        <SkeletonCard />
      ) : isGuest ? (
        <Card className="border-brand-200/80 bg-gradient-to-br from-brand-900 via-brand-900 to-brand-800 text-white">
          <CardContent className="flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
            <div className="space-y-2.5">
              <Badge
                variant="verified"
                className="border-trust-400/40 bg-trust-500/20 text-trust-100"
                icon={<ShieldCheck className="h-3.5 w-3.5 text-trust-300" />}
              >
                $0 Lead Fees for Verified DFW Pros
              </Badge>
              <h2 className="font-display text-2xl font-bold tracking-tight text-white">
                Interested in quoting this Denton County job?
              </h2>
              <p className="max-w-xl text-sm leading-relaxed text-slate-200">
                Sign in to your FairWork account or join as a verified DFW Pro to submit a free
                quote — $0 lead fees, merit-only ranking, and 100% of tips go straight to you.
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <Link
                to="/login"
                className="inline-flex h-11 items-center justify-center rounded-xl border border-white/25 bg-white/10 px-5 text-sm font-semibold text-white transition-colors hover:bg-white/20"
              >
                Log In
              </Link>
              <Link
                to="/register?role=pro"
                className="inline-flex h-11 items-center justify-center rounded-xl bg-trust-600 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-trust-500"
              >
                Join as a Verified Pro
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : isPro ? (
        proDataLoading ? (
          <SkeletonCard />
        ) : myProQuote ? (
          <div className="space-y-5">
            {myProQuote.status === 'accepted' && (
              <Alert variant="success" title="You were hired for this job!">
                The homeowner accepted your quote of{' '}
                <strong>{formatBudget(myProQuote.amount)}</strong>. Complete the agreed scope to
                receive payout (6% platform fee / $3 minimum; 100% of tips go directly to you).
              </Alert>
            )}

            {myProQuote.status !== 'accepted' && job.status !== 'open' && (
              <Alert variant="info" title={`Job Status: ${statusMeta.label}`}>
                This job is currently <strong>{statusMeta.label}</strong> and is no longer accepting
                new quotes.
              </Alert>
            )}

            {proJustSubmitted && myProQuote.status === 'active' && (
              <Alert variant="success" title="Quote Sent Free ($0 Lead Fee)">
                Your quote has been delivered to the homeowner. We will notify you as soon as they
                make a decision.
              </Alert>
            )}

            <Card className="border-emerald-200/80">
              <CardHeader className="border-b border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-trust-600" aria-hidden="true" />
                    <CardTitle>Quote Submitted</CardTitle>
                  </div>
                  <Badge variant={QUOTE_STATUS_META[myProQuote.status]?.variant ?? 'neutral'}>
                    {QUOTE_STATUS_META[myProQuote.status]?.label ?? myProQuote.status}
                  </Badge>
                </div>
                <CardDescription>
                  $0 lead fee charged — FairWork never charges Pros to submit quotes.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Your Quoted Price
                    </p>
                    <p className="mt-0.5 font-display text-2xl font-bold text-brand-900">
                      {formatBudget(myProQuote.amount)}
                    </p>
                  </div>
                  {formatDisplayDate(myProQuote.submitted_at) && (
                    <div className="text-right text-xs text-slate-500">
                      <p className="font-medium text-slate-700">Submitted</p>
                      <p>{formatDisplayDate(myProQuote.submitted_at)}</p>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Your Scope &amp; Timeline
                  </p>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
                    {myProQuote.description}
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : job.status !== 'open' ? (
          <Card>
            <CardContent className="flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <JobStatusBadge status={job.status} />
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    No Longer Accepting Quotes
                  </h2>
                </div>
                <p className="text-sm text-slate-600">
                  {job.status === 'in_progress'
                    ? 'A verified Pro has already been hired and this job is currently in progress.'
                    : job.status === 'completed'
                      ? 'This job has been completed and is closed to new bids.'
                      : 'This job was cancelled by the homeowner and is closed to new bids.'}
                </p>
              </div>

              <Link
                to="/jobs"
                className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-brand-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-800"
              >
                Browse Open Jobs
              </Link>
            </CardContent>
          </Card>
        ) : !verification.verified ? (
          <Card className="border-amber-200 bg-amber-50/40" data-testid="pro-verification-required">
            <CardContent className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant="warning"
                    icon={<ShieldAlert className="h-3.5 w-3.5 text-amber-700" />}
                  >
                    Verification Required
                  </Badge>
                  <Badge variant="verified">$0 Lead Fees Once Verified</Badge>
                </div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Verify Your COI &amp; Business Documents to Bid Free
                </h2>
                <p className="max-w-2xl text-sm leading-relaxed text-slate-700">
                  FairWork requires every Pro to upload a current{' '}
                  <strong>Certificate of Insurance (COI)</strong> and{' '}
                  <strong>Business Registration</strong> (or sole-proprietor photo ID) before
                  submitting quotes. Once approved, you can bid on Denton County jobs with $0 lead
                  fees.
                </p>
                {(verification.certificate_of_insurance || verification.business_registration) && (
                  <p className="text-xs font-medium text-amber-800">
                    Your uploaded verification documents are currently under review. Check your
                    status or update documents in your Profile.
                  </p>
                )}
              </div>

              <Link
                to="/profile"
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-900 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
              >
                <ShieldCheck className="h-4 w-4 text-trust-400" aria-hidden="true" />
                Complete Verification in Profile
              </Link>
            </CardContent>
          </Card>
        ) : (
          <QuoteSubmitForm
            jobId={job.id}
            jobTitle={job.title}
            jobBudget={job.budget}
            onQuoteSubmitted={handleQuoteSubmitted}
          />
        )
      ) : isOwningHomeowner ? (
        <div className="space-y-8">
          {(job.status === 'in_progress' || job.status === 'completed') && (
            <section
              aria-labelledby="hired-pro-heading"
              data-testid="job-hired-pro-section"
              className="space-y-4"
            >
              <Card className="border-emerald-200 bg-gradient-to-r from-emerald-50/60 via-white to-trust-50/40">
                <CardHeader className="border-b border-emerald-100/80">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                      <h2
                        id="hired-pro-heading"
                        className="font-display text-xl font-bold text-slate-900"
                      >
                        {job.status === 'completed'
                          ? 'Completed Job & Hired Pro'
                          : 'Hired Pro Summary'}
                      </h2>
                    </div>
                    <JobStatusBadge status={job.status} />
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 pt-5">
                  {acceptedQuote ? (
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <Link
                            to={`/pros/${acceptedQuote.pro_id}`}
                            className="font-display text-lg font-bold text-slate-900 transition-colors hover:text-brand-700 hover:underline"
                          >
                            {acceptedQuote.business_name?.trim() ||
                              acceptedQuote.pro_name?.trim() ||
                              'FairWork Pro'}
                          </Link>
                          {acceptedQuote.verified === true && (
                            <Badge variant="verified">Verified COI</Badge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                          <StarRating
                            value={toFiniteNumber(acceptedQuote.rating, 0)}
                            size="sm"
                            showValue
                          />
                          <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                            <Briefcase className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                            {Math.max(0, Math.round(toFiniteNumber(acceptedQuote.completed_jobs, 0)))}{' '}
                            {Math.max(
                              0,
                              Math.round(toFiniteNumber(acceptedQuote.completed_jobs, 0))
                            ) === 1
                              ? 'job'
                              : 'jobs'}{' '}
                            completed
                          </span>
                        </div>

                        <p className="max-w-2xl whitespace-pre-line text-sm text-slate-700">
                          {acceptedQuote.description}
                        </p>
                      </div>

                      <div className="shrink-0 rounded-xl border border-emerald-200 bg-white px-5 py-3 text-left sm:text-right">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Agreed Price
                        </p>
                        <p className="mt-0.5 font-display text-2xl font-bold text-brand-900">
                          {formatBudget(acceptedQuote.amount)}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-700">
                      A verified Pro has been hired for this job and work is{' '}
                      {job.status === 'completed' ? 'completed' : 'currently in progress'}.
                    </p>
                  )}

                  <div className="rounded-xl border border-trust-200/70 bg-white/80 px-4 py-3 text-xs text-slate-700">
                    <strong className="font-semibold text-slate-900">FairWork Protection:</strong>{' '}
                    Pay only when work is completed and approved — transparent 6% platform fee ($3
                    minimum) and 100% of any tip goes directly to your Pro.
                  </div>

                  {/* Wave 3 M3B hook: mount <JobCompletionReview job={job} acceptedQuote={acceptedQuote} onJobUpdated={refreshJobAndQuotes} /> here */}
                </CardContent>
              </Card>
            </section>
          )}

          <QuoteComparison
            job={job}
            quotes={ownerQuotes}
            isLoading={ownerQuotesLoading}
            loadError={ownerQuotesError}
            onQuoteAccepted={handleQuoteAccepted}
            onRetry={() => {
              void refreshJobAndQuotes();
            }}
          />
        </div>
      ) : isOtherAuthenticatedUser ? (
        <Card className="border-slate-200 bg-slate-50/70" data-testid="job-readonly-notice">
          <CardContent className="py-5 text-sm text-slate-600">
            You are viewing this Denton County job in read-only mode. Only the homeowner who posted
            this job can review and accept quotes, and verified DFW Pros can submit bids on open
            jobs.
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
};

export default JobDetail;
