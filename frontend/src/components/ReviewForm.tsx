import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, CheckCircle2, ShieldCheck, Star } from 'lucide-react';
import { reviewService } from '../services/api';
import type { CreateReviewResponse } from '../types/api';
import { extractApiError, getApiErrorStatus } from '../utils/apiError';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  StarRating,
  Textarea,
} from './ui';

export interface ReviewFormProps {
  jobId: string;
  proName: string;
  proId?: string | null;
  onReviewSubmitted?: (response: CreateReviewResponse) => Promise<void> | void;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Poor — Did not meet expectations',
  2: 'Fair — Below expectations',
  3: 'Good — Solid, completed as agreed',
  4: 'Great — Reliable and high quality',
  5: 'Outstanding — Would hire again',
};

const ReviewForm = ({ jobId, proName, proId, onReviewSubmitted }: ReviewFormProps) => {
  const [rating, setRating] = useState<number>(0);
  const [comment, setComment] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<CreateReviewResponse | null>(null);

  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const activeJobIdRef = useRef(jobId);
  const requestIdRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    activeJobIdRef.current = jobId;
    requestIdRef.current += 1;
    isSubmittingRef.current = false;
    setRating(0);
    setComment('');
    setValidationError(null);
    setSubmitError(null);
    setIsSubmitting(false);
    setAlreadyReviewed(false);
    setSubmittedResult(null);
  }, [jobId]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting || isSubmittingRef.current) return;

    setValidationError(null);
    setSubmitError(null);

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      setValidationError('Please select a rating between 1 and 5 stars.');
      return;
    }

    const targetJobId = jobId;
    const requestId = ++requestIdRef.current;
    const isStale = () =>
      !isMountedRef.current ||
      activeJobIdRef.current !== targetJobId ||
      requestIdRef.current !== requestId;

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    try {
      const trimmedComment = comment.trim();
      const response = await reviewService.createReview(targetJobId, {
        rating,
        ...(trimmedComment ? { comment: trimmedComment } : {}),
      });

      if (isStale()) return;

      setSubmittedResult(response);
      if (onReviewSubmitted) {
        try {
          await onReviewSubmitted(response);
        } catch {
          // Review creation succeeded on the server; do not surface a refresh failure as a submit error.
        }
      }
    } catch (err) {
      if (isStale()) return;
      if (getApiErrorStatus(err) === 409) {
        setAlreadyReviewed(true);
        return;
      }
      setSubmitError(
        extractApiError(err, 'Unable to submit your review right now. Please try again.')
      );
    } finally {
      if (!isStale()) {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  };

  if (submittedResult) {
    const resolvedProId = submittedResult.pro_metrics?.pro_id || proId;
    return (
      <Card
        className="border-emerald-200 bg-emerald-50/40"
        data-testid="review-submitted-card"
      >
        <CardHeader className="border-b border-emerald-100/80 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
              <CardTitle>Verified Review Published</CardTitle>
            </div>
            <Badge variant="verified">Verified Homeowner Review</Badge>
          </div>
          <CardDescription>
            Thank you for helping Denton County homeowners hire on merit.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div className="rounded-xl border border-emerald-200/70 bg-white p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StarRating value={submittedResult.data.rating} size="md" showValue />
              <span className="text-xs font-medium text-slate-500">For {proName}</span>
            </div>
            {submittedResult.data.comment && (
              <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
                “{submittedResult.data.comment}”
              </p>
            )}
          </div>

          {submittedResult.pro_metrics && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <Award className="h-4 w-4 text-trust-600" aria-hidden="true" />
                <span>
                  Updated merit rating for <strong className="text-slate-900">{proName}</strong>:{' '}
                  <strong className="text-slate-900">
                    {Number(submittedResult.pro_metrics.rating).toFixed(2)} / 5
                  </strong>{' '}
                  ({submittedResult.pro_metrics.review_count}{' '}
                  {submittedResult.pro_metrics.review_count === 1 ? 'review' : 'reviews'},{' '}
                  {submittedResult.pro_metrics.completed_jobs} completed{' '}
                  {submittedResult.pro_metrics.completed_jobs === 1 ? 'job' : 'jobs'})
                </span>
              </div>
              {resolvedProId && (
                <Link
                  to={`/pros/${resolvedProId}`}
                  className="font-semibold text-brand-700 hover:text-brand-900 hover:underline"
                >
                  View Pro Profile →
                </Link>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  if (alreadyReviewed) {
    return (
      <Card className="border-slate-200 bg-slate-50/70" data-testid="review-already-submitted">
        <CardContent className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-trust-600" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Verified Review Already Submitted
              </p>
              <p className="text-xs text-slate-600">
                Each completed and paid FairWork job allows one verified review so Pro rankings stay
                fair and trustworthy.
              </p>
            </div>
          </div>
          {proId && (
            <Link
              to={`/pros/${proId}`}
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            >
              View {proName}&apos;s Reviews
            </Link>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-slate-200/90" data-testid="verified-review-form-card">
      <CardHeader className="border-b border-slate-100 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Star className="h-5 w-5 text-warm-500" aria-hidden="true" />
            <CardTitle>Leave a Verified Review</CardTitle>
          </div>
          <Badge variant="verified">Completed &amp; Paid Job</Badge>
        </div>
        <CardDescription>
          Rate <strong className="text-slate-700">{proName}</strong>. Only homeowners who completed
          and paid for a job can submit a verified review — directly powering FairWork&apos;s
          merit-only ranking.
        </CardDescription>
      </CardHeader>

      <CardContent className="pt-5">
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          {submitError && (
            <Alert
              variant="error"
              title="Could Not Submit Review"
              onDismiss={() => setSubmitError(null)}
            >
              {submitError}
            </Alert>
          )}

          <div className="space-y-2">
            <span className="block text-sm font-medium text-slate-800">
              Overall Rating <span className="text-red-600">*</span>
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <StarRating
                value={rating}
                size="lg"
                interactive
                onChange={(nextRating) => {
                  setRating(nextRating);
                  if (validationError) setValidationError(null);
                }}
              />
              <span className="text-sm font-medium text-slate-600">
                {rating > 0 ? RATING_LABELS[rating] : 'Click a star to rate (1–5)'}
              </span>
            </div>
            {validationError && (
              <p role="alert" className="text-xs font-medium text-red-600">
                {validationError}
              </p>
            )}
          </div>

          <Textarea
            id={`review-comment-${jobId}`}
            label="Share Your Experience (Optional)"
            placeholder={`How was ${proName}'s quality, punctuality, and communication?`}
            rows={4}
            maxLength={1000}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            hint="Your verified review will appear publicly on this Pro's FairWork profile."
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 text-trust-600" aria-hidden="true" />
              <span>1 verified review per completed job</span>
            </p>
            <Button
              type="submit"
              variant="secondary"
              isLoading={isSubmitting}
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Publishing Review...' : 'Submit Verified Review'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};

export default ReviewForm;
