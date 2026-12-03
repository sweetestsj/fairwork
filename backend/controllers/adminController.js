// Admin controller for FairWork marketplace (M6.2 Overview, Pro Verification Queue, Job Moderation & Service CRUD)

const { query } = require('../config/database');
const Service = require('../models/Service');
const { isValidUuid } = require('../utils/validation');

function handleAdminError(res, error, fallbackError) {
  if (error && (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo')) {
    return res.status(503).json({
      success: false,
      error: 'Service unavailable',
      message: 'Database connection failed',
    });
  }

  const message =
    error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
  return res.status(500).json({
    success: false,
    error: fallbackError,
    message,
  });
}

// GET /api/admin/overview - Marketplace KPIs and recent activity feed
const getOverview = async (req, res) => {
  try {
    const [
      usersAgg,
      prosAgg,
      jobsAgg,
      quotesAgg,
      reviewsAgg,
      servicesAgg,
      recentJobsRes,
      recentQuotesRes,
      recentReviewsRes,
      recentUsersRes,
    ] = await Promise.all([
      query(`
        SELECT
          COUNT(*)::int AS total_users,
          COUNT(*) FILTER (WHERE role = 'homeowner')::int AS homeowners_count,
          COUNT(*) FILTER (WHERE role = 'pro')::int AS pros_count,
          COUNT(*) FILTER (WHERE role = 'admin')::int AS admins_count
        FROM users
      `),
      query(`
        SELECT
          COUNT(*)::int AS total_pro_profiles,
          COUNT(*) FILTER (WHERE verified = true)::int AS verified_pros,
          COUNT(*) FILTER (
            WHERE COALESCE(verified, false) = false
              AND (certificate_of_insurance IS NOT NULL OR business_registration IS NOT NULL)
          )::int AS pending_verification_pros
        FROM pros
      `),
      query(`
        SELECT
          COUNT(*)::int AS total_jobs,
          COUNT(*) FILTER (WHERE status = 'open')::int AS open_jobs,
          COUNT(*) FILTER (WHERE status = 'in_progress')::int AS in_progress_jobs,
          COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_jobs,
          COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_jobs,
          COALESCE(SUM(agreed_amount_cents) FILTER (WHERE status = 'completed'), 0)::bigint AS total_gmv_cents,
          COALESCE(SUM(platform_fee_cents) FILTER (WHERE status = 'completed'), 0)::bigint AS total_platform_fees_cents,
          COALESCE(SUM(tip_cents) FILTER (WHERE status = 'completed'), 0)::bigint AS total_tips_cents
        FROM jobs
      `),
      query('SELECT COUNT(*)::int AS total_quotes FROM quotes'),
      query('SELECT COUNT(*)::int AS total_reviews FROM reviews'),
      query('SELECT COUNT(*)::int AS total_services FROM services'),
      query(`
        SELECT
          j.id,
          j.title,
          j.status,
          j.budget,
          j.agreed_amount_cents,
          j.created_at,
          COALESCE(NULLIF(TRIM(u.name), ''), u.email, 'Homeowner') AS actor_name
        FROM jobs j
        LEFT JOIN users u ON j.homeowner_id = u.id
        ORDER BY j.created_at DESC
        LIMIT 8
      `),
      query(`
        SELECT
          q.id,
          q.job_id,
          q.amount,
          q.status,
          q.submitted_at AS created_at,
          j.title AS job_title,
          COALESCE(NULLIF(TRIM(p.business_name), ''), NULLIF(TRIM(u.name), ''), 'Pro') AS actor_name
        FROM quotes q
        LEFT JOIN jobs j ON q.job_id = j.id
        LEFT JOIN pros p ON q.pro_id = p.user_id
        LEFT JOIN users u ON q.pro_id = u.id
        ORDER BY q.submitted_at DESC
        LIMIT 8
      `),
      query(`
        SELECT
          r.id,
          r.job_id,
          r.reviewee_id,
          r.rating,
          r.created_at,
          j.title AS job_title,
          COALESCE(NULLIF(TRIM(u.name), ''), 'Homeowner') AS actor_name
        FROM reviews r
        LEFT JOIN jobs j ON r.job_id = j.id
        LEFT JOIN users u ON r.reviewer_id = u.id
        ORDER BY r.created_at DESC
        LIMIT 6
      `),
      query(`
        SELECT id, name, email, role, created_at
        FROM users
        ORDER BY created_at DESC
        LIMIT 6
      `),
    ]);

    const uRow = usersAgg.rows?.[0] || {};
    const pRow = prosAgg.rows?.[0] || {};
    const jRow = jobsAgg.rows?.[0] || {};

    const metrics = {
      total_users: Number(uRow.total_users ?? 0),
      homeowners_count: Number(uRow.homeowners_count ?? 0),
      pros_count: Number(uRow.pros_count ?? 0),
      admins_count: Number(uRow.admins_count ?? 0),
      verified_pros: Number(pRow.verified_pros ?? 0),
      pending_verification_pros: Number(pRow.pending_verification_pros ?? 0),
      total_jobs: Number(jRow.total_jobs ?? 0),
      open_jobs: Number(jRow.open_jobs ?? 0),
      in_progress_jobs: Number(jRow.in_progress_jobs ?? 0),
      completed_jobs: Number(jRow.completed_jobs ?? 0),
      cancelled_jobs: Number(jRow.cancelled_jobs ?? 0),
      total_quotes: Number(quotesAgg.rows?.[0]?.total_quotes ?? 0),
      total_reviews: Number(reviewsAgg.rows?.[0]?.total_reviews ?? 0),
      total_services: Number(servicesAgg.rows?.[0]?.total_services ?? 0),
      total_gmv_cents: Number(jRow.total_gmv_cents ?? 0),
      total_platform_fees_cents: Number(jRow.total_platform_fees_cents ?? 0),
      total_tips_cents: Number(jRow.total_tips_cents ?? 0),
    };

    const activityItems = [];

    for (const row of recentJobsRes.rows || []) {
      activityItems.push({
        id: `job-${row.id}`,
        type: 'job',
        title: row.title || 'Untitled job',
        subtitle: `Job ${row.status || 'open'}`,
        actor_name: row.actor_name || 'Homeowner',
        status: row.status || 'open',
        amount_cents:
          row.agreed_amount_cents != null
            ? Number(row.agreed_amount_cents)
            : row.budget != null
              ? Math.round(Number(row.budget) * 100)
              : null,
        created_at: row.created_at,
        link_path: `/jobs/${row.id}`,
      });
    }

    for (const row of recentQuotesRes.rows || []) {
      activityItems.push({
        id: `quote-${row.id}`,
        type: 'quote',
        title: row.job_title ? `Quote on "${row.job_title}"` : 'Quote submitted',
        subtitle: `Quote ${row.status || 'active'}`,
        actor_name: row.actor_name || 'Pro',
        status: row.status || 'active',
        amount_cents: row.amount != null ? Math.round(Number(row.amount) * 100) : null,
        created_at: row.created_at,
        link_path: row.job_id ? `/jobs/${row.job_id}` : '/jobs',
      });
    }

    for (const row of recentReviewsRes.rows || []) {
      activityItems.push({
        id: `review-${row.id}`,
        type: 'review',
        title: `${Number(row.rating)}-star verified review`,
        subtitle: row.job_title || 'Completed job',
        actor_name: row.actor_name || 'Homeowner',
        status: 'verified',
        amount_cents: null,
        created_at: row.created_at,
        link_path: row.reviewee_id ? `/pros/${row.reviewee_id}` : '/pros',
      });
    }

    for (const row of recentUsersRes.rows || []) {
      activityItems.push({
        id: `user-${row.id}`,
        type: 'user',
        title: `New ${row.role} account`,
        subtitle: row.email || '',
        actor_name: row.name || row.email || 'User',
        status: row.role || 'homeowner',
        amount_cents: null,
        created_at: row.created_at,
        link_path: row.role === 'pro' ? `/pros/${row.id}` : '/admin',
      });
    }

    activityItems.sort((a, b) => {
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return timeB - timeA;
    });

    return res.status(200).json({
      success: true,
      metrics,
      recent_activity: activityItems.slice(0, 20),
    });
  } catch (error) {
    return handleAdminError(res, error, 'Failed to load admin overview');
  }
};

// GET /api/admin/pros - List all Pro accounts + verification/document booleans (pending first)
const listAdminPros = async (req, res) => {
  try {
    const result = await query(`
      SELECT
        u.id AS user_id,
        COALESCE(NULLIF(TRIM(u.name), ''), u.email, 'Pro') AS name,
        u.email,
        p.business_name,
        p.license_number,
        COALESCE(p.verified, false) AS verified,
        (p.certificate_of_insurance IS NOT NULL AND TRIM(p.certificate_of_insurance) <> '') AS has_coi,
        (p.business_registration IS NOT NULL AND TRIM(p.business_registration) <> '') AS has_business_registration,
        COALESCE(p.rating, 0.00) AS rating,
        COALESCE(p.completed_jobs, 0) AS completed_jobs,
        COALESCE(rev.review_count, 0)::int AS review_count,
        COALESCE(p.created_at, u.created_at) AS created_at
      FROM users u
      LEFT JOIN pros p ON p.user_id = u.id
      LEFT JOIN (
        SELECT reviewee_id, COUNT(*)::int AS review_count
        FROM reviews
        GROUP BY reviewee_id
      ) rev ON rev.reviewee_id = u.id
      WHERE u.role = 'pro'
      ORDER BY
        (CASE
          WHEN COALESCE(p.verified, false) = false
            AND (p.certificate_of_insurance IS NOT NULL OR p.business_registration IS NOT NULL)
          THEN 0
          WHEN COALESCE(p.verified, false) = false THEN 1
          ELSE 2
        END) ASC,
        COALESCE(p.created_at, u.created_at) DESC
    `);

    const data = (result.rows || []).map((row) => ({
      user_id: row.user_id,
      name: row.name,
      email: row.email,
      business_name: row.business_name ?? null,
      license_number: row.license_number ?? null,
      verified: Boolean(row.verified),
      has_coi: Boolean(row.has_coi),
      has_business_registration: Boolean(row.has_business_registration),
      rating: Number(row.rating ?? 0),
      completed_jobs: Number(row.completed_jobs ?? 0),
      review_count: Number(row.review_count ?? 0),
      created_at: row.created_at ?? null,
    }));

    return res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    return handleAdminError(res, error, 'Failed to fetch admin pro verification queue');
  }
};

// GET /api/admin/jobs - List all jobs across all statuses for moderation
const listAdminJobs = async (req, res) => {
  try {
    const result = await query(`
      SELECT
        j.id,
        j.title,
        j.status,
        j.budget,
        j.location,
        j.created_at,
        j.paid_at,
        j.agreed_amount_cents,
        j.platform_fee_cents,
        s.name AS service_name,
        s.category,
        COALESCE(NULLIF(TRIM(u.name), ''), u.email, 'Homeowner') AS homeowner_name,
        COALESCE(q.quote_count, 0)::int AS quote_count
      FROM jobs j
      LEFT JOIN services s ON j.service_id = s.id
      LEFT JOIN users u ON j.homeowner_id = u.id
      LEFT JOIN (
        SELECT job_id, COUNT(*)::int AS quote_count
        FROM quotes
        GROUP BY job_id
      ) q ON q.job_id = j.id
      ORDER BY j.created_at DESC
      LIMIT 50
    `);

    return res.status(200).json({
      success: true,
      count: (result.rows || []).length,
      data: result.rows || [],
    });
  } catch (error) {
    return handleAdminError(res, error, 'Failed to fetch admin jobs list');
  }
};

// DELETE /api/admin/jobs/:id - Admin moderation cancel (marks non-completed job as cancelled)
const cancelAdminJob = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid job ID',
        message: 'Job ID must be a valid UUID',
      });
    }

    const existing = await query('SELECT id, status FROM jobs WHERE id = $1', [id]);
    if (!existing.rows || existing.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Job not found',
        message: 'Job does not exist',
      });
    }

    if (existing.rows[0].status === 'completed') {
      return res.status(409).json({
        success: false,
        error: 'Cannot cancel completed job',
        message: 'Completed and paid jobs cannot be cancelled',
      });
    }

    const updated = await query(
      `UPDATE jobs
       SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [id]
    );

    return res.status(200).json({
      success: true,
      message: 'Job cancelled by admin',
      data: updated.rows[0],
    });
  } catch (error) {
    return handleAdminError(res, error, 'Failed to cancel job');
  }
};

// POST /api/admin/services - Admin-only create service
const createAdminService = async (req, res) => {
  try {
    const { name, description, category, estimated_duration } = req.body || {};
    Service.validateServiceData({ name, description, category, estimated_duration });

    const created = await Service.createService({
      name: name.trim(),
      description: description.trim(),
      category: category.trim(),
      estimated_duration: Number(estimated_duration),
    });

    return res.status(201).json({
      success: true,
      data: created,
    });
  } catch (error) {
    if (error?.code === '23505' || String(error?.message || '').includes('duplicate key')) {
      return res.status(409).json({
        success: false,
        error: 'Duplicate service',
        message: 'A service with this name already exists',
      });
    }
    return res.status(400).json({
      success: false,
      error: 'Invalid service payload',
      message: error?.message || 'Unable to create service',
    });
  }
};

// PUT /api/admin/services/:id - Admin-only update service
const updateAdminService = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid service ID',
        message: 'Service ID must be a valid UUID',
      });
    }

    const { name, description, category, estimated_duration } = req.body || {};
    Service.validateServiceData({ name, description, category, estimated_duration });

    const updated = await Service.updateService(id, {
      name: name.trim(),
      description: description.trim(),
      category: category.trim(),
      estimated_duration: Number(estimated_duration),
    });

    if (!updated) {
      return res.status(404).json({
        success: false,
        error: 'Service not found',
        message: 'Service does not exist',
      });
    }

    return res.status(200).json({
      success: true,
      data: updated,
    });
  } catch (error) {
    if (error?.code === '23505' || String(error?.message || '').includes('duplicate key')) {
      return res.status(409).json({
        success: false,
        error: 'Duplicate service',
        message: 'A service with this name already exists',
      });
    }
    return res.status(400).json({
      success: false,
      error: 'Invalid service payload',
      message: error?.message || 'Unable to update service',
    });
  }
};

// DELETE /api/admin/services/:id - Admin-only delete service (protected if referenced by jobs)
const deleteAdminService = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid service ID',
        message: 'Service ID must be a valid UUID',
      });
    }

    const deleted = await Service.deleteService(id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        error: 'Service not found',
        message: 'Service does not exist',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Service deleted successfully',
      data: deleted,
    });
  } catch (error) {
    if (error?.code === '23503') {
      return res.status(409).json({
        success: false,
        error: 'Service in use',
        message: 'Cannot delete a service that is referenced by existing jobs',
      });
    }
    return handleAdminError(res, error, 'Failed to delete service');
  }
};

module.exports = {
  getOverview,
  listAdminPros,
  listAdminJobs,
  cancelAdminJob,
  createAdminService,
  updateAdminService,
  deleteAdminService,
};
