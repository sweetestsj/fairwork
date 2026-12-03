import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  Briefcase,
  FileCheck2,
  Filter,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { proService, serviceService } from '../services/api';
import type { ProsQueryParams, PublicPro, Service } from '../types/api';
import { extractApiError, toFiniteNumber } from '../utils/apiError';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  EmptyState,
  Input,
  Select,
  SkeletonCard,
  StarRating,
} from './ui';

const FALLBACK_CATEGORIES = [
  'Exterior Cleaning',
  'Hauling & Cleanup',
  'Interior Repair',
  'Handyman & Hardware',
  'Lawn & Yard',
];

const ProsDirectory = () => {
  const [pros, setPros] = useState<PublicPro[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState<number>(0);

  // Filters
  const [searchInput, setSearchInput] = useState<string>('');
  const [appliedSearch, setAppliedSearch] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [selectedService, setSelectedService] = useState<string>('');
  const [verifiedOnly, setVerifiedOnly] = useState<boolean>(false);

  // Load services catalog once for category / service filter options
  useEffect(() => {
    let active = true;
    const loadServices = async () => {
      try {
        const res = await serviceService.getServices();
        if (active && Array.isArray(res?.data)) {
          setServices(res.data);
        }
      } catch {
        // Fallback categories will be shown cleanly if services fail
      }
    };
    void loadServices();
    return () => {
      active = false;
    };
  }, []);

  // Fetch merit-ranked pros whenever active filters change
  useEffect(() => {
    let active = true;

    const loadPros = async () => {
      setLoading(true);
      setError(null);

      const params: ProsQueryParams = {};
      if (appliedSearch.trim()) params.q = appliedSearch.trim();
      if (selectedCategory) params.category = selectedCategory;
      if (selectedService) params.service = selectedService;
      if (verifiedOnly) params.verified = 'true';

      try {
        const res = await proService.listPublicPros(params);
        if (!active) return;
        setPros(Array.isArray(res?.data) ? res.data : []);
      } catch (err) {
        if (!active) return;
        setPros([]);
        setError(
          extractApiError(err, 'Unable to load the FairWork Pro directory right now. Please try again.')
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void loadPros();
    return () => {
      active = false;
    };
  }, [appliedSearch, selectedCategory, selectedService, verifiedOnly, reloadTick]);

  const categoryOptions = useMemo(() => {
    const unique = new Set<string>(FALLBACK_CATEGORIES);
    services.forEach((svc) => {
      if (svc.category?.trim()) unique.add(svc.category.trim());
    });
    return [
      { value: '', label: 'All Categories' },
      ...Array.from(unique)
        .sort((a, b) => a.localeCompare(b))
        .map((cat) => ({ value: cat, label: cat })),
    ];
  }, [services]);

  const serviceOptions = useMemo(() => {
    const filteredServices = selectedCategory
      ? services.filter((svc) => svc.category === selectedCategory)
      : services;
    return [
      { value: '', label: 'All Services' },
      ...filteredServices.map((svc) => ({ value: svc.name, label: svc.name })),
    ];
  }, [services, selectedCategory]);

  const hasActiveFilters = Boolean(
    appliedSearch.trim() || selectedCategory || selectedService || verifiedOnly
  );

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  const handleClearFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setSelectedCategory('');
    setSelectedService('');
    setVerifiedOnly(false);
  };

  return (
    <div className="fw-container py-8 sm:py-10 space-y-8" data-testid="pros-directory-page">
      {/* Header + Merit-Only Ranking Banner */}
      <div className="space-y-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2">
            <Badge variant="verified">Denton County &amp; DFW Verified Directory</Badge>
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
              Merit-Ranked Local Pros
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
              Browse local Denton County service professionals ranked strictly on verified
              credentials, homeowner ratings, and completed jobs.
            </p>
          </div>

          <Link
            to="/register?role=pro"
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-900 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
          >
            <ShieldCheck className="h-4 w-4 text-trust-400" aria-hidden="true" />
            Join as a Verified Pro ($0 Lead Fees)
          </Link>
        </div>

        {/* Transparent Merit-Only Ranking Callout */}
        <div
          className="rounded-2xl border border-trust-200 bg-gradient-to-r from-trust-50/80 via-white to-brand-50/40 p-5"
          data-testid="merit-ranking-banner"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-trust-600 text-white shadow-sm">
                <Award className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-base font-bold text-slate-900">
                  Merit-Only Ranking — Zero Paid Placement
                </h2>
                <p className="text-xs leading-relaxed text-slate-600 sm:text-sm">
                  Pros cannot pay to boost their rank on FairWork. Every listing is ordered strictly
                  by: <strong>1. Verified COI Status</strong> →{' '}
                  <strong>2. Verified Rating</strong> → <strong>3. Completed Jobs</strong>.
                </p>
              </div>
            </div>
            <Badge variant="verified" className="self-start sm:self-center">
              $0 Ad Spend Ranking
            </Badge>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <Card>
        <CardContent className="space-y-4 py-5">
          <form
            onSubmit={handleSearchSubmit}
            className="grid gap-4 md:grid-cols-12 md:items-end"
            aria-label="Filter merit-ranked Pros"
          >
            <div className="md:col-span-4">
              <Input
                id="pros-search-input"
                label="Search Pros"
                type="search"
                placeholder="Business name, Pro name, or license..."
                value={searchInput}
                onChange={(event) => {
                  const next = event.target.value;
                  setSearchInput(next);
                  if (next.trim() === '' && appliedSearch !== '') {
                    setAppliedSearch('');
                  }
                }}
              />
            </div>

            <div className="md:col-span-3">
              <Select
                id="pros-category-filter"
                label="Category"
                options={categoryOptions}
                value={selectedCategory}
                onChange={(event) => {
                  setSelectedCategory(event.target.value);
                  setSelectedService('');
                }}
              />
            </div>

            <div className="md:col-span-3">
              <Select
                id="pros-service-filter"
                label="Service"
                options={serviceOptions}
                value={selectedService}
                onChange={(event) => setSelectedService(event.target.value)}
              />
            </div>

            <div className="flex items-center gap-2 md:col-span-2">
              <Button
                type="submit"
                variant="primary"
                fullWidth
                leftIcon={<Search className="h-4 w-4" />}
              >
                Search
              </Button>
            </div>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            <label
              htmlFor="pros-verified-only"
              className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700"
            >
              <input
                id="pros-verified-only"
                type="checkbox"
                checked={verifiedOnly}
                onChange={(event) => setVerifiedOnly(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-trust-600 focus:ring-brand-600"
              />
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-trust-600" aria-hidden="true" />
                Verified COI Pros Only
              </span>
            </label>

            <div className="flex items-center gap-3">
              {!loading && !error && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  Showing <strong className="text-slate-800">{pros.length}</strong>{' '}
                  {pros.length === 1 ? 'Pro' : 'Pros'}
                </span>
              )}

              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearFilters}
                  leftIcon={<X className="h-3.5 w-3.5" />}
                >
                  Clear Filters
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Results Area */}
      {loading ? (
        <div
          className="grid gap-5 md:grid-cols-2 lg:grid-cols-3"
          aria-busy="true"
          aria-label="Loading merit-ranked Pros"
        >
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : error ? (
        <Alert variant="error" title="Unable to Load Pros">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{error}</span>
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
      ) : pros.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No Matching Pros Found"
          description={
            hasActiveFilters
              ? 'No Pros match your current search or filters. Try broadening your criteria.'
              : 'Verified Denton County Pros are onboarding now. Check back soon or post an open job to invite quotes.'
          }
          action={
            hasActiveFilters ? (
              <Button type="button" variant="outline" onClick={handleClearFilters}>
                Clear Filters
              </Button>
            ) : (
              <Link
                to="/jobs"
                className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-900 px-4 text-sm font-semibold text-white hover:bg-brand-800"
              >
                Browse Open Jobs
              </Link>
            )
          }
        />
      ) : (
        <div
          className="grid gap-5 md:grid-cols-2 lg:grid-cols-3"
          data-testid="pros-directory-grid"
        >
          {pros.map((pro, index) => {
            const displayName = pro.business_name?.trim() || pro.name?.trim() || 'FairWork Pro';
            const showIndividualName =
              Boolean(pro.business_name?.trim()) &&
              Boolean(pro.name?.trim()) &&
              pro.business_name?.trim() !== pro.name?.trim();
            const ratingValue = toFiniteNumber(pro.rating, 0);
            const completedJobs = Math.max(0, Math.round(toFiniteNumber(pro.completed_jobs, 0)));
            const reviewCount = Math.max(0, Math.round(toFiniteNumber(pro.review_count, 0)));

            return (
              <Card
                key={pro.user_id}
                hoverable
                data-testid={`pro-card-${pro.user_id}`}
                className="flex flex-col"
              >
                <CardHeader className="space-y-3 border-b border-slate-100 pb-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={`/pros/${pro.user_id}`}
                        className="font-display text-lg font-bold text-slate-900 transition-colors hover:text-brand-700 hover:underline"
                      >
                        {displayName}
                      </Link>
                      {showIndividualName && (
                        <p className="mt-0.5 text-xs text-slate-500">{pro.name}</p>
                      )}
                    </div>
                    <Badge variant="default" className="shrink-0">
                      #{index + 1} Merit
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {pro.verified ? (
                      <Badge variant="verified">Verified COI</Badge>
                    ) : (
                      <Badge variant="neutral">Unverified</Badge>
                    )}
                    {pro.license_number && (
                      <Badge
                        variant="neutral"
                        icon={<FileCheck2 className="h-3 w-3 text-slate-500" />}
                      >
                        Lic #{pro.license_number}
                      </Badge>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="flex flex-1 flex-col justify-between gap-4 pt-4">
                  <div className="space-y-3">
                    <StarRating value={ratingValue} size="sm" showValue count={reviewCount} />

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                        <Briefcase className="h-3.5 w-3.5 text-trust-600" aria-hidden="true" />
                        {completedJobs} completed {completedJobs === 1 ? 'job' : 'jobs'}
                      </span>
                      <span>
                        {reviewCount} verified {reviewCount === 1 ? 'review' : 'reviews'}
                      </span>
                    </div>
                  </div>
                </CardContent>

                <CardFooter>
                  <Link
                    to={`/pros/${pro.user_id}`}
                    className="inline-flex h-10 w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors hover:border-brand-700 hover:bg-brand-50 hover:text-brand-900"
                  >
                    View Profile &amp; Reviews
                  </Link>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ProsDirectory;
