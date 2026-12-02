// Quote controller for FairWork marketplace

const Job = require('../models/job');
const Quote = require('../models/Quote');
const Pro = require('../models/Pro');
const { authenticateToken } = require('../middleware/auth');

class QuoteController {
  constructor(db) {
    this.db = db;
    this.jobModel = new Job(db);
    this.quoteModel = new Quote(db);
  }

  // Submit a quote for a job
  async submitQuote(req, res) {
    try {
      // Get the job ID from URL parameter
      const jobId = req.params.jobId;

      // Validate that the user is authenticated as a pro
      if (!req.user || req.user.role !== 'pro') {
        return res.status(403).json({
          error: 'Pro access required',
          message: 'Only verified pros can submit quotes'
        });
      }

      // Get pro ID from authenticated user
      const proId = req.user.id;

      // Extract quote data from request body
      const { amount, description } = req.body;

      // Validate required fields
      if (!amount || isNaN(amount) || amount <= 0) {
        return res.status(400).json({
          error: 'Invalid amount',
          message: 'Amount is required and must be a positive number'
        });
      }

      if (!description || typeof description !== 'string' || description.trim() === '') {
        return res.status(400).json({
          error: 'Invalid description',
          message: 'Description is required and must be a non-empty string'
        });
      }

      // Check if job exists and is open
      const job = await this.jobModel.getJobById(jobId);

      if (!job) {
        return res.status(404).json({
          error: 'Job not found',
          message: 'The specified job does not exist'
        });
      }

      if (job.status !== 'open') {
        return res.status(400).json({
          error: 'Invalid job status',
          message: 'Quotes can only be submitted for open jobs'
        });
      }

      // Check if the pro is verified
      const proProfile = await Pro.getProProfile(proId);

      if (!proProfile || !proProfile.verified) {
        return res.status(403).json({
          error: 'Unverified pro',
          message: 'Only verified pros can submit quotes'
        });
      }

      // Check if the pro already has an active quote for this job
      const hasActiveQuote = await this.quoteModel.hasActiveQuoteForJob(jobId, proId);

      if (hasActiveQuote) {
        return res.status(409).json({
          error: 'Duplicate quote',
          message: 'You have already submitted an active quote for this job'
        });
      }

      // Create the new quote
      const quote = await this.quoteModel.createQuote(jobId, proId, amount, description);

      res.status(201).json({
        success: true,
        message: 'Quote submitted successfully',
        data: quote
      });
    } catch (error) {
      console.error('Quote submission error:', error);

      // Handle database connection errors
      if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
        return res.status(503).json({
          error: 'Service unavailable',
          message: 'Database connection failed'
        });
      }

      // Default to 500 for server errors
      res.status(500).json({
        error: 'Failed to submit quote',
        message: error.message
      });
    }
  }

  // Get all quotes for a specific job with pro details (rating, completed_jobs)
  async getQuotesByJobId(jobId) {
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
        p.rating,
        p.completed_jobs
      FROM quotes q
      JOIN pros p ON q.pro_id = p.user_id
      WHERE q.job_id = $1 AND q.status = 'active'
      ORDER BY q.submitted_at DESC
    `;

    try {
      const result = await this.db.query(query, [jobId]);
      return result.rows;
    } catch (error) {
      throw new Error(`Error fetching quotes: ${error.message}`);
    }
  }

  // Accept a quote and transition job status from open -> in_progress
  async acceptQuote(quoteId) {
    const client = await this.db.connect();

    try {
      await client.query('BEGIN');

      // Get quote details
      const quoteQuery = `
        SELECT q.job_id, q.pro_id, q.status
        FROM quotes q
        WHERE q.id = $1
      `;

      const quoteResult = await client.query(quoteQuery, [quoteId]);

      if (quoteResult.rows.length === 0) {
        throw new Error('Quote not found');
      }

      const quote = quoteResult.rows[0];

      // Verify quote is active
      if (quote.status !== 'active') {
        throw new Error('Cannot accept inactive quote');
      }

      // Get job details to verify it's open
      const jobQuery = `
        SELECT id, status
        FROM jobs
        WHERE id = $1
      `;

      const jobResult = await client.query(jobQuery, [quote.job_id]);

      if (jobResult.rows.length === 0) {
        throw new Error('Job not found');
      }

      const job = jobResult.rows[0];

      // Verify job is open
      if (job.status !== 'open') {
        throw new Error('Cannot accept quote for non-open job');
      }

      // Update job status to in_progress
      const updateJobQuery = `
        UPDATE jobs
        SET status = 'in_progress'
        WHERE id = $1
      `;

      await client.query(updateJobQuery, [quote.job_id]);

      // Decline all other quotes for this job
      const declineQuotesQuery = `
        UPDATE quotes
        SET status = 'declined'
        WHERE job_id = $1 AND id != $2
      `;

      await client.query(declineQuotesQuery, [quote.job_id, quoteId]);

      // Accept the selected quote (update its status to accepted)
      const acceptQuoteQuery = `
        UPDATE quotes
        SET status = 'accepted'
        WHERE id = $1
      `;

      await client.query(acceptQuoteQuery, [quoteId]);

      await client.query('COMMIT');

      return {
        message: 'Quote accepted successfully',
        data: {
          job_id: quote.job_id,
          pro_id: quote.pro_id,
          quote_id: quoteId
        }
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

module.exports = QuoteController;