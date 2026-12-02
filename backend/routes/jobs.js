// Job routes for FairWork marketplace

const express = require('express');
const router = express.Router();
const JobController = require('../controllers/jobController');
const QuoteController = require('../controllers/quoteController');
const db = require('../config/database');
const { authenticateToken } = require('../middleware/auth');

// Initialize controllers with database connection
const jobController = new JobController(db);
const quoteController = new QuoteController(db);

// GET /api/jobs - Get all jobs (with optional category filter)
router.get('/', (req, res) => jobController.getAllJobs(req, res));

// GET /api/jobs/category/:category - Get jobs by category
router.get('/category/:category', jobController.getJobsByCategory.bind(jobController));

// GET /api/jobs/:id - Get job by ID
router.get('/:id', (req, res) => jobController.getJobById(req, res));

// POST /api/jobs - Create a new job
router.post('/', (req, res) => jobController.createJob(req, res));

// PUT /api/jobs/:id - Update a job
router.put('/:id', authenticateToken, (req, res) => jobController.updateJob(req, res));

// DELETE /api/jobs/:id - Delete a job
router.delete('/:id', authenticateToken, (req, res) => jobController.deleteJob(req, res));

// POST /api/jobs/:jobId/quotes - Submit a quote for a job (pro only)
router.post('/:jobId/quotes', authenticateToken, (req, res) => quoteController.submitQuote(req, res));

module.exports = router;