import axios from 'axios';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Circle,
  Clock,
  FileText,
  MapPin,
  MessageSquare,
  Pencil,
  PlusCircle,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { jobService, proService } from '../services/api';
import type {
  ApiErrorResponse,
  Job,
  ProProfile,
  ProQuoteSummary,
  User,
  VerificationStatus,
} from '../types/api';
import { toFiniteNumber } from '../utils/apiError';
import { formatBudget, formatLocation, parseLocationFields } from '../utils/formatLocation';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  JobStatusBadge,
  Modal,
  SkeletonCard,
  StarRating,
  Textarea,
} from './ui';

interface EditJobFormState {
  title: string;
  budget: string;
  city: string;
  zip: string;
  description: string;
}

const ZIP_PATTERN = /^\d{5}$/;

const HomeownerDashboard = ({ user }: { user: User }) => {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Quick Edit modal state
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [editForm, setEditForm] = useState<EditJobFormState>({
    title: '',
    budget: '',
    city: '',
    zip: '',
    description: '',
  });
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Quick Cancel modal state
  const [cancellingJob, setCancellingJob] = useState<Job | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await jobService.getJobs({ homeownerId: user.id, status: 'all' });
      const data = Array.isArray(response) ? response : response?.data || [];
      setJobs(data);
    } catch (err) {
      if (axios.isAxiosError<ApiErrorResponse>(err)) {
        setError(err.response?.data?.message || err.response?.data?.error || 'Failed to load your jobs.');
      } else {
        setError('Failed to load your jobs. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, [user.id]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const openJobsCount = jobs.filter((j) => j.status === 'open').length;
  const inProgressCount = jobs.filter((j) => j.status === 'in_progress').length;
  const completedCount = jobs.filter((j) => j.status === 'completed').length;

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

  const canManageJob = (job: Job): boolean =>
    job.status === 'open' && Boolean(user.id) && job.homeowner_id === user.id;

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
      setEditError('Please enter a valid positive budget.');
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
      const updatedJob = response?.data || {
        title: trimmedTitle,
        description: trimmedDesc,
        budget: budgetNum,
        location: { city: trimmedCity, zip: trimmedZip },
      };
      setJobs((prev) => prev.map((j) => (j.id === editingJob.id ? { ...j, ...updatedJob } : j)));
      setEditingJob(null);
      setFeedback('Job updated successfully.');
    } catch (err) {
      if (axios.isAxiosError<ApiErrorResponse>(err)) {
        setEditError(err.response?.data?.message || err.response?.data?.error || 'Could not update job.');
      } else {
        setEditError('Could not update job.');
      }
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
      const cancelled = response?.data;
      setJobs((prev) =>
        prev.map((j) =>
          j.id === cancellingJob.id ? { ...j, ...(cancelled || {}), status: 'cancelled' } : j
        )
      );
      setCancellingJob(null);
      setFeedback('Job has been cancelled.');
    } catch (err) {
      if (axios.isAxiosError<ApiErrorResponse>(err)) {
        setCancelError(
          err.response?.data?.message || err.response?.data?.error || 'Could not cancel job.'
        );
      } else {
        setCancelError('Could not cancel job.');
      }
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <div className="fw-container py-8 sm:py-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm font-semibold text-trust-700">Homeowner Dashboard</p>
          <h1 className="mt-1 font-display text-3xl font-bold text-slate-900">
            Welcome back, {user.name}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Track your Denton County home projects, review quotes, and manage open jobs.
          </p>
        </div>

        <Link
          to="/jobs/new"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-900 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
        >
          <PlusCircle className="h-4 w-4" aria-hidden="true" />
          <span>Post a Job</span>
        </Link>
      </div>

      {/* Summary Metric Cards */}
      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between p-6">
            <div>
              <p className="text-sm font-medium text-slate-500">Open Jobs</p>
              <p className="mt-1 font-display text-3xl font-bold text-slate-900">{openJobsCount}</p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Briefcase className="h-5 w-5" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-6">
            <div>
              <p className="text-sm font-medium text-slate-500">In Progress</p>
              <p className="mt-1 font-display text-3xl font-bold text-slate-900">
                {inProgressCount}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <Clock className="h-5 w-5" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-6">
            <div>
              <p className="text-sm font-medium text-slate-500">Completed</p>
              <p className="mt-1 font-display text-3xl font-bold text-slate-900">
                {completedCount}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>
      </div>

      {feedback && (
        <Alert
          variant="success"
          className="mt-6"
          onDismiss={() => setFeedback(null)}
        >
          {feedback}
        </Alert>
      )}

      {error && (
        <Alert variant="error" className="mt-6" title="Unable to load jobs">
          {error}
        </Alert>
      )}

      {/* Posted Jobs Section */}
      <section className="mt-8" aria-labelledby="homeowner-jobs-heading">
        <div className="flex items-center justify-between gap-4">
          <h2 id="homeowner-jobs-heading" className="font-display text-xl font-bold text-slate-900">
            Your Posted Jobs
          </h2>
          <Link
            to="/jobs"
            className="text-sm font-semibold text-brand-800 hover:text-brand-950"
          >
            View Job Board
          </Link>
        </div>

        {loading ? (
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : jobs.length === 0 ? (
          <EmptyState
            className="mt-4"
            icon={<Briefcase className="h-6 w-6" />}
            title="You haven't posted any jobs yet"
            description="Post your first Denton County home project for free and start receiving quotes from COI-verified local pros."
            action={
              <Link
                to="/jobs/new"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-900 px-4 text-sm font-semibold text-white hover:bg-brand-800"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>Post Your First Job</span>
              </Link>
            }
          />
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            {jobs.map((job) => {
              const quoteCount = Math.max(0, Math.round(toFiniteNumber(job.quote_count, 0)));
              return (
                <Card key={job.id} hoverable>
                  <CardContent className="p-6">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <Link
                          to={`/jobs/${job.id}`}
                          className="font-display text-lg font-semibold text-slate-900 hover:text-brand-800"
                        >
                          {job.title}
                        </Link>
                        <p className="mt-0.5 text-xs font-medium text-slate-500">
                          {job.service_name || job.category || 'Home Service'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <JobStatusBadge status={job.status} />
                        <Badge
                          variant={quoteCount > 0 ? 'default' : 'neutral'}
                          icon={<MessageSquare className="h-3 w-3" />}
                        >
                          {quoteCount} {quoteCount === 1 ? 'quote' : 'quotes'}
                        </Badge>
                      </div>
                    </div>

                    <p className="mt-3 line-clamp-2 text-sm text-slate-600">{job.description}</p>

                    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        {formatLocation(job.location)}
                      </span>
                      <span className="font-semibold text-slate-900">
                        Budget: {formatBudget(job.budget)}
                      </span>
                      <span>Posted {new Date(job.created_at).toLocaleDateString()}</span>
                    </div>

                    <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
                      <Link
                        to={`/jobs/${job.id}`}
                        className="inline-flex items-center gap-1 text-sm font-semibold text-brand-800 hover:text-brand-950"
                      >
                        <span>View Details</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>

                      {canManageJob(job) && (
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
                            Cancel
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
      </section>

      {/* Quick Edit Job Modal */}
      <Modal
        isOpen={Boolean(editingJob)}
        onClose={() => setEditingJob(null)}
        title="Edit Open Job"
        description="Update your job scope, Denton County location, or target budget."
      >
        <form
          id="dashboard-edit-job-form"
          onSubmit={handleEditSubmit}
          noValidate
          className="space-y-4"
        >
          {editError && <Alert variant="error">{editError}</Alert>}
          <Input
            label="Job Title"
            name="title"
            value={editForm.title}
            onChange={(e) => setEditForm((prev) => ({ ...prev, title: e.target.value }))}
            required
          />
          <Input
            label="Target Budget (USD)"
            name="budget"
            type="number"
            min="1"
            step="0.01"
            value={editForm.budget}
            onChange={(e) => setEditForm((prev) => ({ ...prev, budget: e.target.value }))}
            required
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="City"
              name="city"
              placeholder="e.g., Denton"
              value={editForm.city}
              onChange={(e) => setEditForm((prev) => ({ ...prev, city: e.target.value }))}
              required
            />
            <Input
              label="ZIP Code"
              name="zip"
              inputMode="numeric"
              maxLength={5}
              placeholder="e.g., 76201"
              value={editForm.zip}
              onChange={(e) => setEditForm((prev) => ({ ...prev, zip: e.target.value }))}
              required
            />
          </div>
          <Textarea
            label="Job Description"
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

      {/* Cancel Job Confirmation Modal */}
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
            Cancelled jobs remain in your history for reference, and you can post a new job anytime.
          </p>
        )}
      </Modal>
    </div>
  );
};

const ProDashboard = ({ user }: { user: User }) => {
  const [verification, setVerification] = useState<VerificationStatus>({
    verified: false,
    certificate_of_insurance: null,
    business_registration: null,
  });
  const [proProfile, setProProfile] = useState<ProProfile | null>(null);
  const [openJobs, setOpenJobs] = useState<Job[]>([]);
  const [myQuotes, setMyQuotes] = useState<ProQuoteSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [jobsError, setJobsError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const loadProDashboard = async () => {
      setLoading(true);
      setJobsError(null);

      const [verResult, profileResult, jobsResult, quotesResult] = await Promise.allSettled([
        proService.getVerificationStatus(),
        proService.getMyProfile(),
        jobService.getJobs({ status: 'open' }),
        proService.getMyQuotes(),
      ]);

      if (!active) return;

      if (verResult.status === 'fulfilled' && verResult.value?.profile) {
        setVerification(verResult.value.profile);
      } else {
        setVerification({
          verified: false,
          certificate_of_insurance: null,
          business_registration: null,
        });
      }

      if (profileResult.status === 'fulfilled' && profileResult.value?.profile) {
        setProProfile(profileResult.value.profile);
      } else {
        setProProfile(null);
      }

      if (jobsResult.status === 'fulfilled') {
        const raw = jobsResult.value;
        const list = Array.isArray(raw) ? raw : raw?.data || [];
        setOpenJobs(list);
      } else {
        setJobsError('Unable to load open Denton County jobs right now.');
      }

      if (quotesResult.status === 'fulfilled') {
        const raw = quotesResult.value;
        const list = Array.isArray(raw) ? raw : raw?.data || [];
        setMyQuotes(list);
      } else {
        // Graceful fallback if /api/quotes/mine returns 404 or is unavailable
        setMyQuotes([]);
      }

      setLoading(false);
    };

    loadProDashboard();

    return () => {
      active = false;
    };
  }, [user.id]);

  const isVerified = verification.verified || Boolean(proProfile?.verified);
  const hasCoi = Boolean(verification.certificate_of_insurance);
  const hasBusinessReg = Boolean(verification.business_registration);
  const rating = Number(proProfile?.rating ?? 0);
  const completedJobs = Number(proProfile?.completed_jobs ?? 0);

  const verificationLabel = isVerified
    ? 'Verified Pro'
    : hasCoi || hasBusinessReg
      ? 'Pending Review'
      : 'Not Verified';

  const quoteStatusVariant = (status: ProQuoteSummary['status']) => {
    if (status === 'accepted') return 'success' as const;
    if (status === 'active') return 'info' as const;
    return 'neutral' as const;
  };

  return (
    <div className="fw-container py-8 sm:py-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm font-semibold text-trust-700">Service Pro Dashboard</p>
          <h1 className="mt-1 font-display text-3xl font-bold text-slate-900">
            {proProfile?.business_name ? proProfile.business_name : `Welcome, ${user.name}`}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Bid free ($0 lead fees) on Denton County jobs and grow your merit-based reputation.
          </p>
        </div>

        <Link
          to="/jobs"
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-900 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
        >
          <Briefcase className="h-4 w-4" aria-hidden="true" />
          <span>Browse Open Jobs</span>
        </Link>
      </div>

      {/* Merit Stats Row */}
      <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="flex items-center justify-between p-6">
            <div>
              <p className="text-sm font-medium text-slate-500">Verification Status</p>
              <div className="mt-2">
                <Badge
                  variant={
                    isVerified
                      ? 'verified'
                      : hasCoi || hasBusinessReg
                        ? 'warning'
                        : 'neutral'
                  }
                >
                  {verificationLabel}
                </Badge>
              </div>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-trust-50 text-trust-700">
              {isVerified ? (
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-5 w-5 text-amber-600" aria-hidden="true" />
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <p className="text-sm font-medium text-slate-500">Merit Rating</p>
            <div className="mt-2 flex items-center gap-2">
              <StarRating value={rating} showValue />
            </div>
            <p className="mt-1 text-xs text-slate-500">Based on verified completed jobs</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-6">
            <div>
              <p className="text-sm font-medium text-slate-500">Completed Jobs</p>
              <p className="mt-1 font-display text-3xl font-bold text-slate-900">
                {completedJobs}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-800">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Verification Readiness Card */}
      <Card className="mt-6">
        <CardHeader className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <CardTitle>Verification Readiness</CardTitle>
            <CardDescription>
              Verified COI Pros can submit unlimited free quotes across Denton County with zero
              lead fees.
            </CardDescription>
          </div>
          {!isVerified && (
            <Link
              to="/profile"
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-trust-600 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-trust-700"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{hasCoi || hasBusinessReg ? 'Manage Documents' : 'Complete Verification'}</span>
            </Link>
          )}
        </CardHeader>
        <CardContent className="pt-2">
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <li className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-sm">
              {hasCoi ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-trust-600" aria-hidden="true" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              )}
              <span className={hasCoi ? 'font-medium text-slate-900' : 'text-slate-600'}>
                Certificate of Insurance (COI)
              </span>
            </li>
            <li className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-sm">
              {hasBusinessReg ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-trust-600" aria-hidden="true" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              )}
              <span className={hasBusinessReg ? 'font-medium text-slate-900' : 'text-slate-600'}>
                Business Reg / Sole-Proprietor ID
              </span>
            </li>
            <li className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-sm">
              {isVerified ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-trust-600" aria-hidden="true" />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              )}
              <span className={isVerified ? 'font-medium text-slate-900' : 'text-slate-600'}>
                FairWork Verification Approved
              </span>
            </li>
          </ul>
        </CardContent>
      </Card>

      {/* Main Two-Column Feed */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Open Denton County Jobs Feed */}
        <section className="lg:col-span-7" aria-labelledby="pro-open-jobs-heading">
          <div className="flex items-center justify-between gap-4">
            <h2
              id="pro-open-jobs-heading"
              className="font-display text-xl font-bold text-slate-900"
            >
              Open Denton County Jobs
            </h2>
            <Link
              to="/jobs"
              className="inline-flex items-center gap-1 text-sm font-semibold text-brand-800 hover:text-brand-950"
            >
              <span>Browse All Open Jobs</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {jobsError && (
            <Alert variant="error" className="mt-4">
              {jobsError}
            </Alert>
          )}

          {loading ? (
            <div className="mt-4 space-y-4">
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : openJobs.length === 0 ? (
            <EmptyState
              className="mt-4"
              icon={<Briefcase className="h-6 w-6" />}
              title="No open jobs right now"
              description="Check back soon or browse the full job board as Denton County homeowners post new requests."
            />
          ) : (
            <div className="mt-4 space-y-4">
              {openJobs.slice(0, 6).map((job) => (
                <Card key={job.id} hoverable>
                  <CardContent className="p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <Link
                          to={`/jobs/${job.id}`}
                          className="font-display text-base font-semibold text-slate-900 hover:text-brand-800"
                        >
                          {job.title}
                        </Link>
                        <p className="mt-0.5 text-xs font-medium text-slate-500">
                          {job.service_name || job.category || 'Home Service'}
                        </p>
                      </div>
                      <Badge variant="info">{formatBudget(job.budget)}</Badge>
                    </div>

                    <p className="mt-2.5 line-clamp-2 text-sm text-slate-600">{job.description}</p>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        {formatLocation(job.location)}
                      </span>
                      <Link
                        to={`/jobs/${job.id}`}
                        className="inline-flex items-center gap-1 font-semibold text-brand-800 hover:text-brand-950"
                      >
                        <span>Review &amp; Bid Free</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </section>

        {/* Submitted Quotes Summary */}
        <section className="lg:col-span-5" aria-labelledby="pro-quotes-heading">
          <h2 id="pro-quotes-heading" className="font-display text-xl font-bold text-slate-900">
            Your Submitted Quotes
          </h2>

          {loading ? (
            <div className="mt-4 space-y-4">
              <SkeletonCard />
            </div>
          ) : myQuotes.length === 0 ? (
            <EmptyState
              className="mt-4"
              icon={<FileText className="h-6 w-6" />}
              title="No quotes submitted yet"
              description="Browse open Denton County jobs and submit your first $0 lead-fee quote."
              action={
                <Link
                  to="/jobs"
                  className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Find Open Jobs
                </Link>
              }
            />
          ) : (
            <div className="mt-4 space-y-3">
              {myQuotes.map((quote) => (
                <Card key={quote.id}>
                  <CardContent className="p-5">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to={`/jobs/${quote.job_id}`}
                        className="font-display text-sm font-semibold text-slate-900 hover:text-brand-800"
                      >
                        {quote.job_title || `Job #${quote.job_id.slice(0, 8)}`}
                      </Link>
                      <Badge variant={quoteStatusVariant(quote.status)}>
                        {quote.status.charAt(0).toUpperCase() + quote.status.slice(1)}
                      </Badge>
                    </div>

                    <p className="mt-2 line-clamp-2 text-xs text-slate-600">{quote.description}</p>

                    <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                      <span className="font-semibold text-slate-900">
                        Quoted: {formatBudget(quote.amount)}
                      </span>
                      {quote.location && <span>{formatLocation(quote.location)}</span>}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {/* Active Hired Jobs & Settled Payouts */}
          {(() => {
            const acceptedQuotes = myQuotes.filter((q) => q.status === 'accepted');
            if (acceptedQuotes.length === 0) return null;
            const totalNetCents = acceptedQuotes.reduce(
              (sum, q) => sum + (q.pro_payout_cents ? Number(q.pro_payout_cents) : 0),
              0
            );
            const totalTipsCents = acceptedQuotes.reduce(
              (sum, q) => sum + (q.tip_cents ? Number(q.tip_cents) : 0),
              0
            );
            return (
              <div className="mt-8 space-y-3" data-testid="pro-hired-earnings-section">
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Hired Jobs &amp; Payouts
                </h2>
                <Card className="border-trust-200 bg-trust-50/40">
                  <CardContent className="grid grid-cols-2 gap-3 p-4 text-xs">
                    <div>
                      <p className="font-medium text-slate-500">Settled Net Payouts</p>
                      <p className="mt-0.5 font-display text-lg font-bold text-trust-800">
                        {`$${(totalNetCents / 100).toFixed(2)}`}
                      </p>
                    </div>
                    <div>
                      <p className="font-medium text-slate-500">100% Pro Tips Earned</p>
                      <p className="mt-0.5 font-display text-lg font-bold text-brand-900">
                        {`$${(totalTipsCents / 100).toFixed(2)}`}
                      </p>
                    </div>
                  </CardContent>
                </Card>
                {acceptedQuotes.map((q) => (
                  <Card key={`hired-${q.id}`}>
                    <CardContent className="p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          to={`/jobs/${q.job_id}`}
                          className="font-display text-sm font-semibold text-slate-900 hover:text-brand-800"
                        >
                          {q.title || q.job_title || `Job #${q.job_id.slice(0, 8)}`}
                        </Link>
                        {q.job_status && <JobStatusBadge status={q.job_status} />}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <span>Agreed: {formatBudget(q.amount)}</span>
                        {q.pro_payout_cents != null && (
                          <span className="font-semibold text-trust-800">
                            Net Payout: {`$${(Number(q.pro_payout_cents) / 100).toFixed(2)}`}
                          </span>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            );
          })()}
        </section>
      </div>
    </div>
  );
};

const Dashboard = () => {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="fw-container py-10">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  if (user.role === 'admin') {
    return <Navigate to="/admin" replace />;
  }

  if (user.role === 'pro') {
    return <ProDashboard user={user} />;
  }

  return <HomeownerDashboard user={user} />;
};

export default Dashboard;
