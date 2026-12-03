import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Pencil,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { jobService, proService, quoteService } from '../services/api';
import type {
  AcceptQuoteData,
  CompleteJobResponse,
  CreateReviewResponse,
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
import { formatBudget, formatLocation, parseLocationFields } from '../utils/formatLocation';
import JobCompletionPanel from './JobCompletionPanel';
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
  Input,
  JobStatusBadge,
  Modal,
  Skeleton,
  SkeletonCard,
  StarRating,
  Textarea,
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

const selectPrimaryProQuote = (
  quotes: QuoteWithPro[],
  userId: string,
  jobId?: string
): QuoteWithPro | null => {
  const mine = quotes.filter(
    (q) => q.pro_id === userId && (!q.job_id || !jobId || q.job_id === jobId)
  );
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
  const [ownerQuotesLoadedKey, setOwnerQuotesLoadedKey] = useState<string | null>(null);

  // Pro verification & quote state
  const [verification, setVerification] = useState<VerificationStatus>(EMPTY_VERIFICATION);
  const [proQuotes, setProQuotes] = useState<QuoteWithPro[]>([]);
  const [proDataLoading, setProDataLoading] = useState(false);
  const [proDataError, setProDataError] = useState<string | null>(null);
  const [proDataLoadedKey, setProDataLoadedKey] = useState<string | null>(null);
  const [proReloadTick, setProReloadTick] = useState(0);
  const [proJustSubmittedKey, setProJustSubmittedKey] = useState<string | null>(null);

  // Mount / route / session cancellation guards for imperative refreshes, retries, and callbacks
  const isMountedRef = useRef(true);
  const activeJobIdRef = useRef<string | undefined>(id);
  const activeUserIdRef = useRef<string | undefined>(user?.id);
  const refreshRequestIdRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      refreshRequestIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    activeJobIdRef.current = id;
    activeUserIdRef.current = user?.id;
    refreshRequestIdRef.current += 1;
    setProJustSubmittedKey(null);
  }, [id, user?.id]);

  // Fetch public job details by id
  useEffect(() => {
    setJob(null);
    setProJustSubmittedKey(null);
    setProQuotes([]);
    setProDataError(null);
    setProDataLoadedKey(null);
    setVerification(EMPTY_VERIFICATION);
    setProDataLoading(false);
    setOwnerQuotes([]);
    setOwnerQuotesError(null);
    setOwnerQuotesLoadedKey(null);
    setOwnerQuotesLoading(false);

    if (!id) {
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

  const currentJob = job && job.id === id ? job : null;

  const isGuest = !authLoading && (!isAuthenticated || !user);
  const isPro = !authLoading && isAuthenticated && user?.role === 'pro';
  const isOwningHomeowner =
    !authLoading &&
    isAuthenticated &&
    user?.role === 'homeowner' &&
    Boolean(currentJob?.homeowner_id) &&
    currentJob?.homeowner_id === user.id;
  const isOtherAuthenticatedUser = !authLoading && isAuthenticated && !isPro && !isOwningHomeowner;

  const expectedContextKey = currentJob && user ? `${currentJob.id}:${user.id}` : null;
  const proJustSubmitted = Boolean(
    expectedContextKey && proJustSubmittedKey === expectedContextKey
  );
  const isProContextPending =
    isPro && Boolean(currentJob) && (proDataLoading || proDataLoadedKey !== expectedContextKey);
  const isOwnerQuotesPending =
    isOwningHomeowner &&
    Boolean(currentJob) &&
    (ownerQuotesLoading || ownerQuotesLoadedKey !== expectedContextKey);

  // Fetch role-gated data only after auth finishes hydrating and currentJob matches :id
  useEffect(() => {
    if (authLoading || !currentJob || !id) {
      return;
    }

    if (!isPro && !isOwningHomeowner) {
      setOwnerQuotes([]);
      setOwnerQuotesError(null);
      setOwnerQuotesLoading(false);
      setOwnerQuotesLoadedKey(null);
      setProQuotes([]);
      setProDataError(null);
      setVerification(EMPTY_VERIFICATION);
      setProDataLoading(false);
      setProDataLoadedKey(null);
      setProJustSubmittedKey(null);
      return;
    }

    let active = true;
    const contextKey = user ? `${currentJob.id}:${user.id}` : null;

    if (isPro) {
      const fetchProContext = async () => {
        setProDataLoading(true);
        setProDataError(null);
        const [verResult, quotesResult] = await Promise.allSettled([
          proService.getVerificationStatus(),
          quoteService.getQuotesByJob(id),
        ]);

        if (!active) return;

        let nextError: string | null = null;

        if (verResult.status === 'fulfilled' && verResult.value?.profile) {
          setVerification(verResult.value.profile);
        } else if (
          verResult.status === 'rejected' &&
          getApiErrorStatus(verResult.reason) === 404
        ) {
          // 404 (no pros row yet) -> treat gracefully as unverified without error alert
          setVerification(EMPTY_VERIFICATION);
        } else if (verResult.status === 'rejected') {
          setVerification(EMPTY_VERIFICATION);
          nextError = extractApiError(
            verResult.reason,
            'Unable to check your Pro verification status. Please try again.'
          );
        } else {
          setVerification(EMPTY_VERIFICATION);
        }

        if (quotesResult.status === 'fulfilled' && Array.isArray(quotesResult.value?.data)) {
          setProQuotes(quotesResult.value.data);
        } else if (quotesResult.status === 'rejected') {
          setProQuotes([]);
          if (!nextError) {
            nextError = extractApiError(
              quotesResult.reason,
              'Unable to load your quote status for this job. Please try again.'
            );
          }
        } else {
          setProQuotes([]);
        }

        setProDataError(nextError);
        setProDataLoadedKey(contextKey);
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
            setOwnerQuotesLoadedKey(contextKey);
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
  }, [
    authLoading,
    currentJob?.id,
    id,
    isOwningHomeowner,
    isPro,
    proReloadTick,
    reloadTick,
    user?.id,
  ]);

  const refreshJobAndQuotes = useCallback(async () => {
    if (!id) return;
    const targetJobId = id;
    const targetUserId = user?.id ?? null;
    const requestId = ++refreshRequestIdRef.current;

    const [jobRes, quotesRes] = await Promise.allSettled([
      jobService.getJobById(targetJobId),
      isOwningHomeowner || isPro ? quoteService.getQuotesByJob(targetJobId) : Promise.resolve(null),
    ]);

    if (
      !isMountedRef.current ||
      activeJobIdRef.current !== targetJobId ||
      (activeUserIdRef.current ?? null) !== targetUserId ||
      refreshRequestIdRef.current !== requestId
    ) {
      return;
    }

    if (jobRes.status === 'fulfilled' && jobRes.value?.data) {
      setJob(jobRes.value.data);
    }

    if (quotesRes.status === 'fulfilled' && quotesRes.value && Array.isArray(quotesRes.value.data)) {
      const contextKey = targetUserId ? `${targetJobId}:${targetUserId}` : null;
      if (isOwningHomeowner) {
        setOwnerQuotes(quotesRes.value.data);
        setOwnerQuotesError(null);
        setOwnerQuotesLoadedKey(contextKey);
      } else if (isPro) {
        setProQuotes(quotesRes.value.data);
        setProDataError(null);
        setProDataLoadedKey(contextKey);
      }
    }
  }, [id, isOwningHomeowner, isPro, user?.id]);

  const handleRetryOwnerQuotes = useCallback(async () => {
    if (!id || !isOwningHomeowner) return;
    const targetJobId = id;
    const targetUserId = user?.id ?? null;
    const requestId = ++refreshRequestIdRef.current;

    setOwnerQuotesLoading(true);
    setOwnerQuotesError(null);

    try {
      const response = await quoteService.getQuotesByJob(targetJobId);
      if (
        !isMountedRef.current ||
        activeJobIdRef.current !== targetJobId ||
        (activeUserIdRef.current ?? null) !== targetUserId ||
        refreshRequestIdRef.current !== requestId
      ) {
        return;
      }
      const list = Array.isArray(response?.data) ? response.data : [];
      setOwnerQuotes(list);
      setOwnerQuotesError(null);
      setOwnerQuotesLoadedKey(targetUserId ? `${targetJobId}:${targetUserId}` : null);
    } catch (err) {
      if (
        !isMountedRef.current ||
        activeJobIdRef.current !== targetJobId ||
        (activeUserIdRef.current ?? null) !== targetUserId ||
        refreshRequestIdRef.current !== requestId
      ) {
        return;
      }
      setOwnerQuotesError(
        extractApiError(err, 'Unable to load quotes for this job. Please try again.')
      );
      setOwnerQuotesLoadedKey(targetUserId ? `${targetJobId}:${targetUserId}` : null);
    } finally {
      if (
        isMountedRef.current &&
        activeJobIdRef.current === targetJobId &&
        (activeUserIdRef.current ?? null) === targetUserId &&
        refreshRequestIdRef.current === requestId
      ) {
        setOwnerQuotesLoading(false);
      }
    }
  }, [id, isOwningHomeowner, user?.id]);

  const handleQuoteSubmitted = useCallback((createdQuote: Quote) => {
    if (!isMountedRef.current || !createdQuote) {
      return;
    }
    const targetJobId = activeJobIdRef.current;
    const targetUserId = activeUserIdRef.current;
    if (!targetJobId || !targetUserId) {
      return;
    }
    if (createdQuote.job_id && createdQuote.job_id !== targetJobId) {
      return;
    }
    if (createdQuote.pro_id && createdQuote.pro_id !== targetUserId) {
      return;
    }

    setProQuotes([createdQuote]);
    setProJustSubmittedKey(`${targetJobId}:${targetUserId}`);
    setJob((prev) =>
      prev && prev.id === targetJobId && (!createdQuote.job_id || prev.id === createdQuote.job_id)
        ? {
            ...prev,
            quote_count: toFiniteNumber(prev.quote_count, 0) + 1,
          }
        : prev
    );
  }, []);

  const handleQuoteAccepted = useCallback(
    async (result: AcceptQuoteData) => {
      if (!isMountedRef.current || !result || activeJobIdRef.current !== result.job_id) {
        return;
      }

      // Immediately reflect accepted state in UI, then refresh canonical data if available
      setJob((prev) =>
        prev && prev.id === result.job_id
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
          if (q.job_id && q.job_id !== result.job_id) {
            return q;
          }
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

  const handleJobCompleted = useCallback(
    async (result: CompleteJobResponse) => {
      if (!isMountedRef.current || !result?.data || activeJobIdRef.current !== result.data.id) {
        return;
      }

      setJob((prev) =>
        prev && prev.id === result.data.id
          ? {
              ...prev,
              ...result.data,
              status: 'completed',
              agreed_amount_cents:
                result.settlement?.agreed_amount_cents ?? result.data.agreed_amount_cents,
              platform_fee_cents:
                result.settlement?.platform_fee_cents ?? result.data.platform_fee_cents,
              tip_cents: result.settlement?.tip_cents ?? result.data.tip_cents,
              pro_payout_cents: result.settlement?.pro_payout_cents ?? result.data.pro_payout_cents,
              total_charged_cents:
                result.settlement?.total_charged_cents ?? result.data.total_charged_cents,
              paid_at: result.settlement?.paid_at ?? result.data.paid_at,
            }
          : prev
      );

      await refreshJobAndQuotes();
    },
    [refreshJobAndQuotes]
  );

  const handleReviewSubmitted = useCallback(
    async (result: CreateReviewResponse) => {
      if (!isMountedRef.current || !result?.data || activeJobIdRef.current !== result.data.job_id) {
        return;
      }

      if (result.pro_metrics) {
        setOwnerQuotes((prev) =>
          prev.map((q) =>
            q.pro_id === result.pro_metrics.pro_id
              ? {
                  ...q,
                  rating: result.pro_metrics.rating,
                  completed_jobs: result.pro_metrics.completed_jobs,
                }
              : q
          )
        );
      }

      await refreshJobAndQuotes();
    },
    [refreshJobAndQuotes]
  );

  // M7.2 Pro quote edit / withdraw state
  const [editingProQuote, setEditingProQuote] = useState(false);
  const [editQuoteAmount, setEditQuoteAmount] = useState('');
  const [editQuoteDescription, setEditQuoteDescription] = useState('');
  const [proQuoteActionBusy, setProQuoteActionBusy] = useState(false);
  const [proQuoteActionError, setProQuoteActionError] = useState<string | null>(null);

  // M7.2 Homeowner edit / cancel job on /jobs/:id state
  const [editJobOpen, setEditJobOpen] = useState(false);
  const [editJobTitle, setEditJobTitle] = useState('');
  const [editJobBudget, setEditJobBudget] = useState('');
  const [editJobCity, setEditJobCity] = useState('');
  const [editJobZip, setEditJobZip] = useState('');
  const [editJobDesc, setEditJobDesc] = useState('');
  const [editJobBusy, setEditJobBusy] = useState(false);
  const [editJobError, setEditJobError] = useState<string | null>(null);
  const [cancelJobOpen, setCancelJobOpen] = useState(false);
  const [cancelJobBusy, setCancelJobBusy] = useState(false);
  const [cancelJobError, setCancelJobError] = useState<string | null>(null);

  useEffect(() => {
    setEditingProQuote(false);
    setProQuoteActionError(null);
    setEditJobOpen(false);
    setCancelJobOpen(false);
    setEditJobError(null);
    setCancelJobError(null);
  }, [id, user?.id]);

  const handleQuoteDeclined = useCallback(
    async (quoteId: string) => {
      setOwnerQuotes((prev) =>
        prev.map((q) => (q.id === quoteId ? { ...q, status: 'declined' } : q))
      );
      await refreshJobAndQuotes();
    },
    [refreshJobAndQuotes]
  );

  const openEditJobModal = () => {
    if (!currentJob) return;
    const loc = parseLocationFields(currentJob.location);
    setEditJobTitle(currentJob.title);
    setEditJobBudget(currentJob.budget != null ? String(currentJob.budget) : '');
    setEditJobCity(loc.city);
    setEditJobZip(loc.zip);
    setEditJobDesc(currentJob.description);
    setEditJobError(null);
    setEditJobOpen(true);
  };

  const handleSaveJobEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentJob || editJobBusy) return;
    const parsedBudget = Number(editJobBudget);
    if (!editJobTitle.trim() || !editJobDesc.trim() || !Number.isFinite(parsedBudget) || parsedBudget <= 0) {
      setEditJobError('Please enter a valid title, description, and positive budget.');
      return;
    }
    setEditJobBusy(true);
    setEditJobError(null);
    try {
      const res = await jobService.updateJob(currentJob.id, {
        title: editJobTitle.trim(),
        description: editJobDesc.trim(),
        budget: parsedBudget,
        location: {
          city: editJobCity.trim() || 'Denton',
          zip: editJobZip.trim() || undefined,
        },
      });
      if (res?.data) {
        setJob(res.data);
      }
      setEditJobOpen(false);
      await refreshJobAndQuotes();
    } catch (err) {
      setEditJobError(extractApiError(err, 'Unable to save job changes.'));
    } finally {
      setEditJobBusy(false);
    }
  };

  const handleConfirmCancelJob = async () => {
    if (!currentJob || cancelJobBusy) return;
    setCancelJobBusy(true);
    setCancelJobError(null);
    try {
      const res = await jobService.cancelJob(currentJob.id);
      setJob((prev) => (prev ? { ...prev, ...(res?.data || {}), status: 'cancelled' } : prev));
      setCancelJobOpen(false);
      await refreshJobAndQuotes();
    } catch (err) {
      setCancelJobError(extractApiError(err, 'Unable to cancel this job.'));
    } finally {
      setCancelJobBusy(false);
    }
  };

  const handleSaveProQuoteEdit = async (quoteId: string, event: React.FormEvent) => {
    event.preventDefault();
    if (proQuoteActionBusy) return;
    const parsedAmount = Number(editQuoteAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || !editQuoteDescription.trim()) {
      setProQuoteActionError('Enter a valid positive quote amount and scope description.');
      return;
    }
    setProQuoteActionBusy(true);
    setProQuoteActionError(null);
    try {
      const res = await quoteService.updateQuote(quoteId, {
        amount: parsedAmount,
        description: editQuoteDescription.trim(),
      });
      if (res?.data) {
        setProQuotes((prev) =>
          prev.map((q) => (q.id === quoteId ? { ...q, ...res.data } : q))
        );
      }
      setEditingProQuote(false);
    } catch (err) {
      setProQuoteActionError(extractApiError(err, 'Unable to update your quote.'));
    } finally {
      setProQuoteActionBusy(false);
    }
  };

  const handleWithdrawProQuote = async (quoteId: string) => {
    if (proQuoteActionBusy) return;
    setProQuoteActionBusy(true);
    setProQuoteActionError(null);
    try {
      await quoteService.withdrawQuote(quoteId);
      setProQuotes((prev) => prev.filter((q) => q.id !== quoteId));
      setProJustSubmittedKey(null);
      setEditingProQuote(false);
      setJob((prev) =>
        prev
          ? { ...prev, quote_count: Math.max(0, toFiniteNumber(prev.quote_count, 1) - 1) }
          : prev
      );
    } catch (err) {
      setProQuoteActionError(extractApiError(err, 'Unable to withdraw your quote.'));
    } finally {
      setProQuoteActionBusy(false);
    }
  };

  const myProQuote = useMemo(() => {
    if (!user || !currentJob) return null;
    return selectPrimaryProQuote(proQuotes, user.id, currentJob.id);
  }, [currentJob, proQuotes, user]);

  const acceptedQuote = useMemo(() => {
    if (!currentJob) return null;
    const matchingQuotes = ownerQuotes.filter((q) => !q.job_id || q.job_id === currentJob.id);
    return (
      matchingQuotes.find((q) => q.status === 'accepted') ??
      (currentJob.accepted_quote_id
        ? matchingQuotes.find((q) => q.id === currentJob.accepted_quote_id)
        : undefined) ??
      null
    );
  }, [currentJob, ownerQuotes]);

  const isJobPending = jobLoading || (Boolean(id) && !notFound && !jobError && !currentJob);

  if (isJobPending) {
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

  if (jobError || !currentJob) {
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

  const homeownerLabel =
    currentJob.homeowner_name || currentJob.provider_name || 'Denton County Homeowner';
  const postedDate = formatDisplayDate(currentJob.created_at);
  const formattedLocation = formatLocation(currentJob.location);
  const formattedBudget = formatBudget(currentJob.budget);
  const statusMeta = getJobStatusMeta(currentJob.status);
  const quoteCount = toFiniteNumber(currentJob.quote_count, Number.NaN);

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
            <JobStatusBadge status={currentJob.status} />
            {currentJob.category && <Badge variant="default">{currentJob.category}</Badge>}
            {currentJob.service_name && currentJob.service_name !== currentJob.category && (
              <Badge variant="neutral">{currentJob.service_name}</Badge>
            )}
          </div>

          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-2">
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                {currentJob.title}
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
                {Number.isFinite(quoteCount) && quoteCount >= 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <MessageSquare className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    <span>
                      {quoteCount} {quoteCount === 1 ? 'quote' : 'quotes'}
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

        <CardContent className="space-y-4 pt-6">
          <div className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Job Scope &amp; Details
            </h2>
            <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700 sm:text-base">
              {currentJob.description}
            </p>
          </div>

          {isOwningHomeowner && currentJob.status === 'open' && (
            <div
              className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4"
              data-testid="job-detail-owner-actions"
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={openEditJobModal}
                leftIcon={<Pencil className="h-3.5 w-3.5" />}
              >
                Edit Job
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setCancelJobError(null);
                  setCancelJobOpen(true);
                }}
                leftIcon={<Trash2 className="h-3.5 w-3.5 text-red-600" />}
              >
                Cancel Job
              </Button>
            </div>
          )}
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
        isProContextPending ? (
          <SkeletonCard />
        ) : proDataError ? (
          <Alert variant="error" title="Unable to Load Pro Bidding Status">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <span>{proDataError}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setProReloadTick((prev) => prev + 1)}
              >
                Try Again
              </Button>
            </div>
          </Alert>
        ) : myProQuote ? (
          <div className="space-y-5">
            {myProQuote.status === 'accepted' && (
              <Alert variant="success" title="You were hired for this job!">
                The homeowner accepted your quote of{' '}
                <strong>{formatBudget(myProQuote.amount)}</strong>. Complete the agreed scope to
                receive payout (6% platform fee / $3 minimum; 100% of tips go directly to you).
              </Alert>
            )}

            {myProQuote.status !== 'accepted' && currentJob.status !== 'open' && (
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
                {proQuoteActionError && (
                  <Alert
                    variant="error"
                    onDismiss={() => setProQuoteActionError(null)}
                  >
                    {proQuoteActionError}
                  </Alert>
                )}

                {editingProQuote ? (
                  <form
                    onSubmit={(e) => void handleSaveProQuoteEdit(myProQuote.id, e)}
                    className="space-y-4"
                    data-testid="edit-pro-quote-form"
                  >
                    <Input
                      id="edit-quote-amount"
                      label="Updated Quoted Price (USD)"
                      type="number"
                      step="0.01"
                      min="1"
                      value={editQuoteAmount}
                      onChange={(e) => setEditQuoteAmount(e.target.value)}
                      required
                    />
                    <Textarea
                      id="edit-quote-description"
                      label="Updated Scope & Timeline"
                      rows={3}
                      value={editQuoteDescription}
                      onChange={(e) => setEditQuoteDescription(e.target.value)}
                      required
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={proQuoteActionBusy}
                        onClick={() => {
                          setEditingProQuote(false);
                          setProQuoteActionError(null);
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        variant="secondary"
                        size="sm"
                        isLoading={proQuoteActionBusy}
                      >
                        Save Quote Changes
                      </Button>
                    </div>
                  </form>
                ) : (
                  <>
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

                    {myProQuote.status === 'active' && currentJob.status === 'open' && (
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={proQuoteActionBusy}
                          onClick={() => {
                            setEditQuoteAmount(String(myProQuote.amount));
                            setEditQuoteDescription(myProQuote.description);
                            setProQuoteActionError(null);
                            setEditingProQuote(true);
                          }}
                          leftIcon={<Pencil className="h-3.5 w-3.5" />}
                        >
                          Edit Quote
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={proQuoteActionBusy}
                          isLoading={proQuoteActionBusy}
                          onClick={() => void handleWithdrawProQuote(myProQuote.id)}
                          leftIcon={<Trash2 className="h-3.5 w-3.5 text-red-600" />}
                        >
                          Withdraw Quote
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        ) : currentJob.status !== 'open' ? (
          <Card>
            <CardContent className="flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <JobStatusBadge status={currentJob.status} />
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    No Longer Accepting Quotes
                  </h2>
                </div>
                <p className="text-sm text-slate-600">
                  {currentJob.status === 'in_progress'
                    ? 'A verified Pro has already been hired and this job is currently in progress.'
                    : currentJob.status === 'completed'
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
            key={expectedContextKey ?? currentJob.id}
            jobId={currentJob.id}
            jobTitle={currentJob.title}
            jobBudget={currentJob.budget}
            onQuoteSubmitted={handleQuoteSubmitted}
          />
        )
      ) : isOwningHomeowner ? (
        <div className="space-y-8">
          {(currentJob.status === 'in_progress' || currentJob.status === 'completed') && (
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
                        {currentJob.status === 'completed'
                          ? 'Completed Job & Hired Pro'
                          : 'Hired Pro Summary'}
                      </h2>
                    </div>
                    <JobStatusBadge status={currentJob.status} />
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
                      {currentJob.status === 'completed' ? 'completed' : 'currently in progress'}.
                    </p>
                  )}

                  <div className="rounded-xl border border-trust-200/70 bg-white/80 px-4 py-3 text-xs text-slate-700">
                    <strong className="font-semibold text-slate-900">FairWork Protection:</strong>{' '}
                    Pay only when work is completed and approved — transparent 6% platform fee ($3
                    minimum) and 100% of any tip goes directly to your Pro.
                  </div>
                </CardContent>
              </Card>
            </section>
          )}

          {(currentJob.status === 'in_progress' || currentJob.status === 'completed') && (
            <JobCompletionPanel
              job={currentJob}
              acceptedQuote={acceptedQuote}
              onJobCompleted={handleJobCompleted}
              onReviewSubmitted={handleReviewSubmitted}
            />
          )}

          <QuoteComparison
            job={currentJob}
            quotes={ownerQuotes}
            isLoading={isOwnerQuotesPending}
            loadError={ownerQuotesError}
            onQuoteAccepted={handleQuoteAccepted}
            onQuoteDeclined={handleQuoteDeclined}
            onRetry={() => {
              void handleRetryOwnerQuotes();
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

      {/* Homeowner Edit Open Job Modal */}
      <Modal
        isOpen={editJobOpen}
        onClose={() => {
          if (!editJobBusy) setEditJobOpen(false);
        }}
        title="Edit Job Posting"
        description="Update your job scope, budget, or Denton County location while bidding is open."
      >
        <form onSubmit={(e) => void handleSaveJobEdit(e)} className="space-y-4">
          {editJobError && <Alert variant="error">{editJobError}</Alert>}
          <Input
            id="detail-edit-job-title"
            label="Job Title"
            value={editJobTitle}
            onChange={(e) => setEditJobTitle(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Input
              id="detail-edit-job-budget"
              label="Budget (USD)"
              type="number"
              min="1"
              value={editJobBudget}
              onChange={(e) => setEditJobBudget(e.target.value)}
              required
            />
            <Input
              id="detail-edit-job-city"
              label="City"
              value={editJobCity}
              onChange={(e) => setEditJobCity(e.target.value)}
            />
            <Input
              id="detail-edit-job-zip"
              label="ZIP Code"
              value={editJobZip}
              onChange={(e) => setEditJobZip(e.target.value)}
            />
          </div>
          <Textarea
            id="detail-edit-job-desc"
            label="Job Description"
            rows={4}
            value={editJobDesc}
            onChange={(e) => setEditJobDesc(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={editJobBusy}
              onClick={() => setEditJobOpen(false)}
            >
              Close
            </Button>
            <Button type="submit" variant="primary" isLoading={editJobBusy}>
              Save Job Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Homeowner Cancel Open Job Modal */}
      <Modal
        isOpen={cancelJobOpen}
        onClose={() => {
          if (!cancelJobBusy) setCancelJobOpen(false);
        }}
        title="Cancel Job Posting"
        description="Cancelling closes this job to new quotes. You can always post a new job later."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={cancelJobBusy}
              onClick={() => setCancelJobOpen(false)}
            >
              Keep Job Open
            </Button>
            <Button
              type="button"
              variant="danger"
              isLoading={cancelJobBusy}
              onClick={() => void handleConfirmCancelJob()}
            >
              Confirm Cancel Job
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {cancelJobError && <Alert variant="error">{cancelJobError}</Alert>}
          <p className="text-sm text-slate-600">
            Are you sure you want to cancel <strong>{currentJob.title}</strong>?
          </p>
        </div>
      </Modal>
    </div>
  );
};

export default JobDetail;
