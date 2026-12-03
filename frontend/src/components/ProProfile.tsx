import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Award,
  Briefcase,
  Calendar,
  CheckCircle2,
  FileCheck2,
  MessageSquare,
  PlusCircle,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { proService, reviewService } from '../services/api';
import type { PublicPro, Review } from '../types/api';
import {
  extractApiError,
  formatDisplayDate,
  getApiErrorStatus,
  toFiniteNumber,
} from '../utils/apiError';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  EmptyState,
  Skeleton,
  SkeletonCard,
  StarRating,
} from './ui';

const ProProfile = () => {
  const { id } = useParams<{ id: string }>();
  const { isAuthenticated, user } = useAuth();

  const [pro, setPro] = useState<PublicPro | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [averageRating, setAverageRating] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(Boolean(id));
  const [notFound, setNotFound] = useState<boolean>(!id);
  const [error, setError] = useState<string | null>(null);
  const [reviewsError, setReviewsError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState<number>(0);

  useEffect(() => {
    setPro(null);
    setReviews([]);
    setAverageRating(0);
    setError(null);
    setReviewsError(null);

    if (!id) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    let active = true;

    const loadProfileAndReviews = async () => {
      setLoading(true);
      setNotFound(false);
      setError(null);
      setReviewsError(null);

      const [proResult, reviewsResult] = await Promise.allSettled([
        proService.getPublicProById(id),
        reviewService.getProReviews(id),
      ]);

      if (!active) return;

      if (proResult.status === 'rejected') {
        const status = getApiErrorStatus(proResult.reason);
        if (status === 404 || status === 400) {
          setNotFound(true);
        } else {
          setError(
            extractApiError(
              proResult.reason,
              'Unable to load this Pro profile right now. Please try again.'
            )
          );
        }
        setLoading(false);
        return;
      }

      const loadedPro = proResult.value?.data ?? null;
      if (!loadedPro) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      setPro(loadedPro);

      if (reviewsResult.status === 'fulfilled' && reviewsResult.value) {
        const list = Array.isArray(reviewsResult.value.data) ? reviewsResult.value.data : [];
        setReviews(list);
        setAverageRating(toFiniteNumber(reviewsResult.value.average_rating, loadedPro.rating));
      } else if (reviewsResult.status === 'rejected') {
        setReviews([]);
        setAverageRating(toFiniteNumber(loadedPro.rating, 0));
        setReviewsError(
          extractApiError(
            reviewsResult.reason,
            'Unable to load verified reviews right now. Please try again.'
          )
        );
      }

      setLoading(false);
    };

    void loadProfileAndReviews();

    return () => {
      active = false;
    };
  }, [id, reloadTick]);

  const currentPro = pro && pro.user_id === id ? pro : null;
  const isPending = loading || (Boolean(id) && !notFound && !error && !currentPro);

  if (isPending) {
    return (
      <div className="fw-container py-8 sm:py-10" aria-busy="true" aria-label="Loading Pro profile">
        <div className="mb-6">
          <Skeleton className="h-4 w-36" />
        </div>
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card space-y-4">
            <div className="flex gap-2">
              <Skeleton className="h-6 w-28" rounded="full" />
              <Skeleton className="h-6 w-32" rounded="full" />
            </div>
            <Skeleton className="h-8 w-1/2" />
            <Skeleton className="h-4 w-2/3" />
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
              <UserX className="h-7 w-7" aria-hidden="true" />
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900">Pro Not Found</h1>
            <p className="mt-2 max-w-md text-sm text-slate-600">
              This Pro profile does not exist or is no longer active. Browse merit-ranked Denton
              County Pros in our public directory.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/pros"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-900 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to Pro Directory
              </Link>
              <Link
                to="/jobs"
                className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
              >
                Browse Open Jobs
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error || !currentPro) {
    return (
      <div className="fw-container py-10 sm:py-14 space-y-6">
        <Link
          to="/pros"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-brand-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Pro Directory
        </Link>

        <Alert variant="error" title="Unable to Load Pro Profile">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{error || 'We encountered an unexpected error loading this profile.'}</span>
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

  const displayName = currentPro.business_name?.trim() || currentPro.name?.trim() || 'FairWork Pro';
  const showPersonalName =
    Boolean(currentPro.business_name?.trim()) &&
    Boolean(currentPro.name?.trim()) &&
    currentPro.business_name?.trim() !== currentPro.name?.trim();
  const displayRating = toFiniteNumber(
    reviews.length > 0 ? averageRating : currentPro.rating,
    toFiniteNumber(currentPro.rating, 0)
  );
  const completedJobs = Math.max(0, Math.round(toFiniteNumber(currentPro.completed_jobs, 0)));
  const reviewCount = Math.max(
    reviews.length,
    Math.round(toFiniteNumber(currentPro.review_count, 0))
  );
  const memberSince = formatDisplayDate(currentPro.created_at);
  const postJobHref = isAuthenticated && user?.role !== 'pro' ? '/jobs/new' : '/register';

  return (
    <div className="fw-container py-8 sm:py-10 space-y-8" data-testid="pro-profile-page">
      {/* Top breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/pros"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-brand-800"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Pro Directory
        </Link>
        <Link
          to="/jobs"
          className="text-sm font-medium text-brand-700 transition-colors hover:text-brand-900"
        >
          Browse Open Jobs →
        </Link>
      </div>

      {/* Public Pro Profile Hero Card */}
      <Card>
        <CardHeader className="space-y-5 border-b border-slate-100 pb-6">
          <div className="flex flex-wrap items-center gap-2">
            {currentPro.verified ? (
              <Badge variant="verified">Verified COI</Badge>
            ) : (
              <Badge variant="neutral">Verification Pending</Badge>
            )}
            <Badge variant="default" icon={<Award className="h-3.5 w-3.5 text-brand-700" />}>
              Merit-Ranked DFW Pro
            </Badge>
          </div>

          <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-2.5">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
                  {displayName}
                </h1>
                {showPersonalName && (
                  <p className="mt-1 text-sm font-medium text-slate-600">
                    Owned / operated by {currentPro.name}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-600">
                <StarRating value={displayRating} size="md" showValue count={reviewCount} />
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                  <Briefcase className="h-4 w-4 text-trust-600" aria-hidden="true" />
                  <span>
                    {completedJobs} completed {completedJobs === 1 ? 'job' : 'jobs'}
                  </span>
                </span>
                {currentPro.license_number && (
                  <span className="inline-flex items-center gap-1.5">
                    <FileCheck2 className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    <span>License #{currentPro.license_number}</span>
                  </span>
                )}
                {memberSince && (
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    <span>Member since {memberSince}</span>
                  </span>
                )}
              </div>
            </div>

            {user?.role !== 'pro' && (
              <Link
                to={postJobHref}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-900 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                Post a Job Free
              </Link>
            )}
          </div>
        </CardHeader>

        <CardContent className="pt-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Verified Rating
              </p>
              <p className="mt-1 font-display text-2xl font-bold text-brand-900">
                {displayRating > 0 ? `${displayRating.toFixed(2)} / 5` : 'New Pro'}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                From {reviewCount} verified {reviewCount === 1 ? 'review' : 'reviews'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Completed Jobs
              </p>
              <p className="mt-1 font-display text-2xl font-bold text-brand-900">{completedJobs}</p>
              <p className="mt-0.5 text-xs text-slate-500">Verified paid completions on FairWork</p>
            </div>

            <div className="rounded-xl border border-trust-200/80 bg-trust-50/50 p-4">
              <p className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-trust-800">
                <ShieldCheck className="h-3.5 w-3.5 text-trust-600" aria-hidden="true" />
                Merit-Only Guarantee
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-700">
                Rankings are earned solely through verified COI credentials, ratings, and completed
                jobs — never paid ad placement.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Verified Homeowner Reviews Section */}
      <section aria-labelledby="verified-reviews-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2.5">
              <h2
                id="verified-reviews-heading"
                className="font-display text-xl font-bold text-slate-900"
              >
                Verified Homeowner Reviews
              </h2>
              <Badge variant="default">
                {reviews.length} {reviews.length === 1 ? 'Review' : 'Reviews'}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              Every review below comes from a Denton County homeowner whose job was completed and
              paid on FairWork.
            </p>
          </div>
        </div>

        {reviewsError ? (
          <Alert variant="error" title="Could Not Load Reviews">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <span>{reviewsError}</span>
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
        ) : reviews.length === 0 ? (
          <EmptyState
            icon={<MessageSquare className="h-6 w-6" />}
            title="No Verified Reviews Yet"
            description="Reviews appear here automatically after a homeowner approves completed work and settles payment for a FairWork job."
          />
        ) : (
          <div className="space-y-4" data-testid="pro-reviews-list">
            {reviews.map((review) => {
              const reviewDate = formatDisplayDate(review.created_at);
              return (
                <Card key={review.id} data-testid={`review-card-${review.id}`}>
                  <CardContent className="space-y-3 py-5">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <StarRating value={toFiniteNumber(review.rating, 0)} size="sm" showValue />
                          <Badge
                            variant="verified"
                            icon={<CheckCircle2 className="h-3 w-3 text-trust-600" />}
                          >
                            Verified Job
                          </Badge>
                          {review.service_name && (
                            <Badge variant="neutral">{review.service_name}</Badge>
                          )}
                        </div>
                        {review.job_title && (
                          <h3 className="font-display text-base font-bold text-slate-900">
                            {review.job_title}
                          </h3>
                        )}
                      </div>

                      <div className="text-xs text-slate-500 sm:text-right">
                        <p className="font-semibold text-slate-700">
                          {review.reviewer_name?.trim() || 'Homeowner'}
                        </p>
                        {reviewDate && <p>{reviewDate}</p>}
                      </div>
                    </div>

                    {review.comment ? (
                      <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
                        {review.comment}
                      </p>
                    ) : (
                      <p className="text-xs italic text-slate-500">
                        Verified star rating submitted without written comment.
                      </p>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export default ProProfile;
