// Job model for FairWork marketplace

const JOB_SELECT_COLUMNS = `
  SELECT j.id,
         j.homeowner_id,
         j.service_id,
         s.name AS service_name,
         s.category,
         j.title,
         j.description,
         j.budget,
         j.location,
         j.status,
         j.accepted_quote_id,
         j.assigned_pro_id,
         j.agreed_amount_cents,
         j.platform_fee_cents,
         j.tip_cents,
         j.pro_payout_cents,
         j.total_charged_cents,
         j.completed_at,
         j.paid_at,
         j.created_at,
         j.updated_at,
         COALESCE(
           NULLIF(TRIM(u.name), ''),
           NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''),
           'Unknown User'
         ) AS homeowner_name,
         COALESCE(
           NULLIF(TRIM(u.name), ''),
           NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''),
           'Unknown User'
         ) AS provider_name,
         COALESCE((SELECT COUNT(*)::int FROM quotes q WHERE q.job_id = j.id), 0) AS quote_count
  FROM jobs j
  JOIN users u ON j.homeowner_id = u.id
  JOIN services s ON j.service_id = s.id
`;

function wrapDbError(prefix, error) {
  const wrapped = new Error(`${prefix}: ${error.message}`);
  wrapped.code = error.code;
  wrapped.syscall = error.syscall;
  return wrapped;
}

class Job {
  constructor(db) {
    this.db = db;
  }

  // Normalize location to a plain object (or null/undefined) for JSONB persistence
  static normalizeLocation(location) {
    if (location === undefined) {
      return undefined;
    }
    if (location === null) {
      return null;
    }
    if (typeof location === 'string') {
      const trimmed = location.trim();
      if (!trimmed) {
        return null;
      }
      return { address: trimmed };
    }
    if (typeof location === 'object' && !Array.isArray(location)) {
      return location;
    }
    throw new Error('Location must be an object or string');
  }

  // Serialize normalized location cleanly for pg JSONB parameters without double-encoding
  static serializeLocation(location) {
    const normalized = Job.normalizeLocation(location);
    if (normalized === undefined) {
      return undefined;
    }
    if (normalized === null) {
      return null;
    }
    return JSON.stringify(normalized);
  }

  // Get all jobs with optional filtering and sorting
  async getAllJobs(filters = {}, sortOrder = 'j.created_at DESC') {
    let query = JOB_SELECT_COLUMNS;

    const whereClauses = [];
    const params = [];
    let paramIndex = 1;

    // Filter by homeownerId if provided
    if (filters.homeownerId) {
      whereClauses.push(`j.homeowner_id = $${paramIndex}`);
      params.push(filters.homeownerId);
      paramIndex++;
    }

    // Status filter:
    // - status='all' -> no status filter
    // - explicit status -> filter by that status
    // - omitted status with homeownerId -> all statuses for that homeowner
    // - omitted status without homeownerId -> default to open jobs
    if (filters.status && filters.status !== 'all') {
      whereClauses.push(`j.status = $${paramIndex}`);
      params.push(filters.status);
      paramIndex++;
    } else if (!filters.status && !filters.homeownerId) {
      whereClauses.push(`j.status = 'open'`);
    }

    // Filter by category
    if (filters.category) {
      whereClauses.push(`s.category ILIKE $${paramIndex}`);
      params.push(`%${filters.category}%`);
      paramIndex++;
    }

    // Filter by minimum price
    if (filters.minPrice !== undefined && filters.minPrice !== null && !Number.isNaN(filters.minPrice)) {
      whereClauses.push(`j.budget >= $${paramIndex}`);
      params.push(filters.minPrice);
      paramIndex++;
    }

    // Filter by maximum price
    if (filters.maxPrice !== undefined && filters.maxPrice !== null && !Number.isNaN(filters.maxPrice)) {
      whereClauses.push(`j.budget <= $${paramIndex}`);
      params.push(filters.maxPrice);
      paramIndex++;
    }

    // Filter by date posted
    if (filters.datePosted) {
      const date = new Date(filters.datePosted);
      if (Number.isNaN(date.getTime())) {
        const err = new Error('Invalid datePosted filter');
        err.statusCode = 400;
        throw err;
      }
      whereClauses.push(`DATE(j.created_at) = $${paramIndex}`);
      params.push(date.toISOString().split('T')[0]);
      paramIndex++;
    }

    if (whereClauses.length > 0) {
      query += ` WHERE ${whereClauses.join(' AND ')}`;
    }

    query += ` ORDER BY ${sortOrder}`;

    try {
      const result = await this.db.query(query, params);
      return result.rows;
    } catch (error) {
      throw wrapDbError('Error fetching jobs', error);
    }
  }

  // Get job by ID (returns job regardless of status)
  async getJobById(id) {
    const query = `
      ${JOB_SELECT_COLUMNS}
      WHERE j.id = $1
    `;

    try {
      const result = await this.db.query(query, [id]);
      return result.rows[0];
    } catch (error) {
      throw wrapDbError('Error fetching job', error);
    }
  }

  // Create a new job
  async createJob(jobData) {
    const { title, description, budget, location } = jobData;
    const serviceId = jobData.service_id !== undefined ? jobData.service_id : jobData.serviceId;
    const homeownerId = jobData.homeowner_id !== undefined ? jobData.homeowner_id : jobData.homeownerId;
    const serializedLocation = location === undefined ? null : Job.serializeLocation(location);

    const query = `
      INSERT INTO jobs (title, description, service_id, homeowner_id, status, budget, location)
      VALUES ($1, $2, $3, $4, 'open', $5, $6)
      RETURNING id, homeowner_id, service_id, title, description, budget, location, status, created_at, updated_at
    `;

    try {
      const result = await this.db.query(query, [
        title,
        description,
        serviceId,
        homeownerId,
        budget !== undefined ? budget : null,
        serializedLocation
      ]);
      return result.rows[0];
    } catch (error) {
      throw wrapDbError('Error creating job', error);
    }
  }

  // Update an open job
  async updateJob(id, jobData = {}) {
    const { title, description, budget, location } = jobData;
    const serviceId = jobData.service_id !== undefined ? jobData.service_id : jobData.serviceId;

    const setClauses = [];
    const params = [];
    let paramIndex = 1;

    if (title !== undefined) {
      setClauses.push(`title = $${paramIndex}`);
      params.push(title);
      paramIndex++;
    }

    if (description !== undefined) {
      setClauses.push(`description = $${paramIndex}`);
      params.push(description);
      paramIndex++;
    }

    if (serviceId !== undefined) {
      setClauses.push(`service_id = $${paramIndex}`);
      params.push(serviceId);
      paramIndex++;
    }

    if (budget !== undefined) {
      setClauses.push(`budget = $${paramIndex}`);
      params.push(budget);
      paramIndex++;
    }

    if (location !== undefined) {
      setClauses.push(`location = $${paramIndex}`);
      params.push(Job.serializeLocation(location));
      paramIndex++;
    }

    if (setClauses.length === 0) {
      throw new Error('At least one field must be provided to update');
    }

    setClauses.push('updated_at = CURRENT_TIMESTAMP');

    let query = `
      UPDATE jobs
      SET ${setClauses.join(', ')}
    `;
    query += ` WHERE id = $${paramIndex} AND status = 'open' RETURNING id, homeowner_id, service_id, title, description, budget, location, status, created_at, updated_at`;

    params.push(id);

    try {
      const result = await this.db.query(query, params);
      return result.rows[0];
    } catch (error) {
      throw wrapDbError('Error updating job', error);
    }
  }

  // Soft-cancel an open job
  async deleteJob(id) {
    const query = `
      UPDATE jobs
      SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND status = 'open'
      RETURNING id, homeowner_id, service_id, title, description, budget, location, status, created_at, updated_at
    `;

    try {
      const result = await this.db.query(query, [id]);
      return (result && result.rows && result.rows[0]) || null;
    } catch (error) {
      throw wrapDbError('Error deleting job', error);
    }
  }
}

module.exports = Job;