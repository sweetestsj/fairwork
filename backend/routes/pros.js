// Pro profile routes for FairWork

const express = require('express');
const router = express.Router();
const proController = require('../controllers/proController');
const { authenticateToken } = require('../middleware/auth');

// Get pro profile (protected route)
router.get('/me', authenticateToken, proController.getProProfile);

// Update pro profile (protected route)
router.put('/me', authenticateToken, proController.updateProProfile);

module.exports = router;