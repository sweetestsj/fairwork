import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  Activity,
  Briefcase,
  CheckCircle2,
  DollarSign,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { adminService, serviceService } from '../services/api';
import type {
  AdminActivityItem,
  AdminJobSummary,
  AdminMetrics,
  AdminProSummary,
  Service,
} from '../types/api';
import { extractApiError, formatDisplayDate } from '../utils/apiError';
import { formatBudget } from '../utils/formatLocation';
import { formatCents } from '../utils/settlement';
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
  SkeletonCard,
  StarRating,
} from './ui';
import type { BadgeVariant } from './ui';

const ACTIVITY_BADGE_MAP: Record<
  AdminActivityItem['type'],
  { label: string; variant: BadgeVariant }
> = {
  job: { label: 'Job', variant: 'info' },
  quote: { label: 'Quote', variant: 'default' },
  review: { label: 'Review', variant: 'verified' },
  user: { label: 'Signup', variant: 'neutral' },
};

const AdminDashboard = () => {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();

  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [recentActivity, setRecentActivity] = useState<AdminActivityItem[]>([]);
  const [pros, setPros] = useState<AdminProSummary[]>([]);
  const [jobs, setJobs] = useState<AdminJobSummary[]>([]);
  const [services, setServices] = useState<Service[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [busyProId, setBusyProId] = useState<string | null>(null);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [busyServiceId, setBusyServiceId] = useState<string | null>(null);

  // Add Service form state
  const [newServiceName, setNewServiceName] = useState('');
  const [newServiceCategory, setNewServiceCategory] = useState('Exterior Cleaning');
  const [newServiceDuration, setNewServiceDuration] = useState('90');
  const [newServiceDesc, setNewServiceDesc] = useState('');
  const [isCreatingService, setIsCreatingService] = useState(false);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [overviewRes, prosRes, jobsRes, servicesRes] = await Promise.all([
        adminService.getOverview(),
        adminService.getPros(),
        adminService.getJobs(),
        serviceService.getServices(),
      ]);

      setMetrics(overviewRes.metrics);
      setRecentActivity(Array.isArray(overviewRes.recent_activity) ? overviewRes.recent_activity : []);
      setPros(Array.isArray(prosRes.data) ? prosRes.data : []);
      setJobs(Array.isArray(jobsRes.data) ? jobsRes.data : []);
      setServices(Array.isArray(servicesRes.data) ? servicesRes.data : []);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load the FairWork Admin Console right now.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && isAuthenticated && user?.role === 'admin') {
      void loadAdminData();
    }
  }, [authLoading, isAuthenticated, user?.role, loadAdminData]);

  if (authLoading) {
    return (
      <div className="fw-container py-10 space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SkeletonCard />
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

  if (user.role !== 'admin') {
    return (
      <div className="fw-container py-12">
        <Card className="mx-auto max-w-lg text-center" data-testid="admin-access-denied">
          <CardContent className="flex flex-col items-center py-10 space-y-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
              <ShieldAlert className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              Admin Access Required
            </h1>
            <p className="text-sm text-slate-600">
              This console is restricted to FairWork administrators. Sign in with an admin account
              to manage verifications and marketplace activity.
            </p>
            <Link
              to="/dashboard"
              className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-900 px-4 text-sm font-semibold text-white hover:bg-brand-800"
            >
              Return to Dashboard
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const handleToggleVerifyPro = async (pro: AdminProSummary, nextVerified: boolean) => {
    setBusyProId(pro.user_id);
    setActionError(null);
    setFeedback(null);
    try {
      await adminService.verifyPro(pro.user_id, nextVerified);
      setFeedback(
        nextVerified
          ? `Approved COI verification for ${pro.business_name || pro.name}.`
          : `Revoked verification for ${pro.business_name || pro.name}.`
      );
      await loadAdminData();
    } catch (err) {
      setActionError(extractApiError(err, 'Failed to update Pro verification status.'));
    } finally {
      setBusyProId(null);
    }
  };

  const handleCancelJob = async (job: AdminJobSummary) => {
    setBusyJobId(job.id);
    setActionError(null);
    setFeedback(null);
    try {
      await adminService.cancelJob(job.id);
      setFeedback(`Cancelled job "${job.title}".`);
      await loadAdminData();
    } catch (err) {
      setActionError(extractApiError(err, 'Failed to cancel job.'));
    } finally {
      setBusyJobId(null);
    }
  };

  const handleCreateService = async (event: FormEvent) => {
    event.preventDefault();
    setActionError(null);
    setFeedback(null);

    const trimmedName = newServiceName.trim();
    const trimmedCategory = newServiceCategory.trim();
    const trimmedDesc = newServiceDesc.trim();
    const durationNum = Number(newServiceDuration);

    if (!trimmedName || !trimmedCategory || !trimmedDesc || !Number.isFinite(durationNum) || durationNum <= 0) {
      setActionError('Please enter a valid service name, category, description, and duration (minutes).');
      return;
    }

    setIsCreatingService(true);
    try {
      await adminService.createService({
        name: trimmedName,
        category: trimmedCategory,
        description: trimmedDesc,
        estimated_duration: Math.round(durationNum),
      });
      setNewServiceName('');
      setNewServiceDesc('');
      setNewServiceDuration('90');
      setFeedback(`Added launch service "${trimmedName}".`);
      await loadAdminData();
    } catch (err) {
      setActionError(extractApiError(err, 'Failed to create service.'));
    } finally {
      setIsCreatingService(false);
    }
  };

  const handleDeleteService = async (svc: Service) => {
    setBusyServiceId(svc.id);
    setActionError(null);
    setFeedback(null);
    try {
      await adminService.deleteService(svc.id);
      setFeedback(`Deleted service "${svc.name}".`);
      await loadAdminData();
    } catch (err) {
      setActionError(extractApiError(err, 'Failed to delete service.'));
    } finally {
      setBusyServiceId(null);
    }
  };

  return (
    <div className="fw-container py-8 sm:py-10 space-y-8" data-testid="admin-dashboard-page">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="verified" icon={<ShieldCheck className="h-3.5 w-3.5 text-trust-600" />}>
              Admin Console
            </Badge>
            <Badge variant="neutral">Denton County &amp; DFW Marketplace</Badge>
          </div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-slate-900">
            FairWork Admin Overview
          </h1>
          <p className="text-sm text-slate-600">
            Monitor marketplace health, approve Pro COI credentials, review recent activity, and
            manage jobs &amp; services.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => void loadAdminData()}
          disabled={loading}
          leftIcon={<RefreshCw className={['h-4 w-4', loading ? 'animate-spin' : ''].join(' ')} />}
        >
          Refresh
        </Button>
      </div>

      {feedback && (
        <Alert variant="success" title="Updated" onDismiss={() => setFeedback(null)}>
          {feedback}
        </Alert>
      )}
      {actionError && (
        <Alert variant="error" title="Action Failed" onDismiss={() => setActionError(null)}>
          {actionError}
        </Alert>
      )}

      {loading && !metrics ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : error && !metrics ? (
        <Alert variant="error" title="Unable to Load Admin Overview">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{error}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void loadAdminData()}>
              Try Again
            </Button>
          </div>
        </Alert>
      ) : metrics ? (
        <>
          {/* Section 1: KPI Cards */}
          <section aria-label="Marketplace KPIs" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="p-5 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <span>Total Users</span>
                  <Users className="h-4 w-4 text-brand-700" aria-hidden="true" />
                </div>
                <p className="font-display text-3xl font-extrabold text-slate-900" data-testid="kpi-total-users">
                  {metrics.total_users}
                </p>
                <p className="text-xs text-slate-600">
                  {metrics.homeowners_count} Homeowners • {metrics.pros_count} Pros •{' '}
                  {metrics.admins_count} Admin
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <span>Pro Verifications</span>
                  <ShieldCheck className="h-4 w-4 text-trust-600" aria-hidden="true" />
                </div>
                <p className="font-display text-3xl font-extrabold text-slate-900" data-testid="kpi-verified-pros">
                  {metrics.verified_pros}
                  <span className="ml-1.5 text-sm font-medium text-slate-500">verified</span>
                </p>
                <p className="text-xs text-amber-700 font-medium">
                  {metrics.pending_verification_pros} pending COI review
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <span>Jobs &amp; Quotes</span>
                  <Briefcase className="h-4 w-4 text-brand-700" aria-hidden="true" />
                </div>
                <p className="font-display text-3xl font-extrabold text-slate-900" data-testid="kpi-total-jobs">
                  {metrics.total_jobs}
                </p>
                <p className="text-xs text-slate-600">
                  {metrics.open_jobs} Open • {metrics.in_progress_jobs} Active •{' '}
                  {metrics.completed_jobs} Done • {metrics.total_quotes} Quotes
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <span>Settled GMV &amp; Fees</span>
                  <DollarSign className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                </div>
                <p className="font-display text-3xl font-extrabold text-brand-900" data-testid="kpi-total-gmv">
                  {formatCents(metrics.total_gmv_cents)}
                </p>
                <p className="text-xs text-slate-600">
                  Fees: {formatCents(metrics.total_platform_fees_cents)} • Tips:{' '}
                  {formatCents(metrics.total_tips_cents)} • {metrics.total_reviews} Reviews
                </p>
              </CardContent>
            </Card>
          </section>

          {/* Section 2 & 3: Pro Verification Queue + Recent Activity */}
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Pro COI Verification Queue */}
            <Card className="lg:col-span-7" data-testid="admin-pro-queue">
              <CardHeader className="border-b border-slate-100 pb-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle>Pro COI Verification Queue</CardTitle>
                    <CardDescription>
                      Pending Pros appear first. Approve COI to unlock $0-lead-fee bidding.
                    </CardDescription>
                  </div>
                  <Badge variant="default">{pros.length} Pros</Badge>
                </div>
              </CardHeader>

              <CardContent className="divide-y divide-slate-100 pt-2">
                {pros.length === 0 ? (
                  <EmptyState
                    icon={<Users className="h-5 w-5" />}
                    title="No Pros Registered Yet"
                    description="Pros who sign up will appear here for credential review."
                  />
                ) : (
                  pros.map((pro) => {
                    const isBusy = busyProId === pro.user_id;
                    return (
                      <div
                        key={pro.user_id}
                        data-testid={`admin-pro-row-${pro.user_id}`}
                        className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/pros/${pro.user_id}`}
                              className="font-display text-sm font-bold text-slate-900 hover:text-brand-700 hover:underline"
                            >
                              {pro.business_name?.trim() || pro.name}
                            </Link>
                            {pro.verified ? (
                              <Badge variant="verified">Verified COI</Badge>
                            ) : pro.has_coi || pro.has_business_registration ? (
                              <Badge variant="warning">Pending Review</Badge>
                            ) : (
                              <Badge variant="neutral">No Docs Yet</Badge>
                            )}
                          </div>
                          <p className="text-xs text-slate-500">
                            {pro.name} • {pro.email}
                            {pro.license_number ? ` • Lic #${pro.license_number}` : ''}
                          </p>
                          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                            <span>COI: {pro.has_coi ? 'Uploaded' : 'Missing'}</span>
                            <span>Reg/ID: {pro.has_business_registration ? 'Uploaded' : 'Missing'}</span>
                            <StarRating value={pro.rating} size="sm" showValue count={pro.review_count} />
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {pro.verified ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isBusy}
                              isLoading={isBusy}
                              onClick={() => void handleToggleVerifyPro(pro, false)}
                              leftIcon={<XCircle className="h-3.5 w-3.5" />}
                            >
                              Revoke
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              disabled={isBusy}
                              isLoading={isBusy}
                              onClick={() => void handleToggleVerifyPro(pro, true)}
                              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                            >
                              Approve COI
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            {/* Recent Activity Feed */}
            <Card className="lg:col-span-5" data-testid="admin-recent-activity">
              <CardHeader className="border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2">
                  <Activity className="h-5 w-5 text-brand-700" aria-hidden="true" />
                  <div>
                    <CardTitle>Recent Activity</CardTitle>
                    <CardDescription>Latest jobs, quotes, verified reviews &amp; signups.</CardDescription>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="divide-y divide-slate-100 pt-2 max-h-[480px] overflow-y-auto">
                {recentActivity.length === 0 ? (
                  <EmptyState
                    icon={<Activity className="h-5 w-5" />}
                    title="No Activity Yet"
                    description="Marketplace activity will appear here automatically."
                  />
                ) : (
                  recentActivity.map((item) => {
                    const meta = ACTIVITY_BADGE_MAP[item.type] ?? {
                      label: item.type,
                      variant: 'neutral' as BadgeVariant,
                    };
                    const dateLabel = formatDisplayDate(item.created_at);
                    return (
                      <div key={item.id} className="py-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Badge variant={meta.variant}>{meta.label}</Badge>
                            <Link
                              to={item.link_path}
                              className="truncate text-sm font-semibold text-slate-900 hover:text-brand-700 hover:underline"
                            >
                              {item.title}
                            </Link>
                          </div>
                          {item.amount_cents !== null && (
                            <span className="shrink-0 text-xs font-bold text-brand-900">
                              {formatCents(item.amount_cents)}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          {item.actor_name} • {item.subtitle}
                          {dateLabel ? ` • ${dateLabel}` : ''}
                        </p>
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>
          </div>

          {/* Section 4: Jobs Moderation + Service Catalog CRUD */}
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Jobs Moderation */}
            <Card className="lg:col-span-7" data-testid="admin-jobs-table">
              <CardHeader className="border-b border-slate-100 pb-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle>Recent Jobs</CardTitle>
                    <CardDescription>Inspect all jobs or cancel spam / test listings.</CardDescription>
                  </div>
                  <Badge variant="default">{jobs.length} Shown</Badge>
                </div>
              </CardHeader>

              <CardContent className="divide-y divide-slate-100 pt-2">
                {jobs.length === 0 ? (
                  <EmptyState
                    icon={<Briefcase className="h-5 w-5" />}
                    title="No Jobs Posted Yet"
                    description="Homeowner job postings will appear here."
                  />
                ) : (
                  jobs.map((job) => {
                    const canCancel = job.status === 'open' || job.status === 'in_progress';
                    const isBusy = busyJobId === job.id;
                    return (
                      <div
                        key={job.id}
                        className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/jobs/${job.id}`}
                              className="font-display text-sm font-bold text-slate-900 hover:text-brand-700 hover:underline"
                            >
                              {job.title}
                            </Link>
                            <JobStatusBadge status={job.status} />
                          </div>
                          <p className="text-xs text-slate-500">
                            {job.homeowner_name || 'Homeowner'}
                            {job.service_name ? ` • ${job.service_name}` : ''} • Budget:{' '}
                            {formatBudget(job.budget)} • {job.quote_count ?? 0} quotes
                          </p>
                        </div>

                        {canCancel && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isBusy}
                            isLoading={isBusy}
                            onClick={() => void handleCancelJob(job)}
                            leftIcon={<Trash2 className="h-3.5 w-3.5 text-red-600" />}
                          >
                            Cancel
                          </Button>
                        )}
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>

            {/* Service Catalog CRUD */}
            <Card className="lg:col-span-5" data-testid="admin-services-panel">
              <CardHeader className="border-b border-slate-100 pb-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wrench className="h-5 w-5 text-brand-700" aria-hidden="true" />
                    <div>
                      <CardTitle>Service Catalog</CardTitle>
                      <CardDescription>Add or remove launch marketplace services.</CardDescription>
                    </div>
                  </div>
                  <Badge variant="default">{services.length}</Badge>
                </div>
              </CardHeader>

              <CardContent className="space-y-5 pt-4">
                <form onSubmit={handleCreateService} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Add New Service
                  </p>
                  <Input
                    id="admin-service-name"
                    label="Service Name"
                    placeholder="e.g. Fence Staining"
                    value={newServiceName}
                    onChange={(e) => setNewServiceName(e.target.value)}
                    required
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <Input
                      id="admin-service-category"
                      label="Category"
                      placeholder="Exterior Cleaning"
                      value={newServiceCategory}
                      onChange={(e) => setNewServiceCategory(e.target.value)}
                      required
                    />
                    <Input
                      id="admin-service-duration"
                      label="Est. Minutes"
                      type="number"
                      min="15"
                      value={newServiceDuration}
                      onChange={(e) => setNewServiceDuration(e.target.value)}
                      required
                    />
                  </div>
                  <Input
                    id="admin-service-desc"
                    label="Description"
                    placeholder="Short scope summary..."
                    value={newServiceDesc}
                    onChange={(e) => setNewServiceDesc(e.target.value)}
                    required
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    fullWidth
                    isLoading={isCreatingService}
                    leftIcon={<PlusCircle className="h-4 w-4" />}
                  >
                    Add Service
                  </Button>
                </form>

                <div className="divide-y divide-slate-100">
                  {services.map((svc) => {
                    const isBusy = busyServiceId === svc.id;
                    return (
                      <div
                        key={svc.id}
                        className="flex items-center justify-between gap-2 py-2.5 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">{svc.name}</p>
                          <p className="text-xs text-slate-500">
                            {svc.category} • {svc.estimated_duration} min
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isBusy}
                          aria-label={`Delete ${svc.name}`}
                          onClick={() => void handleDeleteService(svc)}
                        >
                          <Trash2 className="h-4 w-4 text-slate-500 hover:text-red-600" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
};

export default AdminDashboard;
