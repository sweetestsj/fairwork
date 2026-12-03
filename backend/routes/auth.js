// Authentication routes for FairWork

const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { authenticateToken } = require('../middleware/auth');

// Register a new user
router.post('/register', authController.register);

// Login user
router.post('/login', authController.login);

// Change password (authenticated)
router.put('/password', authenticateToken, authController.changePassword);

// Logout user
router.post('/logout', authController.logout);

module.exports = router;