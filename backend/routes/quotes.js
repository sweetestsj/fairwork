const express = require('express');
const router = express.Router();
const QuoteController = require('../controllers/quoteController');
const db = require('../config/database');
const { authenticateToken } = require('../middleware/auth');

// Initialize quote controller with database connection
const quoteController = new QuoteController(db);

// Static route MUST be declared BEFORE parameterized /:quoteId routes
// GET /api/quotes/mine - Get the logged-in pro's submitted quotes with job summary
router.get('/mine', authenticateToken, (req, res) => quoteController.getMyQuotes(req, res));

// POST /api/quotes/:quoteId/accept - Accept a quote atomically (owning homeowner only)
router.post('/:quoteId/accept', authenticateToken, (req, res) => quoteController.acceptQuote(req, res));

// POST /api/quotes/:quoteId/decline - Explicitly decline an active quote (owning homeowner only)
router.post('/:quoteId/decline', authenticateToken, (req, res) => quoteController.declineQuote(req, res));

// PUT /api/quotes/:quoteId - Edit an active quote (owning pro only, job must be open)
router.put('/:quoteId', authenticateToken, (req, res) => quoteController.updateQuote(req, res));

// DELETE /api/quotes/:quoteId - Withdraw an active quote (owning pro only, job must be open)
router.delete('/:quoteId', authenticateToken, (req, res) => quoteController.withdrawQuote(req, res));

module.exports = router;