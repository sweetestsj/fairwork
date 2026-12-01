const Pro = require('../models/Pro');
const { authenticateToken } = require('../middleware/auth');

// Get pro profile endpoint
const getProProfile = async (req, res) => {
  try {
    // Load fresh pro profile from database using authenticated user ID
    const profile = await Pro.getProProfile(req.user.id);

    if (!profile) {
      return res.status(404).json({
        error: 'Profile not found',
        message: 'Pro profile could not be found'
      });
    }

    res.status(200).json({
      message: 'Profile retrieved successfully',
      profile
    });
  } catch (error) {
    console.error('Profile retrieval error:', error);

    // Handle database connection errors
    if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
      return res.status(503).json({
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    res.status(500).json({
      error: 'Failed to retrieve profile',
      message: error.message
    });
  }
};

// Update pro profile endpoint
const updateProProfile = async (req, res) => {
  try {
    // The user is already authenticated via middleware
    const userId = req.user.id;

    // Extract fields that can be updated for pro profile
    const { business_name, license_number, certificate_of_insurance, business_registration, verified, rating, completed_jobs } = req.body;

    // Validate that at least one field is provided for update
    if (!business_name && !license_number && !certificate_of_insurance && !business_registration &&
        verified === undefined && rating === undefined && completed_jobs === undefined) {
      return res.status(400).json({
        error: 'At least one profile field must be provided for update'
      });
    }

    // Prepare profile data
    const profileData = {
      business_name,
      license_number,
      certificate_of_insurance,
      business_registration,
      verified,
      rating,
      completed_jobs
    };

    // Update pro profile in database
    const result = await Pro.upsertProProfile(userId, profileData);

    res.status(200).json({
      message: 'Profile updated successfully',
      profile: result
    });
  } catch (error) {
    console.error('Profile update error:', error);

    // Handle database connection errors
    if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
      return res.status(503).json({
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    // Handle other database errors
    if (error.message.includes('database') || error.message.includes('DB')) {
      return res.status(500).json({
        error: 'Database error occurred during profile update',
        message: error.message
      });
    }

    // Default to 400 for validation errors or other issues
    res.status(400).json({
      error: 'Failed to update profile',
      message: error.message
    });
  }
};

// Upload pro credentials endpoint
const uploadCredentials = async (req, res) => {
  try {
    // The user is already authenticated via middleware
    const userId = req.user.id;

    // Extract file paths from the request
    const certificateOfInsurance = req.files?.certificate_of_insurance?.[0]?.path || null;
    const businessRegistration = req.files?.business_registration?.[0]?.path || null;

    // Update credentials in database
    const result = await Pro.updateCredentials(userId, certificateOfInsurance, businessRegistration);

    res.status(200).json({
      message: 'Credentials uploaded successfully',
      profile: result
    });
  } catch (error) {
    console.error('Credential upload error:', error);

    // Handle database connection errors
    if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
      return res.status(503).json({
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    // Default to 500 for server errors
    res.status(500).json({
      error: 'Failed to upload credentials',
      message: error.message
    });
  }
};

// Get pro verification status endpoint
const getVerificationStatus = async (req, res) => {
  try {
    // Load fresh pro profile from database using authenticated user ID
    const profile = await Pro.getProProfile(req.user.id);

    if (!profile) {
      return res.status(404).json({
        error: 'Profile not found',
        message: 'Pro profile could not be found'
      });
    }

    res.status(200).json({
      message: 'Verification status retrieved successfully',
      profile
    });
  } catch (error) {
    console.error('Verification status retrieval error:', error);

    // Handle database connection errors
    if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
      return res.status(503).json({
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    res.status(500).json({
      error: 'Failed to retrieve verification status',
      message: error.message
    });
  }
};

// Verify pro credentials endpoint (admin only)
const verifyProCredentials = async (req, res) => {
  try {
    const userId = req.params.userId;

    // Verify the pro credentials in database
    const result = await Pro.verifyProCredentials(userId);

    if (!result) {
      return res.status(404).json({
        error: 'Profile not found',
        message: 'Pro profile could not be found'
      });
    }

    res.status(200).json({
      message: 'Pro credentials verified successfully',
      profile: result
    });
  } catch (error) {
    console.error('Verification error:', error);

    // Handle database connection errors
    if (error.code === 'ENOTFOUND' || error.syscall === 'getaddrinfo') {
      return res.status(503).json({
        error: 'Service unavailable',
        message: 'Database connection failed'
      });
    }

    res.status(500).json({
      error: 'Failed to verify credentials',
      message: error.message
    });
  }
};

module.exports = {
  getProProfile,
  updateProProfile,
  uploadCredentials,
  getVerificationStatus,
  verifyProCredentials
};