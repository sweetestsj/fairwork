// Review controller for FairWork marketplace (M4.2 Verified Reviews & Pro Merit Recalc)

const Review = require('../models/Review');
const { isValidUuid } = require('../utils/validation');

class ReviewController {
  constructor(db) {
    this.db = db;
    this.reviewModel = new Review(db);
  }

  // POST /api/jobs/:jobId/reviews - Submit a verified review for a completed & paid job (owning homeowner only)
  async createReview(req, res) {
    const request = req || {};
    const reviewerId = request.user && request.user.id;
    if (!reviewerId) {
      return res.status(401).json({
        success: false,
        error: 'Access token required',
        message: 'Authentication required'
      });
    }

    const jobId = request.params && request.params.jobId;
    if (!isValidUuid(jobId)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid job ID',
        message: 'Job ID must be a valid UUID'
      });
    }

    const body = request.body || {};
    const { rating, comment } = body;

    // Strict integer rating 1..5 (rejects '5', 4.5, 0, 6, true, [5], null, undefined, NaN)
    if (
      typeof rating !== 'number' ||
      !Number.isInteger(rating) ||
      rating < 1 ||
      rating > 5
    ) {
      return res.status(400).json({
        success: false,
        error: 'Invalid rating',
        message: 'Rating must be an integer between 1 and 5'
      });
    }

    let normalizedComment = null;
    if (comment !== undefined && comment !== null) {
      if (typeof comment !== 'string') {
        return res.status(400).json({
          success: false,
          error: 'Invalid comment',
          message: 'Comment must be a string'
        });
      }
      normalizedComment = comment.trim();
    }

    let client;
    try {
      client = await this.db.connect();
      await client.query('BEGIN');

      const jobResult = await client.query(
        `SELECT id, homeowner_id, status, paid_at, assigned_pro_id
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

      if (job.homeowner_id !== reviewerId) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: 'Only the job owner can submit a review for this job'
        });
      }

      // Strict Verified Review Gate: job MUST be completed AND paid
      if (
        job.status !== 'completed' ||
        !job.paid_at ||
        (typeof job.paid_at === 'string' && job.paid_at.trim() === '')
      ) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          error: 'Job not eligible for review',
          message: 'Reviews can only be submitted for completed and paid jobs'
        });
      }

      // Resolve hired Pro (reviewee_id) from job.assigned_pro_id or accepted quote fallback
      let revieweeId = job.assigned_pro_id || null;
      if (!revieweeId) {
        const quoteResult = await client.query(
          `SELECT pro_id
           FROM quotes
           WHERE job_id = $1 AND status = 'accepted'
           LIMIT 1`,
          [jobId]
        );
        if (quoteResult.rows && quoteResult.rows.length > 0) {
          revieweeId = quoteResult.rows[0].pro_id;
        }
      }

      if (!revieweeId) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          success: false,
          error: 'Assigned pro not found',
          message: 'Cannot submit review because no pro is assigned to this job'
        });
      }

      // Pre-check 1 review per job
      const existingReview = await client.query(
        `SELECT id
         FROM reviews
         WHERE job_id = $1
         LIMIT 1`,
        [jobId]
      );

      if (existingReview.rows && existingReview.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          success: false,
          error: 'Duplicate review',
          message: 'A review has already been submitted for this job'
        });
      }

      // Insert verified review
      const insertResult = await client.query(
        `INSERT INTO reviews (job_id, reviewer_id, reviewee_id, rating, comment)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, job_id, reviewer_id, reviewee_id, rating, comment, created_at`,
        [jobId, reviewerId, revieweeId, rating, normalizedComment]
      );
      const reviewRow = insertResult.rows[0];

      // Atomically recalculate Pro merit rating while preserving pros.completed_jobs
      const aggResult = await client.query(
        `SELECT ROUND(AVG(rating)::numeric, 2) AS avg_rating, COUNT(*)::int AS review_count
         FROM reviews
         WHERE reviewee_id = $1`,
        [revieweeId]
      );
      const aggRow = (aggResult.rows && aggResult.rows[0]) || { avg_rating: rating, review_count: 1 };
      const recalculatedRating = Number(aggRow.avg_rating);
      const reviewCount = Number(aggRow.review_count);

      const proUpdateResult = await client.query(
        `UPDATE pros
         SET rating = $2, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $1
         RETURNING user_id, rating, completed_jobs`,
        [revieweeId, recalculatedRating]
      );
      const proRow = (proUpdateResult.rows && proUpdateResult.rows[0]) || {
        user_id: revieweeId,
        rating: recalculatedRating,
        completed_jobs: 0
      };

      await client.query('COMMIT');

      return res.status(201).json({
        success: true,
        data: reviewRow,
        pro_metrics: {
          pro_id: revieweeId,
          rating: Number(proRow.rating),
          completed_jobs: Number(proRow.completed_jobs ?? 0),
          review_count: reviewCount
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

      if (error && error.code === '23505') {
        return res.status(409).json({
          success: false,
          error: 'Duplicate review',
          message: 'A review has already been submitted for this job'
        });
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
        error: 'Failed to submit review',
        message: errorMessage
      });
    } finally {
      if (client) {
        client.release();
      }
    }
  }

  // GET /api/pros/:proId/reviews - Public verified review list for a Pro (newest-first)
  async getProReviews(req, res) {
    try {
      const request = req || {};
      const proId = request.params && request.params.proId;

      if (!isValidUuid(proId)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid pro ID',
          message: 'Pro ID must be a valid UUID'
        });
      }

      const pro = await this.reviewModel.findProById(proId);
      if (!pro) {
        return res.status(404).json({
          success: false,
          error: 'Pro not found',
          message: 'Pro profile could not be found'
        });
      }

      const reviews = await this.reviewModel.getReviewsByProId(proId);
      const averageRating =
        reviews.length > 0
          ? Number(
              (
                reviews.reduce((sum, review) => sum + Number(review.rating), 0) /
                reviews.length
              ).toFixed(2)
            )
          : 0;

      return res.status(200).json({
        success: true,
        count: reviews.length,
        average_rating: averageRating,
        data: reviews
      });
    } catch (error) {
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
        error: 'Failed to fetch pro reviews',
        message: errorMessage
      });
    }
  }

  // GET /api/jobs/:jobId/review - Fetch the verified review for a job (if one exists)
  async getReviewByJobId(req, res) {
    try {
      const jobId = req && req.params && req.params.jobId;
      if (!isValidUuid(jobId)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid job ID',
          message: 'Job ID must be a valid UUID'
        });
      }

      const result = await this.db.query(
        `SELECT
           r.id,
           r.job_id,
           r.reviewer_id,
           r.reviewee_id,
           r.rating,
           r.comment,
           r.created_at,
           COALESCE(NULLIF(TRIM(u.name), ''), 'Homeowner') AS reviewer_name
         FROM reviews r
         LEFT JOIN users u ON r.reviewer_id = u.id
         WHERE r.job_id = $1
         LIMIT 1`,
        [jobId]
      );

      const row = result.rows && result.rows.length > 0 ? result.rows[0] : null;
      return res.status(200).json({
        success: true,
        data: row
          ? {
              ...row,
              rating: Number(row.rating),
            }
          : null,
      });
    } catch (error) {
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
        error: 'Failed to fetch job review',
        message: errorMessage
      });
    }
  }
}

module.exports = ReviewController;
