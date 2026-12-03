import axios from 'axios';
import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Briefcase,
  Calendar,
  MapPin,
  MessageSquare,
  Pencil,
  PlusCircle,
  RotateCcw,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { jobService } from '../services/api';
import type { ApiErrorResponse, Job, JobStatus, JobsQueryParams } from '../types/api';
import { toFiniteNumber } from '../utils/apiError';
import { formatBudget, formatLocation, parseLocationFields } from '../utils/formatLocation';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Input,
  JobStatusBadge,
  Modal,
  Select,
  SkeletonCard,
  Textarea,
} from './ui';

type StatusFilter = 'all' | JobStatus;
type SortOption = 'date' | 'date_asc' | 'budget' | 'category' | 'title';

interface JobFilters {
  status: StatusFilter;
  category: string;
  minPrice: string;
  maxPrice: string;
  title: string;
}

interface EditJobFormState {
  title: string;
  budget: string;
  city: string;
  zip: string;
  description: string;
}

const INITIAL_FILTERS: JobFilters = {
  status: 'all',
  category: '',
  minPrice: '',
  maxPrice: '',
  title: '',
};

const ZIP_PATTERN = /^\d{5}$/;

const toNumericBudget = (budget: Job['budget']): number => {
  if (budget === null || budget === undefined || budget === '') {
    return 0;
  }
  const parsed = Number(budget);
  return Number.isFinite(parsed) ? parsed : 0;
};

const extractApiError = (err: unknown, fallback: string): string => {
  if (axios.isAxiosError<ApiErrorResponse>(err)) {
    return err.response?.data?.message || err.response?.data?.error || err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
};

const JobsList = () => {
  const { user, isAuthenticated } = useAuth();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [filters, setFilters] = useState<JobFilters>(INITIAL_FILTERS);
  const [sortOption, setSortOption] = useState<SortOption>('date');

  // Edit modal state (Homeowner-only on own open jobs)
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [editForm, setEditForm] = useState<EditJobFormState>({
    title: '',
    budget: '',
    city: '',
    zip: '',
    description: '',
  });
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState<boolean>(false);

  // Cancel confirmation modal state (Homeowner-only on own open jobs)
  const [cancellingJob, setCancellingJob] = useState<Job | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);

  const isProUser = isAuthenticated && user?.role === 'pro';

  useEffect(() => {
    let active = true;

    const fetchJobs = async () => {
      setLoading(true);
      setError(null);
      try {
        const params: JobsQueryParams = {
          status: filters.status,
          sortBy: sortOption,
        };

        if (filters.category.trim()) {
          params.category = filters.category.trim();
        }
        if (filters.minPrice.trim() !== '') {
          const parsedMin = Number(filters.minPrice);
          if (Number.isFinite(parsedMin)) {
            params.minPrice = parsedMin;
          }
        }
        if (filters.maxPrice.trim() !== '') {
          const parsedMax = Number(filters.maxPrice);
          if (Number.isFinite(parsedMax)) {
            params.maxPrice = parsedMax;
          }
        }

        const response = await jobService.getJobs(params);
        if (!active) return;

        const data = Array.isArray(response) ? response : response?.data || [];
        setJobs(data);
      } catch (err) {
        if (!active) return;
        setError(extractApiError(err, 'Failed to load Denton County jobs. Please try again.'));
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    fetchJobs();

    return () => {
      active = false;
    };
  }, [filters.status, filters.category, filters.minPrice, filters.maxPrice, sortOption]);

  // Resilient client-side filtering & sorting (also supports mixed mock lists cleanly)
  const filteredJobs = useMemo(() => {
    let result = jobs;

    if (filters.status && filters.status !== 'all') {
      result = result.filter((job) => job.status === filters.status);
    }

    if (filters.category.trim()) {
      const catQuery = filters.category.trim().toLowerCase();
      result = result.filter((job) => {
        const category = (job.category || '').toLowerCase();
        const serviceName = (job.service_name || '').toLowerCase();
        return category.includes(catQuery) || serviceName.includes(catQuery);
      });
    }

    if (filters.title.trim()) {
      const titleQuery = filters.title.trim().toLowerCase();
      result = result.filter((job) => (job.title || '').toLowerCase().includes(titleQuery));
    }

    if (filters.minPrice.trim() !== '') {
      const min = Number(filters.minPrice);
      if (Number.isFinite(min)) {
        result = result.filter((job) => toNumericBudget(job.budget) >= min);
      }
    }

    if (filters.maxPrice.trim() !== '') {
      const max = Number(filters.maxPrice);
      if (Number.isFinite(max)) {
        result = result.filter((job) => toNumericBudget(job.budget) <= max);
      }
    }

    const sorted = [...result];
    switch (sortOption) {
      case 'date_asc':
        sorted.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        break;
      case 'budget':
        sorted.sort((a, b) => toNumericBudget(b.budget) - toNumericBudget(a.budget));
        break;
      case 'category':
        sorted.sort((a, b) => (a.category || '').localeCompare(b.category || ''));
        break;
      case 'title':
        sorted.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
        break;
      case 'date':
      default:
        sorted.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        break;
    }

    return sorted;
  }, [jobs, filters, sortOption]);

  const handleFilterChange = (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFilters((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleClearFilters = () => {
    setFilters(INITIAL_FILTERS);
    setSortOption('date');
  };

  const canManageJob = (job: Job): boolean =>
    isAuthenticated &&
    user?.role !== 'pro' &&
    Boolean(user?.id) &&
    job.homeowner_id === user?.id &&
    job.status === 'open';

  const openEditModal = (job: Job) => {
    const loc = parseLocationFields(job.location);
    setEditingJob(job);
    setEditError(null);
    setEditForm({
      title: job.title,
      budget: job.budget !== null && job.budget !== undefined ? String(job.budget) : '',
      city: loc.city,
      zip: loc.zip,
      description: job.description,
    });
  };

  const handleEditSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingJob) return;

    const trimmedTitle = editForm.title.trim();
    const trimmedCity = editForm.city.trim();
    const trimmedZip = editForm.zip.trim();
    const trimmedDesc = editForm.description.trim();
    const budgetNum = Number(editForm.budget);

    if (!trimmedTitle) {
      setEditError('Job title is required.');
      return;
    }
    if (!trimmedCity) {
      setEditError('Denton County city is required.');
      return;
    }
    if (!ZIP_PATTERN.test(trimmedZip)) {
      setEditError('Please enter a valid 5-digit ZIP code.');
      return;
    }
    if (!editForm.budget.trim() || !Number.isFinite(budgetNum) || budgetNum <= 0) {
      setEditError('Budget must be a valid amount greater than $0.');
      return;
    }
    if (!trimmedDesc) {
      setEditError('Job description is required.');
      return;
    }

    setIsSavingEdit(true);
    setEditError(null);
    try {
      const response = await jobService.updateJob(editingJob.id, {
        title: trimmedTitle,
        description: trimmedDesc,
        budget: budgetNum,
        location: {
          city: trimmedCity,
          zip: trimmedZip,
        },
      });

      const updated = response?.data || {
        title: trimmedTitle,
        description: trimmedDesc,
        budget: budgetNum,
        location: { city: trimmedCity, zip: trimmedZip },
      };

      setJobs((prev) =>
        prev.map((item) => (item.id === editingJob.id ? { ...item, ...updated } : item))
      );
      setEditingJob(null);
      setFeedback('Job updated successfully.');
    } catch (err) {
      setEditError(extractApiError(err, 'Could not update job. Please try again.'));
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancellingJob) return;
    setIsCancelling(true);
    setCancelError(null);
    try {
      const response = await jobService.cancelJob(cancellingJob.id);
      const cancelledData = response?.data;
      setJobs((prev) =>
        prev.map((item) =>
          item.id === cancellingJob.id
            ? { ...item, ...(cancelledData || {}), status: 'cancelled' }
            : item
        )
      );
      setCancellingJob(null);
      setFeedback('Job has been cancelled.');
    } catch (err) {
      setCancelError(extractApiError(err, 'Could not cancel job. Please try again.'));
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <div className="fw-container py-8 sm:py-12">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-trust-700">
            <MapPin className="h-4 w-4" aria-hidden="true" />
            <span>Denton County &amp; DFW Marketplace</span>
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-slate-900">
            {isProUser ? 'Find Open Denton County Jobs' : 'Available Jobs'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {isProUser
              ? 'Review local homeowner requests and submit free quotes ($0 lead fees) once verified.'
              : 'Browse local home service requests or post your own project for free.'}
          </p>
        </div>

        {isProUser ? (
          <Link
            to="/dashboard"
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-800 shadow-sm transition-colors hover:bg-slate-50"
          >
            <Briefcase className="h-4 w-4" aria-hidden="true" />
            <span>Pro Dashboard</span>
          </Link>
        ) : (
          <Link
            to="/jobs/new"
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-900 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Post a Job</span>
          </Link>
        )}
      </div>

      {/* Filters Panel */}
      <Card className="mt-6">
        <CardContent className="p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
            <Select
              label="Status"
              id="status"
              name="status"
              value={filters.status}
              onChange={handleFilterChange}
              options={[
                { value: 'all', label: 'All Statuses' },
                { value: 'open', label: 'Open' },
                { value: 'in_progress', label: 'In Progress' },
                { value: 'completed', label: 'Completed' },
                { value: 'cancelled', label: 'Cancelled' },
              ]}
            />

            <Input
              label="Category"
              id="category"
              name="category"
              type="text"
              placeholder="e.g., Exterior Cleaning"
              value={filters.category}
              onChange={handleFilterChange}
            />

            <Input
              label="Search Title"
              id="title"
              name="title"
              type="text"
              placeholder="Search jobs..."
              value={filters.title}
              onChange={handleFilterChange}
            />

            <Input
              label="Min Budget ($)"
              id="minPrice"
              name="minPrice"
              type="number"
              min="0"
              placeholder="0"
              value={filters.minPrice}
              onChange={handleFilterChange}
            />

            <Input
              label="Max Budget ($)"
              id="maxPrice"
              name="maxPrice"
              type="number"
              min="0"
              placeholder="1000"
              value={filters.maxPrice}
              onChange={handleFilterChange}
            />

            <Select
              label="Sort By"
              id="sort"
              name="sort"
              value={sortOption}
              onChange={(e) => setSortOption(e.target.value as SortOption)}
              options={[
                { value: 'date', label: 'Newest First' },
                { value: 'date_asc', label: 'Oldest First' },
                { value: 'budget', label: 'Highest Budget' },
                { value: 'category', label: 'Category' },
                { value: 'title', label: 'Title' },
              ]}
            />
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
            <p className="text-xs font-medium text-slate-500">
              {loading
                ? 'Refreshing job listings...'
                : `Showing ${filteredJobs.length} ${filteredJobs.length === 1 ? 'job' : 'jobs'}`}
            </p>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={handleClearFilters}
            >
              Clear Filters
            </Button>
          </div>
        </CardContent>
      </Card>

      {feedback && (
        <Alert variant="success" className="mt-6" onDismiss={() => setFeedback(null)}>
          {feedback}
        </Alert>
      )}

      {error && (
        <Alert variant="error" className="mt-6" title="Unable to load jobs">
          {error}
        </Alert>
      )}

      {/* Jobs Grid */}
      <div className="mt-6">
        {loading ? (
          <div className="space-y-4" aria-busy="true">
            <p className="text-sm font-medium text-slate-500">Loading jobs...</p>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <SkeletonCard />
              <SkeletonCard />
            </div>
          </div>
        ) : filteredJobs.length === 0 ? (
          <EmptyState
            icon={<Briefcase className="h-6 w-6" />}
            title="No jobs found matching your criteria"
            description="Try adjusting your status, category, or budget filters—or post a new Denton County job."
            action={
              <div className="flex flex-wrap justify-center gap-3">
                <Button variant="outline" onClick={handleClearFilters}>
                  Reset Filters
                </Button>
                {!isProUser && (
                  <Link
                    to="/jobs/new"
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-900 px-4 text-sm font-semibold text-white hover:bg-brand-800"
                  >
                    <PlusCircle className="h-4 w-4" aria-hidden="true" />
                    <span>Post a Job</span>
                  </Link>
                )}
              </div>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {filteredJobs.map((job) => {
              const manageable = canManageJob(job);
              const homeownerLabel = job.homeowner_name || job.provider_name;

              return (
                <Card key={job.id} hoverable className="flex h-full flex-col">
                  <CardContent className="flex flex-1 flex-col p-6">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <Link
                          to={`/jobs/${job.id}`}
                          className="font-display text-lg font-semibold text-slate-900 transition-colors hover:text-brand-800"
                        >
                          {job.title}
                        </Link>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <Badge variant="neutral">
                            {job.service_name || job.category || 'Home Service'}
                          </Badge>
                          {(() => {
                            const quoteCount = toFiniteNumber(job.quote_count, Number.NaN);
                            if (!Number.isFinite(quoteCount) || quoteCount < 0) {
                              return null;
                            }
                            return (
                              <Badge
                                variant={quoteCount > 0 ? 'default' : 'neutral'}
                                icon={<MessageSquare className="h-3 w-3" />}
                              >
                                {quoteCount} {quoteCount === 1 ? 'quote' : 'quotes'}
                              </Badge>
                            );
                          })()}
                        </div>
                      </div>

                      <JobStatusBadge status={job.status} />
                    </div>

                    <p className="mt-3 flex-1 text-sm leading-relaxed text-slate-600">
                      {job.description}
                    </p>

                    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        {formatLocation(job.location)}
                      </span>
                      <span className="font-semibold text-slate-900">
                        Budget: {formatBudget(job.budget)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        Posted {new Date(job.created_at).toLocaleDateString()}
                      </span>
                      {homeownerLabel && (
                        <span className="inline-flex items-center gap-1">
                          <UserIcon className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          {homeownerLabel}
                        </span>
                      )}
                    </div>

                    <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                      <Link
                        to={`/jobs/${job.id}`}
                        className="inline-flex items-center gap-1 text-sm font-semibold text-brand-800 hover:text-brand-950"
                      >
                        <span>View Details</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>

                      {manageable && (
                        <div className="flex items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            leftIcon={<Pencil className="h-3.5 w-3.5" />}
                            onClick={() => openEditModal(job)}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            leftIcon={<Trash2 className="h-3.5 w-3.5 text-red-600" />}
                            className="text-red-700 hover:bg-red-50 hover:text-red-800"
                            onClick={() => {
                              setCancellingJob(job);
                              setCancelError(null);
                            }}
                          >
                            Cancel Job
                          </Button>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Homeowner Edit Job Modal */}
      <Modal
        isOpen={Boolean(editingJob)}
        onClose={() => setEditingJob(null)}
        title="Edit Open Job"
        description="Update your job scope, Denton County location, or estimated budget."
      >
        <form noValidate onSubmit={handleEditSubmit} className="space-y-4">
          {editError && <Alert variant="error">{editError}</Alert>}

          <Input
            label="Job Title"
            id="edit-job-title"
            name="title"
            value={editForm.title}
            onChange={(e) => setEditForm((prev) => ({ ...prev, title: e.target.value }))}
            required
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Denton County City"
              id="edit-job-city"
              name="city"
              placeholder="Denton"
              value={editForm.city}
              onChange={(e) => setEditForm((prev) => ({ ...prev, city: e.target.value }))}
              required
            />
            <Input
              label="ZIP Code"
              id="edit-job-zip"
              name="zip"
              inputMode="numeric"
              maxLength={5}
              placeholder="76201"
              value={editForm.zip}
              onChange={(e) => setEditForm((prev) => ({ ...prev, zip: e.target.value }))}
              required
            />
          </div>

          <Input
            label="Estimated Budget ($)"
            id="edit-job-budget"
            name="budget"
            type="number"
            min="1"
            step="0.01"
            value={editForm.budget}
            onChange={(e) => setEditForm((prev) => ({ ...prev, budget: e.target.value }))}
            required
          />

          <Textarea
            label="Job Description"
            id="edit-job-description"
            name="description"
            rows={4}
            value={editForm.description}
            onChange={(e) => setEditForm((prev) => ({ ...prev, description: e.target.value }))}
            required
          />

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setEditingJob(null)}>
              Close
            </Button>
            <Button type="submit" isLoading={isSavingEdit}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Homeowner Cancel Job Confirmation Modal */}
      <Modal
        isOpen={Boolean(cancellingJob)}
        onClose={() => setCancellingJob(null)}
        title="Cancel Job?"
        description={
          cancellingJob
            ? `Are you sure you want to cancel "${cancellingJob.title}"? Pros will no longer be able to submit quotes.`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setCancellingJob(null)}>
              Keep Job Open
            </Button>
            <Button variant="danger" isLoading={isCancelling} onClick={handleConfirmCancel}>
              Confirm Cancel
            </Button>
          </>
        }
      >
        {cancelError ? (
          <Alert variant="error">{cancelError}</Alert>
        ) : (
          <p className="text-sm text-slate-600">
            Cancelled jobs are marked as cancelled and can no longer receive bids. You can post a
            new job anytime.
          </p>
        )}
      </Modal>
    </div>
  );
};

export default JobsList;
