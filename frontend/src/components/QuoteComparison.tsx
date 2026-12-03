import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpDown,
  Award,
  Briefcase,
  Calendar,
  CheckCircle2,
  DollarSign,
  MessageSquare,
  ShieldCheck,
} from 'lucide-react';
import { quoteService } from '../services/api';
import type { AcceptQuoteData, Job, JobStatus, QuoteStatus, QuoteWithPro } from '../types/api';
import { extractApiError, formatDisplayDate, toFiniteNumber } from '../utils/apiError';
import { formatBudget } from '../utils/formatLocation';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  EmptyState,
  Modal,
  SkeletonCard,
  StarRating,
} from './ui';
import type { BadgeVariant } from './ui';

export interface QuoteComparisonProps {
  job: Job;
  /** Optional pre-fetched quotes controlled by parent (JobDetail). When omitted, QuoteComparison fetches via quoteService.getQuotesByJob(job.id). */
  quotes?: QuoteWithPro[];
  /** Optional loading flag controlled by parent */
  isLoading?: boolean;
  /** Optional load error controlled by parent */
  loadError?: string | null;
  /** Optional callback fired after accepting a quote so parent can refresh Job & Quotes */
  onQuoteAccepted?: (result: AcceptQuoteData) => Promise<void> | void;
  /** Optional callback fired after declining an active quote */
  onQuoteDeclined?: (quoteId: string) => Promise<void> | void;
  /** Optional retry callback when parent owns quote loading */
  onRetry?: () => void;
}

type SortOption = 'recommended' | 'lowest_price' | 'highest_rated';

const QUOTE_STATUS_META: Record<QuoteStatus, { label: string; variant: BadgeVariant }> = {
  active: { label: 'Active', variant: 'info' },
  accepted: { label: 'Accepted', variant: 'success' },
  declined: { label: 'Declined', variant: 'neutral' },
};

const STATUS_SORT_ORDER: Record<QuoteStatus, number> = {
  accepted: 0,
  active: 1,
  declined: 2,
};

const SORT_OPTIONS: readonly { value: SortOption; label: string }[] = [
  { value: 'recommended', label: 'Recommended' },
  { value: 'lowest_price', label: 'Lowest Price' },
  { value: 'highest_rated', label: 'Highest Rated' },
];

const getProDisplayName = (quote: QuoteWithPro): string => {
  const business = quote.business_name?.trim();
  if (business) return business;
  const proName = quote.pro_name?.trim();
  if (proName) return proName;
  return 'FairWork Pro';
};

const QuoteComparison = ({
  job,
  quotes: controlledQuotes,
  isLoading: controlledLoading,
  loadError: controlledLoadError,
  onQuoteAccepted,
  onQuoteDeclined,
  onRetry,
}: QuoteComparisonProps) => {
  const isControlled = controlledQuotes !== undefined;

  const [localQuotes, setLocalQuotes] = useState<QuoteWithPro[]>([]);
  const [localLoading, setLocalLoading] = useState<boolean>(!isControlled);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localJobStatus, setLocalJobStatus] = useState<JobStatus>(job.status);
  const [reloadTick, setReloadTick] = useState(0);

  const [sortBy, setSortBy] = useState<SortOption>('recommended');
  const [confirmQuote, setConfirmQuote] = useState<QuoteWithPro | null>(null);
  const [isAccepting, setIsAccepting] = useState(false);
  const [decliningQuoteId, setDecliningQuoteId] = useState<string | null>(null);
  const isAcceptingRef = useRef(false);
  const isMountedRef = useRef(true);
  const activeJobIdRef = useRef(job.id);
  const acceptRequestIdRef = useRef(0);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [acceptSuccess, setAcceptSuccess] = useState<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      acceptRequestIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    setLocalJobStatus(job.status);
  }, [job.id, job.status]);

  useEffect(() => {
    activeJobIdRef.current = job.id;
    acceptRequestIdRef.current += 1;
    isAcceptingRef.current = false;
    setIsAccepting(false);
    setConfirmQuote(null);
    setAcceptError(null);
    setAcceptSuccess(null);
  }, [job.id]);

  useEffect(() => {
    if (isControlled) {
      return;
    }

    let active = true;
    const fetchQuotes = async () => {
      setLocalLoading(true);
      setLocalError(null);
      try {
        const response = await quoteService.getQuotesByJob(job.id);
        if (!active) return;
        const list = Array.isArray(response?.data) ? response.data : [];
        setLocalQuotes(list);
      } catch (err) {
        if (!active) return;
        setLocalError(
          extractApiError(err, 'Unable to load quotes for this job. Please try again.')
        );
      } finally {
        if (active) {
          setLocalLoading(false);
        }
      }
    };

    void fetchQuotes();
    return () => {
      active = false;
    };
  }, [isControlled, job.id, reloadTick]);

  const effectiveQuotes = isControlled ? controlledQuotes : localQuotes;
  const effectiveLoading = isControlled ? Boolean(controlledLoading) : localLoading;
  const effectiveLoadError = isControlled ? (controlledLoadError ?? null) : localError;
  const effectiveJobStatus: JobStatus = isControlled ? job.status : localJobStatus;

  const activeQuotes = useMemo(
    () => effectiveQuotes.filter((q) => q.status === 'active'),
    [effectiveQuotes]
  );

  const hasComparisonHighlights = activeQuotes.length >= 2;

  const lowestActiveAmount = useMemo(() => {
    if (!hasComparisonHighlights) return null;
    const numericAmounts = activeQuotes
      .map((q) => toFiniteNumber(q.amount, Number.POSITIVE_INFINITY))
      .filter((val) => Number.isFinite(val));
    if (numericAmounts.length === 0) return null;
    return Math.min(...numericAmounts);
  }, [activeQuotes, hasComparisonHighlights]);

  const highestActiveRating = useMemo(() => {
    if (!hasComparisonHighlights) return null;
    const maxRating = Math.max(...activeQuotes.map((q) => toFiniteNumber(q.rating, 0)));
    return maxRating > 0 ? maxRating : null;
  }, [activeQuotes, hasComparisonHighlights]);

  const sortedQuotes = useMemo(() => {
    return [...effectiveQuotes].sort((a, b) => {
      const statusDiff =
        (STATUS_SORT_ORDER[a.status] ?? 99) - (STATUS_SORT_ORDER[b.status] ?? 99);
      if (statusDiff !== 0) return statusDiff;

      const amountA = toFiniteNumber(a.amount, Number.POSITIVE_INFINITY);
      const amountB = toFiniteNumber(b.amount, Number.POSITIVE_INFINITY);
      const ratingA = toFiniteNumber(a.rating, 0);
      const ratingB = toFiniteNumber(b.rating, 0);
      const jobsA = toFiniteNumber(a.completed_jobs, 0);
      const jobsB = toFiniteNumber(b.completed_jobs, 0);

      if (sortBy === 'lowest_price') {
        if (amountA !== amountB) return amountA - amountB;
        if (ratingB !== ratingA) return ratingB - ratingA;
        return jobsB - jobsA;
      }

      if (sortBy === 'highest_rated') {
        if (ratingB !== ratingA) return ratingB - ratingA;
        if (jobsB !== jobsA) return jobsB - jobsA;
        return amountA - amountB;
      }

      // Recommended (merit order): Verified COI -> Rating -> Completed Jobs -> Lowest Price
      const verifiedDiff = Number(Boolean(b.verified)) - Number(Boolean(a.verified));
      if (verifiedDiff !== 0) return verifiedDiff;
      if (ratingB !== ratingA) return ratingB - ratingA;
      if (jobsB !== jobsA) return jobsB - jobsA;
      return amountA - amountB;
    });
  }, [effectiveQuotes, sortBy]);

  const handleCloseModal = useCallback(() => {
    if (isAccepting || isAcceptingRef.current) {
      return;
    }
    setConfirmQuote(null);
    setAcceptError(null);
  }, [isAccepting]);

  const handleConfirmAccept = async () => {
    if (!confirmQuote || isAccepting || isAcceptingRef.current) return;

    const targetQuote = confirmQuote;
    const targetJobId = job.id;
    const requestId = ++acceptRequestIdRef.current;
    const isStale = () =>
      !isMountedRef.current ||
      activeJobIdRef.current !== targetJobId ||
      acceptRequestIdRef.current !== requestId;

    isAcceptingRef.current = true;
    setIsAccepting(true);
    setAcceptError(null);

    try {
      const response = await quoteService.acceptQuote(targetQuote.id);
      if (isStale()) return;

      const resultData: AcceptQuoteData = response?.data ?? {
        job_id: targetJobId,
        quote_id: targetQuote.id,
        pro_id: targetQuote.pro_id,
        status: 'in_progress',
      };

      const hiredName = getProDisplayName(targetQuote);
      const agreedPrice = formatBudget(targetQuote.amount);

      if (!isControlled) {
        setLocalJobStatus(resultData.status || 'in_progress');
        setLocalQuotes((prev) =>
          prev.map((q) => {
            if (q.id === targetQuote.id) {
              return { ...q, status: 'accepted' };
            }
            if (q.status === 'active') {
              return { ...q, status: 'declined' };
            }
            return q;
          })
        );
      }

      setConfirmQuote(null);
      setAcceptSuccess(
        `You hired ${hiredName} for ${agreedPrice}. This job is now In Progress and other active quotes have been declined.`
      );

      if (onQuoteAccepted) {
        try {
          await onQuoteAccepted(resultData);
        } catch {
          // Quote acceptance already succeeded on the server; do not surface an accept error alongside success.
        }
      }
    } catch (err) {
      if (isStale()) return;
      setAcceptError(
        extractApiError(
          err,
          'We could not accept this quote right now. Please refresh and try again.'
        )
      );
    } finally {
      if (isStale()) return;
      isAcceptingRef.current = false;
      setIsAccepting(false);
    }
  };

  const handleDeclineQuote = async (quote: QuoteWithPro) => {
    if (decliningQuoteId || isAccepting || isAcceptingRef.current) return;
    setDecliningQuoteId(quote.id);
    setAcceptError(null);
    setAcceptSuccess(null);
    try {
      await quoteService.declineQuote(quote.id);
      if (!isMountedRef.current || activeJobIdRef.current !== job.id) return;
      if (!isControlled) {
        setLocalQuotes((prev) =>
          prev.map((q) => (q.id === quote.id ? { ...q, status: 'declined' } : q))
        );
      }
      setAcceptSuccess(`Declined quote from ${getProDisplayName(quote)}.`);
      if (onQuoteDeclined) {
        try {
          await onQuoteDeclined(quote.id);
        } catch {
          // Decline succeeded on server
        }
      }
    } catch (err) {
      if (!isMountedRef.current || activeJobIdRef.current !== job.id) return;
      setAcceptError(
        extractApiError(err, 'Unable to decline this quote right now. Please try again.')
      );
    } finally {
      if (isMountedRef.current) {
        setDecliningQuoteId(null);
      }
    }
  };

  const handleRetryLoad = () => {
    if (isControlled) {
      onRetry?.();
    } else {
      setReloadTick((prev) => prev + 1);
    }
  };

  if (effectiveLoading) {
    return (
      <section aria-labelledby="quotes-comparison-heading" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2
            id="quotes-comparison-heading"
            className="font-display text-xl font-bold text-slate-900"
          >
            Compare Quotes
          </h2>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </section>
    );
  }

  if (effectiveLoadError) {
    return (
      <section aria-labelledby="quotes-comparison-heading" className="space-y-4">
        <h2
          id="quotes-comparison-heading"
          className="font-display text-xl font-bold text-slate-900"
        >
          Compare Quotes
        </h2>
        <Alert variant="error" title="Could Not Load Quotes">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{effectiveLoadError}</span>
            <Button type="button" variant="outline" size="sm" onClick={handleRetryLoad}>
              Try Again
            </Button>
          </div>
        </Alert>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="quotes-comparison-heading"
      data-testid="quote-comparison-section"
      className="space-y-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="quotes-comparison-heading"
              className="font-display text-xl font-bold text-slate-900"
            >
              {effectiveJobStatus === 'open' ? 'Compare Pro Quotes' : 'Submitted Quotes'}
            </h2>
            <Badge variant="default">
              {effectiveQuotes.length} {effectiveQuotes.length === 1 ? 'Quote' : 'Quotes'}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {effectiveJobStatus === 'open'
              ? 'Compare verified DFW Pros side-by-side by credentials, merit rating, completed jobs, and price.'
              : 'Review the accepted quote and quote history for this job.'}
          </p>
        </div>

        {effectiveQuotes.length >= 2 && (
          <div
            role="group"
            aria-label="Sort quotes"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm"
          >
            <span className="inline-flex items-center gap-1 px-2 text-xs font-medium text-slate-500">
              <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
              Sort:
            </span>
            {SORT_OPTIONS.map((option) => {
              const isSelected = sortBy === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSortBy(option.value)}
                  className={[
                    'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                    'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                    isSelected
                      ? 'bg-brand-900 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
                  ].join(' ')}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {acceptSuccess && (
        <Alert
          variant="success"
          title="Pro Hired Successfully"
          onDismiss={() => setAcceptSuccess(null)}
        >
          {acceptSuccess}
        </Alert>
      )}

      {acceptError && !confirmQuote && (
        <Alert
          variant="error"
          title="Unable to Accept Quote"
          onDismiss={() => setAcceptError(null)}
        >
          {acceptError}
        </Alert>
      )}

      {sortedQuotes.length === 0 ? (
        <EmptyState
          icon={<MessageSquare className="h-6 w-6" />}
          title="No Quotes Yet"
          description="No quotes yet — verified DFW Pros can bid free ($0 lead fees)."
        />
      ) : (
        <div
          className={[
            'grid gap-5',
            sortedQuotes.length >= 3 ? 'md:grid-cols-2 lg:grid-cols-3' : 'md:grid-cols-2',
          ].join(' ')}
        >
          {sortedQuotes.map((quote) => {
            const proDisplayName = getProDisplayName(quote);
            const showIndividualName =
              Boolean(quote.business_name?.trim()) &&
              Boolean(quote.pro_name?.trim()) &&
              quote.business_name?.trim() !== quote.pro_name?.trim();
            const numericAmount = toFiniteNumber(quote.amount, Number.POSITIVE_INFINITY);
            const numericRating = toFiniteNumber(quote.rating, 0);
            const completedJobsCount = Math.max(0, Math.round(toFiniteNumber(quote.completed_jobs, 0)));
            const submittedDate = formatDisplayDate(quote.submitted_at);
            const statusMeta = QUOTE_STATUS_META[quote.status] ?? {
              label: quote.status,
              variant: 'neutral' as BadgeVariant,
            };

            const isLowestPrice =
              hasComparisonHighlights &&
              quote.status === 'active' &&
              lowestActiveAmount !== null &&
              Number.isFinite(numericAmount) &&
              numericAmount === lowestActiveAmount;

            const isHighestRated =
              hasComparisonHighlights &&
              quote.status === 'active' &&
              highestActiveRating !== null &&
              numericRating === highestActiveRating;

            const canHire = effectiveJobStatus === 'open' && quote.status === 'active';

            return (
              <Card
                key={quote.id}
                data-testid={`quote-card-${quote.id}`}
                hoverable={canHire}
                className={[
                  'flex flex-col',
                  quote.status === 'accepted'
                    ? 'border-emerald-300 bg-emerald-50/20 ring-1 ring-emerald-200'
                    : '',
                  quote.status === 'declined' ? 'opacity-75' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <CardHeader className="space-y-3 border-b border-slate-100 pb-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={`/pros/${quote.pro_id}`}
                        className="font-display text-lg font-bold text-slate-900 transition-colors hover:text-brand-700 hover:underline"
                      >
                        {proDisplayName}
                      </Link>
                      {showIndividualName && (
                        <p className="mt-0.5 text-xs text-slate-500">{quote.pro_name}</p>
                      )}
                    </div>
                    <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {quote.verified === true && <Badge variant="verified">Verified COI</Badge>}
                    {isLowestPrice && (
                      <Badge
                        variant="success"
                        icon={<DollarSign className="h-3 w-3 text-emerald-700" />}
                      >
                        Lowest Price
                      </Badge>
                    )}
                    {isHighestRated && (
                      <Badge
                        variant="warning"
                        icon={<Award className="h-3 w-3 text-amber-700" />}
                      >
                        Highest Rated
                      </Badge>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                    <StarRating value={numericRating} size="sm" showValue />
                    <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                      <Briefcase className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      {completedJobsCount} {completedJobsCount === 1 ? 'job' : 'jobs'} completed
                    </span>
                  </div>
                </CardHeader>

                <CardContent className="flex flex-1 flex-col gap-4 pt-4">
                  <div className="flex items-baseline justify-between rounded-xl border border-slate-200/80 bg-slate-50/80 px-4 py-3">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Quoted Price
                    </span>
                    <span className="font-display text-2xl font-bold text-brand-900">
                      {formatBudget(quote.amount)}
                    </span>
                  </div>

                  <div className="flex-1 space-y-1.5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Scope &amp; Timeline
                    </p>
                    <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
                      {quote.description}
                    </p>
                  </div>

                  {submittedDate && (
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      <span>Submitted {submittedDate}</span>
                    </div>
                  )}
                </CardContent>

                <CardFooter className="flex flex-col gap-2">
                  {canHire ? (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        fullWidth
                        disabled={isAccepting || decliningQuoteId === quote.id}
                        onClick={() => {
                          if (isAccepting || isAcceptingRef.current) return;
                          setAcceptError(null);
                          setConfirmQuote(quote);
                        }}
                      >
                        Accept &amp; Hire Pro
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        fullWidth
                        disabled={isAccepting || decliningQuoteId !== null}
                        isLoading={decliningQuoteId === quote.id}
                        onClick={() => void handleDeclineQuote(quote)}
                      >
                        {decliningQuoteId === quote.id ? 'Declining...' : 'Decline Quote'}
                      </Button>
                    </>
                  ) : quote.status === 'accepted' ? (
                    <div className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                      <span>Hired for this job</span>
                    </div>
                  ) : (
                    <p className="w-full text-center text-xs font-medium text-slate-500">
                      {quote.status === 'declined'
                        ? 'Quote declined'
                        : 'Job is no longer open for hiring'}
                    </p>
                  )}
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        isOpen={confirmQuote !== null}
        onClose={handleCloseModal}
        title="Confirm & Hire Pro"
        description="Review the agreed quote and FairWork homeowner protection terms before confirming."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={isAccepting}
              onClick={handleCloseModal}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              isLoading={isAccepting}
              disabled={isAccepting}
              onClick={handleConfirmAccept}
            >
              {isAccepting ? 'Hiring Pro...' : 'Confirm & Hire Pro'}
            </Button>
          </>
        }
      >
        {confirmQuote && (
          <div className="space-y-4">
            {acceptError && (
              <Alert
                variant="error"
                title="Unable to Accept Quote"
                onDismiss={() => setAcceptError(null)}
              >
                {acceptError}
              </Alert>
            )}

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Selected Pro
                  </p>
                  <p className="mt-0.5 font-display text-base font-bold text-slate-900">
                    {getProDisplayName(confirmQuote)}
                  </p>
                  {confirmQuote.verified === true && (
                    <div className="mt-1.5">
                      <Badge variant="verified">Verified COI</Badge>
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Agreed Price
                  </p>
                  <p className="mt-0.5 font-display text-2xl font-bold text-brand-900">
                    {formatBudget(confirmQuote.amount)}
                  </p>
                </div>
              </div>
              <p className="mt-3 border-t border-slate-200/80 pt-3 text-xs leading-relaxed text-slate-600">
                {confirmQuote.description}
              </p>
            </div>

            <div className="space-y-2.5 rounded-xl border border-trust-200 bg-trust-50/50 p-4 text-xs text-slate-700">
              <p className="flex items-center gap-1.5 font-semibold text-trust-800">
                <ShieldCheck className="h-4 w-4 text-trust-600" aria-hidden="true" />
                FairWork Homeowner Protection
              </p>
              <ul className="space-y-1.5 leading-relaxed">
                <li>
                  • <strong>Pay only when work is completed and approved:</strong> Your payment is
                  settled after you confirm the finished job.
                </li>
                <li>
                  • <strong>Transparent pricing:</strong> FairWork applies a flat 6% platform fee
                  ($3 minimum) and passes <strong>100% of any tip directly to your Pro</strong>.
                </li>
                <li>
                  • <strong>Automatic quote update:</strong> Hiring this Pro moves your job to{' '}
                  <strong>In Progress</strong> and automatically declines all other active quotes.
                </li>
              </ul>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
};

export default QuoteComparison;
