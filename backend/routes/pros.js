// Pro profile routes for FairWork

const express = require('express');
const router = express.Router();
const proController = require('../controllers/proController');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const multer = require('multer');

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    // For now we'll use default disk storage behavior
    cb(null, 'uploads/')
  },
  filename: function (req, file, cb) {
    // Create a unique filename
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + '.' + file.originalname.split('.').pop())
  }
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  },
  fileFilter: function (req, file, cb) {
    // Accept only PDF, JPG, and PNG files
    if (file.mimetype === 'application/pdf' ||
        file.mimetype === 'image/jpeg' ||
        file.mimetype === 'image/png') {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PDF, JPG, and PNG files are allowed.'));
    }
  }
});

// Upload pro credentials (protected route)
router.post('/credentials', authenticateToken, upload.fields([
  { name: 'certificate_of_insurance', maxCount: 1 },
  { name: 'business_registration', maxCount: 1 }
]), proController.uploadCredentials);

// Get pro verification status (protected route)
router.get('/me/verification', authenticateToken, proController.getVerificationStatus);

// Get pro profile (protected route)
router.get('/me', authenticateToken, proController.getProProfile);

// Update pro profile (protected route)
router.put('/me', authenticateToken, proController.updateProProfile);

// Verify pro credentials (admin only route)
router.patch('/:userId/verify', requireAdmin, proController.verifyProCredentials);

module.exports = router;