import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Heart,
  Receipt,
  ShieldCheck,
} from 'lucide-react';
import { jobService, reviewService } from '../services/api';
import type {
  CompleteJobResponse,
  CreateReviewResponse,
  Job,
  QuoteWithPro,
  Review,
  SettlementBreakdown,
} from '../types/api';
import { extractApiError, formatDisplayDate, toFiniteNumber } from '../utils/apiError';
import {
  calculateSettlementPreview,
  formatCents,
  parseTipDollarsToCents,
} from '../utils/settlement';
import ReviewForm from './ReviewForm';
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
  Modal,
  StarRating,
} from './ui';

export interface JobCompletionPanelProps {
  job: Job;
  acceptedQuote?: QuoteWithPro | null;
  onJobCompleted?: (response: CompleteJobResponse) => Promise<void> | void;
  onReviewSubmitted?: (response: CreateReviewResponse) => Promise<void> | void;
}

type TipMode = 'preset' | 'custom';

const TIP_PRESETS_CENTS = [0, 1000, 2000, 3000] as const;

const resolveExistingSettlement = (job: Job): SettlementBreakdown | null => {
  const agreed = toFiniteNumber(job.agreed_amount_cents, Number.NaN);
  const fee = toFiniteNumber(job.platform_fee_cents, Number.NaN);
  const tip = toFiniteNumber(job.tip_cents, 0);
  const payout = toFiniteNumber(job.pro_payout_cents, Number.NaN);
  const total = toFiniteNumber(job.total_charged_cents, Number.NaN);

  if (
    Number.isFinite(agreed) &&
    agreed > 0 &&
    Number.isFinite(fee) &&
    Number.isFinite(payout) &&
    Number.isFinite(total)
  ) {
    return {
      agreed_amount_cents: agreed,
      platform_fee_cents: fee,
      tip_cents: Number.isFinite(tip) ? tip : 0,
      pro_payout_cents: payout,
      total_charged_cents: total,
      paid_at: job.paid_at ?? null,
    };
  }
  return null;
};

const JobCompletionPanel = ({
  job,
  acceptedQuote,
  onJobCompleted,
  onReviewSubmitted,
}: JobCompletionPanelProps) => {
  const [tipMode, setTipMode] = useState<TipMode>('preset');
  const [presetTipCents, setPresetTipCents] = useState<number>(0);
  const [customTipInput, setCustomTipInput] = useState<string>('');
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [isCompleting, setIsCompleting] = useState<boolean>(false);
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [completedSettlement, setCompletedSettlement] = useState<SettlementBreakdown | null>(null);
  const [justCompleted, setJustCompleted] = useState<boolean>(false);
  const [existingReview, setExistingReview] = useState<Review | null>(null);

  const isMountedRef = useRef(true);
  const isCompletingRef = useRef(false);
  const activeJobIdRef = useRef(job.id);
  const requestIdRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    activeJobIdRef.current = job.id;
    requestIdRef.current += 1;
    isCompletingRef.current = false;
    setTipMode('preset');
    setPresetTipCents(0);
    setCustomTipInput('');
    setConfirmOpen(false);
    setIsCompleting(false);
    setCompleteError(null);
    setCompletedSettlement(null);
    setJustCompleted(false);
    setExistingReview(null);
  }, [job.id]);

  // Hydrate existing verified review on reload for completed & paid jobs
  useEffect(() => {
    if (
      job.status !== 'completed' ||
      !job.paid_at ||
      typeof reviewService?.getReviewByJobId !== 'function'
    ) {
      return;
    }

    let active = true;
    const loadExisting = async () => {
      try {
        const res = await reviewService.getReviewByJobId(job.id);
        if (active && res?.data) {
          setExistingReview(res.data);
        }
      } catch {
        // Ignore transient lookup failures; ReviewForm handles 409 gracefully on submit
      }
    };
    void loadExisting();
    return () => {
      active = false;
    };
  }, [job.id, job.status, job.paid_at]);

  const tipResolution = useMemo(() => {
    if (tipMode === 'preset') {
      return { ok: true as const, tipCents: presetTipCents };
    }
    return parseTipDollarsToCents(customTipInput);
  }, [tipMode, presetTipCents, customTipInput]);

  const effectiveTipCents = tipResolution.ok ? tipResolution.tipCents : 0;
  const tipValidationError = tipResolution.ok ? null : tipResolution.message;

  const agreedAmountDollars = useMemo(() => {
    if (acceptedQuote?.amount !== undefined && acceptedQuote?.amount !== null) {
      return acceptedQuote.amount;
    }
    if (job.agreed_amount_cents && job.agreed_amount_cents > 0) {
      return job.agreed_amount_cents / 100;
    }
    return job.budget;
  }, [acceptedQuote?.amount, job.agreed_amount_cents, job.budget]);

  const settlementPreview = useMemo(
    () => calculateSettlementPreview(agreedAmountDollars, effectiveTipCents),
    [agreedAmountDollars, effectiveTipCents]
  );

  const proName =
    acceptedQuote?.business_name?.trim() ||
    acceptedQuote?.pro_name?.trim() ||
    'your Pro';
  const proId = acceptedQuote?.pro_id || job.assigned_pro_id || null;

  const effectiveSettlement = useMemo(() => {
    if (completedSettlement) return completedSettlement;
    return resolveExistingSettlement(job);
  }, [completedSettlement, job]);

  const handleCloseModal = useCallback(() => {
    if (isCompleting || isCompletingRef.current) return;
    setConfirmOpen(false);
    setCompleteError(null);
  }, [isCompleting]);

  const handleOpenConfirm = () => {
    if (tipValidationError) return;
    setCompleteError(null);
    setConfirmOpen(true);
  };

  const handleConfirmComplete = async () => {
    if (isCompleting || isCompletingRef.current || tipValidationError) return;

    const targetJobId = job.id;
    const requestId = ++requestIdRef.current;
    const isStale = () =>
      !isMountedRef.current ||
      activeJobIdRef.current !== targetJobId ||
      requestIdRef.current !== requestId;

    isCompletingRef.current = true;
    setIsCompleting(true);
    setCompleteError(null);

    try {
      const response = await jobService.completeJob(targetJobId, {
        tip_cents: effectiveTipCents,
      });

      if (isStale()) return;

      if (response?.settlement) {
        setCompletedSettlement(response.settlement);
      }
      setJustCompleted(true);
      setConfirmOpen(false);

      if (onJobCompleted) {
        try {
          await onJobCompleted(response);
        } catch {
          // Completion already committed on the server; do not surface a refresh failure as a completion error.
        }
      }
    } catch (err) {
      if (isStale()) return;
      setCompleteError(
        extractApiError(
          err,
          'We could not complete and settle this job right now. Please try again.'
        )
      );
    } finally {
      if (!isStale()) {
        isCompletingRef.current = false;
        setIsCompleting(false);
      }
    }
  };

  if (job.status === 'in_progress') {
    const isMinFeeApplied =
      settlementPreview !== null &&
      settlementPreview.platform_fee_cents === 300 &&
      Math.round(settlementPreview.agreed_amount_cents * 0.06) < 300;

    return (
      <div className="space-y-4 pt-2" data-testid="job-completion-panel">
        <Card className="border-brand-200/80 bg-white">
          <CardHeader className="border-b border-slate-100 pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-brand-700" aria-hidden="true" />
                <CardTitle>Approve Completed Work &amp; Settle Payment</CardTitle>
              </div>
              <Badge variant="info">Pay Only Upon Approval</Badge>
            </div>
            <CardDescription>
              Confirm once <strong className="text-slate-700">{proName}</strong> finishes the job.
              FairWork applies a transparent 6% pre-tax platform fee ($3.00 minimum) and sends 100%
              of your tip directly to the Pro.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5 pt-5">
            {completeError && !confirmOpen && (
              <Alert
                variant="error"
                title="Unable to Complete Job"
                onDismiss={() => setCompleteError(null)}
              >
                {completeError}
              </Alert>
            )}

            {/* Optional Tip Selection */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <Heart className="h-4 w-4 text-trust-600" aria-hidden="true" />
                  Optional Tip for {proName}
                </span>
                <span className="text-xs font-medium text-trust-700">
                  100% of tips go directly to your Pro
                </span>
              </div>

              <div
                role="group"
                aria-label="Tip amount options"
                className="flex flex-wrap items-center gap-2"
              >
                {TIP_PRESETS_CENTS.map((cents) => {
                  const isSelected = tipMode === 'preset' && presetTipCents === cents;
                  return (
                    <button
                      key={cents}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setTipMode('preset');
                        setPresetTipCents(cents);
                      }}
                      className={[
                        'rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors',
                        'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                        isSelected
                          ? 'border-brand-900 bg-brand-900 text-white shadow-sm'
                          : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50',
                      ].join(' ')}
                    >
                      {cents === 0 ? 'No Tip ($0)' : `$${cents / 100}`}
                    </button>
                  );
                })}
                <button
                  type="button"
                  aria-pressed={tipMode === 'custom'}
                  onClick={() => setTipMode('custom')}
                  className={[
                    'rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors',
                    'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                    tipMode === 'custom'
                      ? 'border-brand-900 bg-brand-900 text-white shadow-sm'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50',
                  ].join(' ')}
                >
                  Custom Tip
                </button>
              </div>

              {tipMode === 'custom' && (
                <div className="max-w-xs">
                  <Input
                    id={`custom-tip-${job.id}`}
                    label="Custom Tip Amount (USD)"
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 15 or 12.50"
                    value={customTipInput}
                    onChange={(event) => setCustomTipInput(event.target.value)}
                    error={tipValidationError ?? undefined}
                    hint="Enter $0 or more. Zero FairWork fees are taken from tips."
                  />
                </div>
              )}
            </div>

            {/* Transparent Settlement Breakdown */}
            {settlementPreview && (
              <div
                className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-2.5 text-sm"
                data-testid="settlement-preview"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Transparent Settlement Breakdown
                </p>

                <div className="flex items-center justify-between text-slate-700">
                  <span>Agreed Quote Amount</span>
                  <span className="font-semibold text-slate-900">
                    {formatCents(settlementPreview.agreed_amount_cents)}
                  </span>
                </div>

                <div className="flex items-center justify-between text-slate-700">
                  <span>
                    Optional Tip <span className="text-xs text-trust-700">(100% to Pro)</span>
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatCents(settlementPreview.tip_cents)}
                  </span>
                </div>

                <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 text-base font-bold text-brand-900">
                  <span>Total Charged to Homeowner</span>
                  <span data-testid="preview-total-charged">
                    {formatCents(settlementPreview.total_charged_cents)}
                  </span>
                </div>

                <div className="mt-2 rounded-lg border border-trust-200/80 bg-white px-3 py-2.5 text-xs text-slate-600 space-y-1">
                  <div className="flex items-center justify-between">
                    <span>
                      FairWork Platform Fee (6% pre-tax, $3.00 min
                      {isMinFeeApplied ? ' — $3.00 minimum applied' : ''})
                    </span>
                    <span className="font-semibold text-slate-800" data-testid="preview-platform-fee">
                      {formatCents(settlementPreview.platform_fee_cents)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-trust-800">
                      Net Payout to {proName} (includes 100% of tip)
                    </span>
                    <span className="font-bold text-trust-800" data-testid="preview-pro-payout">
                      {formatCents(settlementPreview.pro_payout_cents)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <ShieldCheck className="h-4 w-4 shrink-0 text-trust-600" aria-hidden="true" />
                <span>Completing this job records payment and unlocks your verified review.</span>
              </p>
              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={Boolean(tipValidationError) || isCompleting}
                onClick={handleOpenConfirm}
              >
                Approve Work &amp; Pay
              </Button>
            </div>
          </CardContent>
        </Card>

        <Modal
          isOpen={confirmOpen}
          onClose={handleCloseModal}
          title="Confirm Job Completion & Payment"
          description={`Confirm that ${proName} has completed the agreed work to your satisfaction.`}
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={isCompleting}
                onClick={handleCloseModal}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="secondary"
                isLoading={isCompleting}
                disabled={isCompleting}
                onClick={handleConfirmComplete}
              >
                {isCompleting ? 'Completing & Settling...' : 'Confirm & Mark Completed'}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {completeError && (
              <Alert
                variant="error"
                title="Unable to Complete Job"
                onDismiss={() => setCompleteError(null)}
              >
                {completeError}
              </Alert>
            )}

            {settlementPreview && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Agreed Quote</span>
                  <span className="font-semibold text-slate-900">
                    {formatCents(settlementPreview.agreed_amount_cents)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Tip (100% to Pro)</span>
                  <span className="font-semibold text-slate-900">
                    {formatCents(settlementPreview.tip_cents)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">FairWork Platform Fee (6%, $3 min)</span>
                  <span className="font-medium text-slate-700">
                    {formatCents(settlementPreview.platform_fee_cents)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-200 pt-2 font-bold text-brand-900">
                  <span>Total Charged</span>
                  <span>{formatCents(settlementPreview.total_charged_cents)}</span>
                </div>
                <div className="flex items-center justify-between text-xs text-trust-800">
                  <span>Pro Net Payout</span>
                  <span className="font-bold">
                    {formatCents(settlementPreview.pro_payout_cents)}
                  </span>
                </div>
              </div>
            )}

            <p className="text-xs leading-relaxed text-slate-600">
              Once confirmed, this job moves to <strong>Completed</strong>, payment is settled,{' '}
              <strong>{proName}</strong> receives credit for a completed job, and you can publish a
              verified review.
            </p>
          </div>
        </Modal>
      </div>
    );
  }

  if (job.status === 'completed') {
    const paidAt = effectiveSettlement?.paid_at || job.paid_at;
    const isPaid = Boolean(paidAt && String(paidAt).trim() !== '');
    const formattedPaidDate = formatDisplayDate(paidAt);

    return (
      <div className="space-y-5 pt-2" data-testid="job-completed-settlement-section">
        {justCompleted && (
          <Alert
            variant="success"
            title="Job Completed & Payment Settled"
            onDismiss={() => setJustCompleted(false)}
          >
            Payment has been recorded for <strong>{proName}</strong>. You can now submit a verified
            review below.
          </Alert>
        )}

        {effectiveSettlement && (
          <Card className="border-emerald-200/80 bg-white" data-testid="settlement-receipt">
            <CardHeader className="border-b border-slate-100 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Receipt className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                  <CardTitle>Payment &amp; Settlement Receipt</CardTitle>
                </div>
                <Badge
                  variant="success"
                  icon={<CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />}
                >
                  {formattedPaidDate ? `Paid ${formattedPaidDate}` : 'Paid & Settled'}
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="pt-4">
              <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-5">
                <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5">
                  <dt className="text-xs font-medium text-slate-500">Agreed Amount</dt>
                  <dd className="mt-0.5 font-display text-base font-bold text-slate-900">
                    {formatCents(effectiveSettlement.agreed_amount_cents)}
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5">
                  <dt className="text-xs font-medium text-slate-500">Platform Fee (6%, $3 min)</dt>
                  <dd className="mt-0.5 font-display text-base font-bold text-slate-900">
                    {formatCents(effectiveSettlement.platform_fee_cents)}
                  </dd>
                </div>
                <div className="rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5">
                  <dt className="text-xs font-medium text-slate-500">Tip (100% to Pro)</dt>
                  <dd className="mt-0.5 font-display text-base font-bold text-slate-900">
                    {formatCents(effectiveSettlement.tip_cents)}
                  </dd>
                </div>
                <div className="rounded-xl border border-brand-200/80 bg-brand-50/50 px-3.5 py-2.5">
                  <dt className="text-xs font-medium text-brand-800">Total Charged</dt>
                  <dd className="mt-0.5 font-display text-base font-bold text-brand-900">
                    {formatCents(effectiveSettlement.total_charged_cents)}
                  </dd>
                </div>
                <div className="rounded-xl border border-trust-200/80 bg-trust-50/50 px-3.5 py-2.5">
                  <dt className="text-xs font-medium text-trust-800">Pro Net Payout</dt>
                  <dd className="mt-0.5 font-display text-base font-bold text-trust-800">
                    {formatCents(effectiveSettlement.pro_payout_cents)}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        )}

        {isPaid ? (
          existingReview ? (
            <Card
              className="border-emerald-200 bg-emerald-50/40"
              data-testid="existing-verified-review-card"
            >
              <CardHeader className="border-b border-emerald-100/80 pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                    <CardTitle>Your Verified Review</CardTitle>
                  </div>
                  <Badge variant="verified">Verified Homeowner Review</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StarRating value={toFiniteNumber(existingReview.rating, 0)} size="md" showValue />
                  {formatDisplayDate(existingReview.created_at) && (
                    <span className="text-xs text-slate-500">
                      Submitted {formatDisplayDate(existingReview.created_at)}
                    </span>
                  )}
                </div>
                {existingReview.comment && (
                  <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
                    “{existingReview.comment}”
                  </p>
                )}
              </CardContent>
            </Card>
          ) : (
            <ReviewForm
              jobId={job.id}
              proName={proName}
              proId={proId}
              onReviewSubmitted={onReviewSubmitted}
            />
          )
        ) : (
          <Alert variant="info" title="Verified Review Pending Payment">
            Reviews on FairWork unlock automatically once a completed job is marked paid.
          </Alert>
        )}
      </div>
    );
  }

  return null;
};

export default JobCompletionPanel;
