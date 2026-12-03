// Job controller for FairWork marketplace

const Job = require('../models/job');
const {
  PG_MAX_INT4,
  isValidUuid,
  parseStrictPositiveNumber,
  parseOptionalTipCents,
  calculateSettlement
} = require('../utils/validation');

class JobController {
  constructor(db) {
    this.db = db;
    this.jobModel = new Job(db);
  }

  // Get all jobs with optional filtering and sorting
  async getAllJobs(req, res) {
    try {
      // Ensure req and req.query exist to prevent "Cannot read properties of undefined (reading 'query')"
      const request = req || {};
      const query = (request && request.query) || {};
      const { category, minPrice, maxPrice, datePosted, sort, sortBy, status, homeownerId, homeowner_id } = query;

      // Build filter object for the database query
      const filters = {};
      if (category) filters.category = category;
      if (minPrice !== undefined && minPrice !== '') {
        const parsedMin = parseFloat(minPrice);
        if (!Number.isNaN(parsedMin)) filters.minPrice = parsedMin;
      }
      if (maxPrice !== undefined && maxPrice !== '') {
        const parsedMax = parseFloat(maxPrice);
        if (!Number.isNaN(parsedMax)) filters.maxPrice = parsedMax;
      }
      if (datePosted) {
        const parsedDate = new Date(datePosted);
        if (Number.isNaN(parsedDate.getTime())) {
          return res.status(400).json({
            success: false,
            message: 'Invalid datePosted filter'
          });
        }
        filters.datePosted = datePosted;
      }
      if (status) filters.status = status;
      const resolvedHomeownerId = homeownerId || homeowner_id;
      if (resolvedHomeownerId) filters.homeownerId = resolvedHomeownerId;

      // Determine sort order with enhanced sorting options
      const sortParam = sort || sortBy;
      let sortOrder = 'j.created_at DESC';
      if (sortParam === 'budget') {
        sortOrder = 'j.budget DESC';
      } else if (sortParam === 'category') {
        sortOrder = 's.category ASC';
      } else if (sortParam === 'date') {
        sortOrder = 'j.created_at DESC';
      } else if (sortParam === 'date_asc') {
        sortOrder = 'j.created_at ASC';
      } else if (sortParam === 'title') {
        sortOrder = 'j.title ASC';
      }

      const jobs = await this.jobModel.getAllJobs(filters, sortOrder);
      res.json({
        success: true,
        count: jobs.length,
        data: jobs
      });
    } catch (error) {
      // Ensure error.message is properly handled to prevent null reference
      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      const statusCode = error && error.statusCode === 400 ? 400 : 500;
      res.status(statusCode).json({
        success: false,
        message: errorMessage
      });
    }
  }

  // Get jobs by category
  async getJobsByCategory(req, res) {
    try {
      // Ensure req exists to prevent "Cannot read properties of undefined (reading 'params')"
      const request = req || {};
      const { category } = request.params;

      // Validate that category is provided and is a string
      if (!category) {
        return res.status(400).json({
          success: false,
          message: 'Category is required'
        });
      }

      if (typeof category !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'Category must be a string'
        });
      }

      // Check for potentially malicious input patterns
      if (category.length > 100) {
        return res.status(400).json({
          success: false,
          message: 'Category is too long'
        });
      }

      // Basic sanitization to prevent common injection patterns
      const sanitizedCategory = category.trim();
      if (sanitizedCategory === '') {
        return res.status(400).json({
          success: false,
          message: 'Category cannot be empty'
        });
      }

      // Pass filters as an object instead of a string to getAllJobs
      const jobs = await this.jobModel.getAllJobs({ category: sanitizedCategory }, 'j.created_at DESC');
      res.json({
        success: true,
        count: jobs.length,
        data: jobs
      });
    } catch (error) {
      // Handle database errors specifically - make sure error.message is a string before using .includes()
      if (error && error.message && typeof error.message === 'string' && error.message.includes('invalid input')) {
        return res.status(400).json({
          success: false,
          message: 'Invalid category provided'
        });
      }

      // Ensure error.message is properly handled to prevent null reference
      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      res.status(500).json({
        success: false,
        message: errorMessage
      });
    }
  }

  // Get job by ID
  async getJobById(req, res) {
    try {
      // Ensure req exists to prevent "Cannot read properties of undefined (reading 'params')"
      const request = req || {};
      const { id } = request.params;
      const job = await this.jobModel.getJobById(id);

      if (!job) {
        return res.status(404).json({
          success: false,
          message: 'Job not found'
        });
      }

      res.json({
        success: true,
        data: job
      });
    } catch (error) {
      // Ensure error.message is properly handled to prevent null reference
      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      res.status(500).json({
        success: false,
        message: errorMessage
      });
    }
  }

  // Create a new job
  async createJob(req, res) {
    try {
      const request = req || {};
      const body = request.body || {};
      const { title, description, budget, location } = body;
      const serviceId = body.service_id !== undefined ? body.service_id : body.serviceId;

      // Extract homeowner_id strictly from JWT token (never trust req.body.homeowner_id)
      const homeownerId = request.user?.id;
      if (!homeownerId) {
        return res.status(401).json({
          success: false,
          message: 'Homeowner ID not found in token'
        });
      }

      // Validate required fields
      if (
        !title || typeof title !== 'string' || title.trim() === '' ||
        !description || typeof description !== 'string' || description.trim() === '' ||
        !serviceId
      ) {
        return res.status(400).json({
          success: false,
          message: 'Title, description, and service_id are required'
        });
      }

      // Validate optional budget within [1, PG_MAX_INT4] cents ($0.01 .. $21,474,836.47)
      let parsedBudget = budget;
      if (budget !== undefined && budget !== null) {
        parsedBudget = parseStrictPositiveNumber(budget);
        const budgetCents = parsedBudget === null ? null : Math.round(parsedBudget * 100);
        if (
          parsedBudget === null ||
          !Number.isSafeInteger(budgetCents) ||
          budgetCents < 1 ||
          budgetCents > PG_MAX_INT4
        ) {
          return res.status(400).json({
            success: false,
            message: 'Budget must be between $0.01 and $21,474,836.47'
          });
        }
      }

      // Validate optional location
      if (location !== undefined) {
        try {
          Job.normalizeLocation(location);
        } catch (locErr) {
          return res.status(400).json({
            success: false,
            message: locErr.message
          });
        }
      }

      const job = await this.jobModel.createJob({
        title: title.trim(),
        description: description.trim(),
        serviceId,
        homeownerId,
        budget: parsedBudget,
        location
      });

      res.status(201).json({
        success: true,
        data: job
      });
    } catch (error) {
      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      res.status(500).json({
        success: false,
        message: errorMessage
      });
    }
  }

  // Update an open job
  async updateJob(req, res) {
    try {
      const request = req || {};
      const { id } = request.params || {};
      const body = request.body || {};
      const { title, description, budget, location } = body;
      const serviceId = body.service_id !== undefined ? body.service_id : body.serviceId;

      // Verify job exists
      const job = await this.jobModel.getJobById(id);
      if (!job) {
        return res.status(404).json({
          success: false,
          message: 'Job not found'
        });
      }

      // Verify homeowner owns the job
      if (job.homeowner_id !== request.user?.id) {
        return res.status(403).json({
          success: false,
          message: 'Unauthorized to update this job'
        });
      }

      // Verify job is open
      if (job.status !== 'open') {
        return res.status(400).json({
          success: false,
          message: 'Only open jobs can be updated'
        });
      }

      const updatePayload = {};

      if (title !== undefined) {
        if (typeof title !== 'string' || title.trim() === '') {
          return res.status(400).json({
            success: false,
            message: 'Title must be a non-empty string'
          });
        }
        updatePayload.title = title.trim();
      }

      if (description !== undefined) {
        if (typeof description !== 'string' || description.trim() === '') {
          return res.status(400).json({
            success: false,
            message: 'Description must be a non-empty string'
          });
        }
        updatePayload.description = description.trim();
      }

      if (serviceId !== undefined) {
        if (!serviceId) {
          return res.status(400).json({
            success: false,
            message: 'service_id cannot be empty'
          });
        }
        updatePayload.serviceId = serviceId;
      }

      if (budget !== undefined) {
        if (budget === null) {
          updatePayload.budget = null;
        } else {
          const parsedBudget = parseStrictPositiveNumber(budget);
          const budgetCents = parsedBudget === null ? null : Math.round(parsedBudget * 100);
          if (
            parsedBudget === null ||
            !Number.isSafeInteger(budgetCents) ||
            budgetCents < 1 ||
            budgetCents > PG_MAX_INT4
          ) {
            return res.status(400).json({
              success: false,
              message: 'Budget must be between $0.01 and $21,474,836.47'
            });
          }
          updatePayload.budget = parsedBudget;
        }
      }

      if (location !== undefined) {
        try {
          Job.normalizeLocation(location);
        } catch (locErr) {
          return res.status(400).json({
            success: false,
            message: locErr.message
          });
        }
        updatePayload.location = location;
      }

      if (Object.keys(updatePayload).length === 0) {
        return res.status(400).json({
          success: false,
          message: 'At least one field (title, description, service_id, budget, location) must be provided for update'
        });
      }

      const updatedJob = await this.jobModel.updateJob(id, updatePayload);

      if (!updatedJob) {
        return res.status(400).json({
          success: false,
          message: 'Only open jobs can be updated'
        });
      }

      res.json({
        success: true,
        data: updatedJob
      });
    } catch (error) {
      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      res.status(500).json({
        success: false,
        message: errorMessage
      });
    }
  }

  // Soft-cancel an open job
  async deleteJob(req, res) {
    try {
      const request = req || {};
      const { id } = request.params || {};

      // Verify job exists
      const job = await this.jobModel.getJobById(id);
      if (!job) {
        return res.status(404).json({
          success: false,
          message: 'Job not found'
        });
      }

      // Verify homeowner owns the job
      if (job.homeowner_id !== request.user?.id) {
        return res.status(403).json({
          success: false,
          message: 'Unauthorized to delete this job'
        });
      }

      // Verify job is open
      if (job.status !== 'open') {
        return res.status(400).json({
          success: false,
          message: 'Only open jobs can be cancelled'
        });
      }

      const cancelledJob = await this.jobModel.deleteJob(id);

      if (!cancelledJob) {
        return res.status(400).json({
          success: false,
          message: 'Only open jobs can be cancelled'
        });
      }

      res.json({
        success: true,
        message: 'Job cancelled successfully',
        data: cancelledJob
      });
    } catch (error) {
      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      res.status(500).json({
        success: false,
        message: errorMessage
      });
    }
  }

  // Mark an in_progress job complete, calculate 6% ($3 min) fee + 100% Pro tip settlement, and increment pros.completed_jobs
  async completeJob(req, res) {
    const request = req || {};
    const userId = request.user && request.user.id;
    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'Access token required',
        message: 'Authentication required'
      });
    }

    const jobId = request.params && request.params.id;
    if (!isValidUuid(jobId)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid job ID',
        message: 'Job ID must be a valid UUID'
      });
    }

    const tipResult = parseOptionalTipCents(request.body || {});
    if (!tipResult.ok) {
      return res.status(400).json({
        success: false,
        error: 'Invalid tip',
        message: tipResult.message
      });
    }
    const tipCents = tipResult.tipCents;

    let client;
    try {
      client = await this.db.connect();
      await client.query('BEGIN');

      const jobResult = await client.query(
        `SELECT id, homeowner_id, service_id, title, description, budget, location,
                status, accepted_quote_id, assigned_pro_id, completed_at, paid_at,
                created_at, updated_at
         FROM jobs
         WHERE id = $1`,
        [jobId]
      );

      if (!jobResult.rows || jobResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({
          success: false,
          error: 'Job not found',
          message: 'The specified job does not exist'
        });
      }

      const job = jobResult.rows[0];

      if (job.homeowner_id !== userId) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'Only the job owner can complete this job'
        });
      }

      // Check already completed BEFORE checking !== 'in_progress' so double completion returns 409 Conflict
      if (job.status === 'completed') {
        await client.query('ROLLBACK');
        return res.status(409).json({
          success: false,
          error: 'Job already completed',
          message: 'This job has already been completed'
        });
      }

      if (job.status !== 'in_progress') {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          error: 'Invalid job status',
          message: 'Only in-progress jobs can be completed'
        });
      }

      // Look up accepted quote (prefer accepted_quote_id, fall back to accepted quote for job_id)
      let acceptedQuote = null;
      if (job.accepted_quote_id) {
        const byIdResult = await client.query(
          `SELECT id, job_id, pro_id, amount, status
           FROM quotes
           WHERE id = $1 AND job_id = $2 AND status = 'accepted'
           LIMIT 1`,
          [job.accepted_quote_id, job.id]
        );
        if (byIdResult.rows && byIdResult.rows.length > 0) {
          acceptedQuote = byIdResult.rows[0];
        }
      }

      if (!acceptedQuote) {
        const fallbackResult = await client.query(
          `SELECT id, job_id, pro_id, amount, status
           FROM quotes
           WHERE job_id = $1 AND status = 'accepted'
           LIMIT 1`,
          [job.id]
        );
        if (fallbackResult.rows && fallbackResult.rows.length > 0) {
          acceptedQuote = fallbackResult.rows[0];
        }
      }

      if (!acceptedQuote) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          error: 'Accepted quote not found',
          message: 'An accepted quote is required to complete this job'
        });
      }

      const settlement = calculateSettlement(acceptedQuote.amount, tipCents);
      if (!settlement) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          error: 'Invalid settlement amount',
          message: 'Settlement total or quote amount is invalid or exceeds supported range'
        });
      }

      const assignedProId = acceptedQuote.pro_id || job.assigned_pro_id;
      if (!assignedProId) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          error: 'Assigned pro not found',
          message: 'An assigned pro is required to complete this job'
        });
      }

      const updateResult = await client.query(
        `UPDATE jobs
         SET status = 'completed',
             completed_at = CURRENT_TIMESTAMP,
             paid_at = CURRENT_TIMESTAMP,
             accepted_quote_id = $2,
             assigned_pro_id = $3,
             agreed_amount_cents = $4,
             platform_fee_cents = $5,
             tip_cents = $6,
             pro_payout_cents = $7,
             total_charged_cents = $8,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND status = 'in_progress'
         RETURNING *`,
        [
          jobId,
          acceptedQuote.id,
          assignedProId,
          settlement.agreed_amount_cents,
          settlement.platform_fee_cents,
          settlement.tip_cents,
          settlement.pro_payout_cents,
          settlement.total_charged_cents
        ]
      );

      if (
        !updateResult ||
        updateResult.rowCount === 0 ||
        !updateResult.rows ||
        updateResult.rows.length === 0
      ) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          success: false,
          error: 'Job conflict',
          message: 'Job was concurrently updated and could not be completed'
        });
      }

      const updatedJob = updateResult.rows[0];

      await client.query(
        `UPDATE pros
         SET completed_jobs = COALESCE(completed_jobs, 0) + 1,
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $1`,
        [assignedProId]
      );

      await client.query('COMMIT');

      return res.status(200).json({
        success: true,
        data: updatedJob,
        settlement: {
          agreed_amount_cents: settlement.agreed_amount_cents,
          platform_fee_cents: settlement.platform_fee_cents,
          tip_cents: settlement.tip_cents,
          pro_payout_cents: settlement.pro_payout_cents,
          total_charged_cents: settlement.total_charged_cents,
          paid_at: updatedJob.paid_at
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

      if (error && (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo')) {
        return res.status(503).json({
          success: false,
          error: 'Service unavailable',
          message: 'Database connection failed'
        });
      }

      const errorMessage = error && typeof error.message === 'string' ? error.message : 'An unknown error occurred';
      return res.status(500).json({
        success: false,
        error: 'Failed to complete job',
        message: errorMessage
      });
    } finally {
      if (client) {
        client.release();
      }
    }
  }
}

module.exports = JobController;