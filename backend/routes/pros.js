// Pro profile routes for FairWork

const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const proController = require('../controllers/proController');
const ReviewController = require('../controllers/reviewController');
const db = require('../config/database');
const { authenticateToken, requireAdmin } = require('../middleware/auth');
const multer = require('multer');

const reviewController = new ReviewController(db);

const uploadDir = path.join(__dirname, '../uploads');

const ALLOWED_MIME_TO_EXTS = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
};

const INVALID_FILE_TYPE_MESSAGE = 'Invalid file type. Only PDF, JPG, and PNG files are allowed.';

function getValidatedExtension(file) {
  if (!file || !Object.prototype.hasOwnProperty.call(ALLOWED_MIME_TO_EXTS, file.mimetype)) {
    return null;
  }
  const allowedExts = ALLOWED_MIME_TO_EXTS[file.mimetype];
  const rawExt = path.extname(file.originalname || '').toLowerCase();
  const matchedExt = allowedExts.find((allowed) => allowed === rawExt);
  return matchedExt || null;
}

async function cleanupUploadedFiles(filesObj) {
  if (!filesObj || typeof filesObj !== 'object') {
    return;
  }
  const filePaths = [];
  for (const fileList of Object.values(filesObj)) {
    if (Array.isArray(fileList)) {
      for (const file of fileList) {
        if (file && file.path) {
          filePaths.push(file.path);
        }
      }
    }
  }
  await Promise.all(
    filePaths.map((filePath) => fs.promises.unlink(filePath).catch(() => {}))
  );
}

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
    const safeExt = getValidatedExtension(file);
    if (!safeExt) {
      return cb(new Error(INVALID_FILE_TYPE_MESSAGE));
    }
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, `${file.fieldname}-${uniqueSuffix}${safeExt}`);
  }
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  },
  fileFilter: function (req, file, cb) {
    // Accept only PDF, JPG, and PNG files whose MIME type and extension both match the allowlist
    if (getValidatedExtension(file)) {
      cb(null, true);
    } else {
      cb(new Error(INVALID_FILE_TYPE_MESSAGE));
    }
  }
});

const uploadCredentialFiles = (req, res, next) => {
  upload.fields([
    { name: 'certificate_of_insurance', maxCount: 1 },
    { name: 'business_registration', maxCount: 1 }
  ])(req, res, async (err) => {
    if (err) {
      await cleanupUploadedFiles(req.files);
      return res.status(400).json({
        error: 'File upload failed',
        message: err.message
      });
    }
    next();
  });
};

// Static routes MUST be declared BEFORE parameterized routes
// List merit-ranked pros (public route)
router.get('/', proController.listPublicPros);

// Upload pro credentials (protected route)
router.post('/credentials', authenticateToken, uploadCredentialFiles, proController.uploadCredentials);

// Get pro verification status (protected route)
router.get('/me/verification', authenticateToken, proController.getVerificationStatus);

// Get pro profile (protected route)
router.get('/me', authenticateToken, proController.getProProfile);

// Update pro profile (protected route)
router.put('/me', authenticateToken, proController.updateProProfile);

// Parameterized routes AFTER all static routes (2-segment before 1-segment catch-all)
// List verified reviews for a pro (public route)
router.get('/:proId/reviews', (req, res) => reviewController.getProReviews(req, res));

// Verify pro credentials (admin only route)
router.patch('/:userId/verify', authenticateToken, requireAdmin, proController.verifyProCredentials);

// Get public pro profile by ID (public route — MUST BE LAST)
router.get('/:id', proController.getPublicProById);

module.exports = router;