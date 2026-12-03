// Pro profile routes for FairWork

const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const proController = require('../controllers/proController');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const multer = require('multer');

const uploadDir = path.join(__dirname, '../uploads');

// Configure multer for file uploads using canonical backend/uploads directory
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    try {
      fs.mkdirSync(uploadDir, { recursive: true });
      cb(null, uploadDir);
    } catch (err) {
      cb(err);
    }
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname || '').toLowerCase();
    cb(null, `${file.fieldname}-${uniqueSuffix}${ext}`);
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

const uploadCredentialFiles = (req, res, next) => {
  upload.fields([
    { name: 'certificate_of_insurance', maxCount: 1 },
    { name: 'business_registration', maxCount: 1 }
  ])(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        error: 'File upload failed',
        message: err.message
      });
    }
    next();
  });
};

// Static routes MUST be declared BEFORE parameterized /:userId routes
// Upload pro credentials (protected route)
router.post('/credentials', authenticateToken, uploadCredentialFiles, proController.uploadCredentials);

// Get pro verification status (protected route)
router.get('/me/verification', authenticateToken, proController.getVerificationStatus);

// Get pro profile (protected route)
router.get('/me', authenticateToken, proController.getProProfile);

// Update pro profile (protected route)
router.put('/me', authenticateToken, proController.updateProProfile);

// Parameterized routes AFTER static routes
// Verify pro credentials (admin only route)
router.patch('/:userId/verify', authenticateToken, requireAdmin, proController.verifyProCredentials);

module.exports = router;