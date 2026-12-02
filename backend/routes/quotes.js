const express = require('express');
const router = express.Router();
const QuoteController = require('../controllers/quoteController');
const db = require('../config/database');
const { authenticateToken } = require('../middleware/auth');

// Initialize quote controller with database connection
const quoteController = new QuoteController(db);

// Get all quotes for a specific job with pro details (rating, completed_jobs)
router.get('/api/jobs/:jobId/quotes', authenticateToken, async (req, res) => {
  try {
    const jobId = req.params.jobId;

    const quotes = await quoteController.getQuotesByJobId(jobId);
    res.json({
      success: true,
      data: quotes
    });
  } catch (error) {
    console.error('Error fetching quotes:', error);
    res.status(500).json({
      error: 'Failed to fetch quotes',
      message: error.message
    });
  }
});

// Accept a quote and transition job status from open -> in_progress
router.post('/api/quotes/:quoteId/accept', authenticateToken, async (req, res) => {
  try {
    const quoteId = req.params.quoteId;

    const result = await quoteController.acceptQuote(quoteId);
    res.json({
      success: true,
      message: result.message,
      data: result.data
    });
  } catch (error) {
    console.error('Error accepting quote:', error);
    if (error.name === 'ValidationError') {
      return res.status(400).json({
        error: error.message
      });
    }
    res.status(500).json({
      error: 'Failed to accept quote',
      message: error.message
    });
  }
});

module.exports = router;