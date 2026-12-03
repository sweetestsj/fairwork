// Quote controller for FairWork marketplace

const Job = require('../models/job');
const Quote = require('../models/Quote');
const Pro = require('../models/Pro');
const { isValidUuid, parseStrictPositiveNumber, PG_MAX_INT4 } = require('../utils/validation');

class QuoteController {
  constructor(db) {
    this.db = db;
    this.jobModel = new Job(db);
    this.quoteModel = new Quote(db);
  }

  // Submit a quote for a job (POST /api/jobs/:jobId/quotes)
  async submitQuote(req, res) {
    try {
      const jobId = req.params.jobId;

      // Validate that the user is authenticated as a pro
      if (!req.user || req.user.role !== 'pro') {
        return res.status(403).json({
          success: false,
          error: 'Pro access required',
          message: 'Only verified pros can submit quotes'
        });
      }

      const proId = req.user.id;
      const { amount, description } = req.body || {};

      // Validate required fields strictly (reject booleans, arrays, objects, whitespace strings, <= 0, NaN, Infinity)
      // Also enforce [1, PG_MAX_INT4] cent bounds ($0.01 .. $21,474,836.47) so accepted quotes never brick completion or overflow NUMERIC(10,2)
      const numericAmount = parseStrictPositiveNumber(amount);
      const amountCents = numericAmount === null ? null : Math.round(numericAmount * 100);
      if (
        numericAmount === null ||
        !Number.isSafeInteger(amountCents) ||
        amountCents < 1 ||
        amountCents > PG_MAX_INT4
      ) {
        return res.status(400).json({
          success: false,
          error: 'Invalid amount',
          message: 'Amount must be between $0.01 and $21,474,836.47'
        });
      }

      if (!description || typeof description !== 'string' || description.trim() === '') {
        return res.status(400).json({
          success: false,
          error: 'Invalid description',
          message: 'Description is required and must be a non-empty string'
        });
      }

      // Check if job exists and is open
      const job = await this.jobModel.getJobById(jobId);

      if (!job) {
        return res.status(404).json({
          success: false,
          error: 'Job not found',
          message: 'The specified job does not exist'
        });
      }

      if (job.status !== 'open') {
        return res.status(400).json({
          success: false,
          error: 'Invalid job status',
          message: 'Quotes can only be submitted for open jobs'
        });
      }

      // Check if the pro is verified
      const proProfile = await Pro.getProProfile(proId);

      if (!proProfile || !proProfile.verified) {
        return res.status(403).json({
          success: false,
          error: 'Unverified pro',
          message: 'Only verified pros can submit quotes'
        });
      }

      // Check if the pro already has an active quote for this job
      const hasActiveQuote = await this.quoteModel.hasActiveQuoteForJob(jobId, proId);

      if (hasActiveQuote) {
        return res.status(409).json({
          success: false,
          error: 'Duplicate quote',
          message: 'You have already submitted an active quote for this job'
        });
      }

      // Create the new quote
      const quote = await this.quoteModel.createQuote(jobId, proId, numericAmount, description.trim());

      return res.status(201).json({
        success: true,
        message: 'Quote submitted successfully',
        data: quote
      });
    } catch (error) {
      if (error.code === '23505') {
        return res.status(409).json({
          success: false,
          error: 'Duplicate quote',
          message: 'You have already submitted an active quote for this job'
        });
      }

      if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
        return res.status(503).json({
          success: false,
          error: 'Service unavailable',
          message: 'Database connection failed'
        });
      }

      return res.status(500).json({
        success: false,
        error: 'Failed to submit quote',
        message: error.message
      });
    }
  }

  // Get quotes for a specific job (GET /api/jobs/:jobId/quotes)
  // - Owning homeowner sees all quotes for the job (all statuses)
  // - Requesting pro sees only their own quote(s) on that job (all statuses)
  // - Unauthorized users receive 403 Forbidden
  async getQuotesByJobId(req, res) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Access token required',
          message: 'Authentication required'
        });
      }

      const jobId = req.params.jobId;
      const job = await this.jobModel.getJobById(jobId);

      if (!job) {
        return res.status(404).json({
          success: false,
          error: 'Job not found',
          message: 'The specified job does not exist'
        });
      }

      const isHomeownerOwner = job.homeowner_id === req.user.id;
      const isPro = req.user.role === 'pro';

      if (!isHomeownerOwner && !isPro) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'You are not authorized to view quotes for this job'
        });
      }

      const params = [jobId];
      let whereClause = 'WHERE q.job_id = $1';

      if (!isHomeownerOwner && isPro) {
        whereClause += ' AND q.pro_id = $2';
        params.push(req.user.id);
      }

      const query = `
        SELECT
          q.id,
          q.job_id,
          q.pro_id,
          q.amount,
          q.description,
          q.status,
          q.submitted_at,
          p.business_name,
          p.verified,
          p.rating,
          p.completed_jobs,
          COALESCE(
            NULLIF(TRIM(u.name), ''),
            NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''),
            'Unknown Pro'
          ) AS pro_name
        FROM quotes q
        JOIN pros p ON q.pro_id = p.user_id
        JOIN users u ON q.pro_id = u.id
        ${whereClause}
        ORDER BY q.submitted_at DESC
      `;

      const result = await this.db.query(query, params);
      const rows = result.rows || [];

      return res.status(200).json({
        success: true,
        count: rows.length,
        data: rows
      });
    } catch (error) {
      if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
        return res.status(503).json({
          success: false,
          error: 'Service unavailable',
          message: 'Database connection failed'
        });
      }

      return res.status(500).json({
        success: false,
        error: 'Failed to fetch quotes',
        message: error.message
      });
    }
  }

  // Get the logged-in pro's submitted quotes joined with job summary (GET /api/quotes/mine)
  async getMyQuotes(req, res) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Access token required',
          message: 'Authentication required'
        });
      }

      if (req.user.role !== 'pro') {
        return res.status(403).json({
          success: false,
          error: 'Pro access required',
          message: 'Only pros can view their submitted quotes'
        });
      }

      const query = `
        SELECT
          q.id,
          q.job_id,
          q.pro_id,
          q.amount,
          q.description,
          q.status,
          q.submitted_at,
          j.title,
          j.status AS job_status,
          s.category,
          s.name AS service_name,
          j.location,
          j.budget,
          j.agreed_amount_cents,
          j.platform_fee_cents,
          j.tip_cents,
          j.pro_payout_cents,
          j.completed_at,
          j.paid_at
        FROM quotes q
        JOIN jobs j ON q.job_id = j.id
        JOIN services s ON j.service_id = s.id
        WHERE q.pro_id = $1
        ORDER BY q.submitted_at DESC
      `;

      const result = await this.db.query(query, [req.user.id]);
      const rows = result.rows || [];

      return res.status(200).json({
        success: true,
        count: rows.length,
        data: rows
      });
    } catch (error) {
      if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
        return res.status(503).json({
          success: false,
          error: 'Service unavailable',
          message: 'Database connection failed'
        });
      }

      return res.status(500).json({
        success: false,
        error: 'Failed to fetch pro quotes',
        message: error.message
      });
    }
  }

  // Accept a quote atomically and transition job status from open -> in_progress (POST /api/quotes/:quoteId/accept)
  async acceptQuote(req, res) {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: 'Access token required',
        message: 'Authentication required'
      });
    }

    const quoteId = req.params.quoteId;

    if (!isValidUuid(quoteId)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid quote ID',
        message: 'Quote ID must be a valid UUID'
      });
    }

    let client;
    try {
      client = await this.db.connect();
      await client.query('BEGIN');

      // Look up quote
      const quoteResult = await client.query(
        `SELECT q.id, q.job_id, q.pro_id, q.status
         FROM quotes q
         WHERE q.id = $1`,
        [quoteId]
      );

      if (!quoteResult.rows || quoteResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({
          success: false,
          error: 'Quote not found',
          message: 'The specified quote does not exist'
        });
      }

      const quote = quoteResult.rows[0];

      // Look up parent job
      const jobResult = await client.query(
        `SELECT id, homeowner_id, status
         FROM jobs
         WHERE id = $1`,
        [quote.job_id]
      );

      if (!jobResult.rows || jobResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({
          success: false,
          error: 'Job not found',
          message: 'The associated job does not exist'
        });
      }

      const job = jobResult.rows[0];

      // Verify owning homeowner
      if (job.homeowner_id !== req.user.id) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'Only the job owner can accept a quote'
        });
      }

      // Verify job is open
      if (job.status !== 'open') {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          error: 'Invalid job status',
          message: 'Cannot accept quote for a non-open job'
        });
      }

      // Verify quote is active
      if (quote.status !== 'active') {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          error: 'Invalid quote status',
          message: 'Cannot accept an inactive quote'
        });
      }

      // Atomically lock and transition job open -> in_progress first to avoid PG 40P01 deadlocks
      // under concurrent quote accepts for the same job, then accept chosen quote and decline siblings
      const jobUpdateResult = await client.query(
        `UPDATE jobs
         SET status = 'in_progress', accepted_quote_id = $2, assigned_pro_id = $3, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND status = 'open'`,
        [quote.job_id, quoteId, quote.pro_id]
      );

      if (jobUpdateResult && jobUpdateResult.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          success: false,
          error: 'Job conflict',
          message: 'Job is no longer open and cannot accept a quote'
        });
      }

      await client.query(
        `UPDATE quotes
         SET status = 'accepted'
         WHERE id = $1`,
        [quoteId]
      );

      await client.query(
        `UPDATE quotes
         SET status = 'declined'
         WHERE job_id = $1 AND id <> $2`,
        [quote.job_id, quoteId]
      );

      await client.query('COMMIT');

      return res.status(200).json({
        success: true,
        message: 'Quote accepted successfully',
        data: {
          job_id: quote.job_id,
          quote_id: quoteId,
          pro_id: quote.pro_id,
          status: 'in_progress'
        }
      });
    } catch (error) {
      if (client) {
        try {
          await client.query('ROLLBACK');
        } catch (_rollbackError) {
          // Ignore rollback error while propagating original failure
        }
      }

      if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
        return res.status(503).json({
          success: false,
          error: 'Service unavailable',
          message: 'Database connection failed'
        });
      }

      return res.status(500).json({
        success: false,
        error: 'Failed to accept quote',
        message: error.message
      });
    } finally {
      if (client) {
        client.release();
      }
    }
  }

  // Edit an active quote on an open job (PUT /api/quotes/:quoteId — owning pro only)
  async updateQuote(req, res) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Access token required',
          message: 'Authentication required'
        });
      }

      if (req.user.role !== 'pro') {
        return res.status(403).json({
          success: false,
          error: 'Pro access required',
          message: 'Only the owning pro can edit a quote'
        });
      }

      const quoteId = req.params.quoteId;
      if (!isValidUuid(quoteId)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid quote ID',
          message: 'Quote ID must be a valid UUID'
        });
      }

      const { amount, description } = req.body || {};
      const numericAmount = parseStrictPositiveNumber(amount);
      const amountCents = numericAmount === null ? null : Math.round(numericAmount * 100);
      if (
        numericAmount === null ||
        !Number.isSafeInteger(amountCents) ||
        amountCents < 1 ||
        amountCents > PG_MAX_INT4
      ) {
        return res.status(400).json({
          success: false,
          error: 'Invalid amount',
          message: 'Amount must be between $0.01 and $21,474,836.47'
        });
      }

      if (!description || typeof description !== 'string' || description.trim() === '') {
        return res.status(400).json({
          success: false,
          error: 'Invalid description',
          message: 'Description is required and must be a non-empty string'
        });
      }

      const existingRes = await this.db.query(
        `SELECT q.id, q.pro_id, q.status, j.status AS job_status
         FROM quotes q
         JOIN jobs j ON q.job_id = j.id
         WHERE q.id = $1`,
        [quoteId]
      );

      if (!existingRes.rows || existingRes.rows.length === 0) {
        return res.status(404).json({
          success: false,
          error: 'Quote not found',
          message: 'The specified quote does not exist'
        });
      }

      const existing = existingRes.rows[0];
      if (existing.pro_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'You can only edit your own quotes'
        });
      }

      if (existing.status !== 'active' || existing.job_status !== 'open') {
        return res.status(409).json({
          success: false,
          error: 'Quote cannot be edited',
          message: 'Only active quotes on open jobs can be edited'
        });
      }

      const updated = await this.db.query(
        `UPDATE quotes
         SET amount = $2, description = $3
         WHERE id = $1 AND pro_id = $4 AND status = 'active'
         RETURNING *`,
        [quoteId, numericAmount, description.trim(), req.user.id]
      );

      return res.status(200).json({
        success: true,
        message: 'Quote updated successfully',
        data: updated.rows[0]
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: 'Failed to update quote',
        message: error.message
      });
    }
  }

  // Withdraw an active quote on an open job (DELETE /api/quotes/:quoteId — owning pro only)
  async withdrawQuote(req, res) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Access token required',
          message: 'Authentication required'
        });
      }

      if (req.user.role !== 'pro') {
        return res.status(403).json({
          success: false,
          error: 'Pro access required',
          message: 'Only the owning pro can withdraw a quote'
        });
      }

      const quoteId = req.params.quoteId;
      if (!isValidUuid(quoteId)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid quote ID',
          message: 'Quote ID must be a valid UUID'
        });
      }

      const existingRes = await this.db.query(
        `SELECT q.id, q.pro_id, q.status, j.status AS job_status
         FROM quotes q
         JOIN jobs j ON q.job_id = j.id
         WHERE q.id = $1`,
        [quoteId]
      );

      if (!existingRes.rows || existingRes.rows.length === 0) {
        return res.status(404).json({
          success: false,
          error: 'Quote not found',
          message: 'The specified quote does not exist'
        });
      }

      const existing = existingRes.rows[0];
      if (existing.pro_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'You can only withdraw your own quotes'
        });
      }

      if (existing.status !== 'active' || existing.job_status !== 'open') {
        return res.status(409).json({
          success: false,
          error: 'Quote cannot be withdrawn',
          message: 'Only active quotes on open jobs can be withdrawn'
        });
      }

      const deleted = await this.db.query(
        `DELETE FROM quotes
         WHERE id = $1 AND pro_id = $2 AND status = 'active'
         RETURNING *`,
        [quoteId, req.user.id]
      );

      return res.status(200).json({
        success: true,
        message: 'Quote withdrawn successfully',
        data: deleted.rows[0]
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: 'Failed to withdraw quote',
        message: error.message
      });
    }
  }

  // Explicitly decline an active quote (POST /api/quotes/:quoteId/decline — owning homeowner only)
  async declineQuote(req, res) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Access token required',
          message: 'Authentication required'
        });
      }

      const quoteId = req.params.quoteId;
      if (!isValidUuid(quoteId)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid quote ID',
          message: 'Quote ID must be a valid UUID'
        });
      }

      const existingRes = await this.db.query(
        `SELECT q.id, q.job_id, q.pro_id, q.status, j.homeowner_id, j.status AS job_status
         FROM quotes q
         JOIN jobs j ON q.job_id = j.id
         WHERE q.id = $1`,
        [quoteId]
      );

      if (!existingRes.rows || existingRes.rows.length === 0) {
        return res.status(404).json({
          success: false,
          error: 'Quote not found',
          message: 'The specified quote does not exist'
        });
      }

      const existing = existingRes.rows[0];
      if (existing.homeowner_id !== req.user.id) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'Only the owning homeowner can decline quotes on this job'
        });
      }

      if (existing.status !== 'active' || existing.job_status !== 'open') {
        return res.status(409).json({
          success: false,
          error: 'Quote cannot be declined',
          message: 'Only active quotes on open jobs can be declined'
        });
      }

      const updated = await this.db.query(
        `UPDATE quotes
         SET status = 'declined'
         WHERE id = $1 AND status = 'active'
         RETURNING *`,
        [quoteId]
      );

      return res.status(200).json({
        success: true,
        message: 'Quote declined',
        data: updated.rows[0]
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: 'Failed to decline quote',
        message: error.message
      });
    }
  }
}

module.exports = QuoteController;