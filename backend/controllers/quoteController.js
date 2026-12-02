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
}

module.exports = QuoteController;